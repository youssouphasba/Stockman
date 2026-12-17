import React, { useEffect, useState, useRef, useCallback } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, RefreshControl, TextInput, Alert, Animated, Dimensions, ActivityIndicator, Platform, Linking } from 'react-native';
import { admin, system, SystemHealth, GlobalStats, DetailedStats, User, Product, Customer, SupportTicket, ActivityLog, StoreAdmin, setToken, setRefreshToken } from '../../services/api';
import { useAuth } from '../../contexts/AuthContext';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useTheme } from '../../contexts/ThemeContext';
import { LinearGradient } from 'expo-linear-gradient';
import ChangePasswordModal from '../../components/ChangePasswordModal';
import AdminMessageLinkButton from '../../components/AdminMessageLinkButton';
import { FilterBar, SearchBar, StatCard, Badge, SectionHeader, Card, ActionButton, EmptyState } from '../../components/AdminUI';
import { formatCurrency, formatNumber } from '../../utils/format';
import type { AdminMessageActionLink } from '../../services/api';
import { ADMIN_MESSAGE_ACTION_LABEL_LIMIT, ADMIN_MESSAGE_ACTION_URL_LIMIT, isAdminMessageActionUrl } from '../../utils/adminMessageActionLink';

const { width } = Dimensions.get('window');
type Segment = 'global' | 'users' | 'stores' | 'subscriptions' | 'demos' | 'stock' | 'finance' | 'crm' | 'support' | 'disputes' | 'comms' | 'leads' | 'security' | 'logs' | 'settings' | 'cgu' | 'privacy';
type AdminChannel = 'in_app' | 'push' | 'email';
type AdminMessageTarget = 'all' | 'shopkeeper' | 'supplier' | 'staff' | 'specific' | 'anonymous_installations';
type AdminMessageDestination = { id: string; label: string; deeplink?: Record<string, string> };

import { useTranslation } from 'react-i18next';
import i18n from '../../services/i18n';

const COUNTRY_NAMES: Record<string, string> = {
    get 'SN'() { return i18n.t('admin_screen.senegal', { defaultValue: "Sénégal" }); },
    get 'CI'() { return i18n.t('admin_screen.cote_d_ivoire', { defaultValue: "Côte d'Ivoire" }); },
    'ML': 'Mali',
    'BF': 'Burkina Faso',
    'TG': 'Togo',
    get 'BJ'() { return i18n.t('admin_screen.benin', { defaultValue: "Bénin" }); },
    'NE': 'Niger',
    get 'GN'() { return i18n.t('admin_screen.guinee', { defaultValue: "Guinée" }); },
    'CM': 'Cameroun',
    'FR': 'France',
    'US': 'USA',
    'MA': 'Maroc',
    'TN': 'Tunisie',
    get 'DZ'() { return i18n.t('admin_screen.algerie', { defaultValue: "Algérie" }); },
    'GA': 'Gabon',
    'CG': 'Congo',
    'CD': 'RDC',
};

const ADMIN_INSTALLATION_LANGUAGES = [
    { code: 'all', get label() { return i18n.t('admin_screen.toutes_les_langues', { defaultValue: "Toutes les langues" }); } },
    { code: 'fr', get label() { return i18n.t('admin_screen.francais', { defaultValue: "Français" }); } },
    { code: 'en', get label() { return i18n.t('admin_screen.english', { defaultValue: "English" }); } },
    { code: 'wo', get label() { return i18n.t('admin_screen.wolof', { defaultValue: "Wolof" }); } },
    { code: 'ff', get label() { return i18n.t('admin_screen.pulaar', { defaultValue: "Pulaar" }); } },
    { code: 'ar', get label() { return i18n.t('admin_screen.arabe', { defaultValue: "Arabe" }); } },
    { code: 'es', get label() { return i18n.t('admin_screen.espagnol', { defaultValue: "Espagnol" }); } },
    { code: 'pt', get label() { return i18n.t('admin_screen.portugais', { defaultValue: "Portugais" }); } },
];

const ADMIN_INSTALLATION_COUNTRIES = [
    { code: 'all', get label() { return i18n.t('admin_screen.tous_les_pays', { defaultValue: "Tous les pays" }); } },
    ...Object.entries(COUNTRY_NAMES).map(([code, name]) => ({ code, label: `${name} (${code})` })),
];

const ADMIN_INSTALLATION_PLATFORMS = [
    { code: 'all', get label() { return i18n.t('admin_screen.toutes_les_plateformes', { defaultValue: "Toutes les plateformes" }); } },
    { code: 'android', get label() { return i18n.t('admin_screen.android', { defaultValue: "Android" }); } },
    { code: 'ios', get label() { return i18n.t('admin_screen.ios', { defaultValue: "iOS" }); } },
];

const ADMIN_MESSAGE_DESTINATIONS: AdminMessageDestination[] = [
    { id: 'none', get label() { return i18n.t('admin_screen.aucune_destination', { defaultValue: "Aucune destination" }); } },
    { id: 'home', get label() { return i18n.t('admin_screen.accueil', { defaultValue: "Accueil" }); }, deeplink: { screen: 'home' } },
    { id: 'products', get label() { return i18n.t('admin_screen.produits', { defaultValue: "Produits" }); }, deeplink: { screen: 'products' } },
    { id: 'products_create', get label() { return i18n.t('admin_screen.produits_ajouter_un_produit', { defaultValue: "Produits · Ajouter un produit" }); }, deeplink: { screen: 'products', action: 'create' } },
    { id: 'alerts', get label() { return i18n.t('admin_screen.alertes', { defaultValue: "Alertes" }); }, deeplink: { screen: 'alerts' } },
    { id: 'assistance', get label() { return i18n.t('admin_screen.assistance', { defaultValue: "Assistance" }); }, deeplink: { screen: 'settings', section: 'support' } },
    { id: 'orders', get label() { return i18n.t('admin_screen.commandes', { defaultValue: "Commandes" }); }, deeplink: { screen: 'orders' } },
    { id: 'pos', get label() { return i18n.t('admin_screen.caisse', { defaultValue: "Caisse" }); }, deeplink: { screen: 'pos' } },
    { id: 'crm', get label() { return i18n.t('admin_screen.crm', { defaultValue: "CRM" }); }, deeplink: { screen: 'crm' } },
    { id: 'accounting', get label() { return i18n.t('admin_screen.comptabilite', { defaultValue: "Comptabilité" }); }, deeplink: { screen: 'accounting' } },
    { id: 'subscription', get label() { return i18n.t('admin_screen.abonnement', { defaultValue: "Abonnement" }); }, deeplink: { screen: 'subscription' } },
    { id: 'settings', get label() { return i18n.t('admin_screen.parametres', { defaultValue: "Paramètres" }); }, deeplink: { screen: 'settings' } },
    { id: 'settings_account', get label() { return i18n.t('admin_screen.parametres_compte_et_application', { defaultValue: "Paramètres · Compte et application" }); }, deeplink: { screen: 'settings', section: 'accountAppGroup' } },
    { id: 'settings_billing', get label() { return i18n.t('admin_screen.parametres_abonnement_et_facturation', { defaultValue: "Paramètres · Abonnement et facturation" }); }, deeplink: { screen: 'settings', section: 'billing' } },
    { id: 'settings_profile', get label() { return i18n.t('admin_screen.parametres_profil_et_apparence', { defaultValue: "Paramètres · Profil et apparence" }); }, deeplink: { screen: 'settings', section: 'profile' } },
    { id: 'settings_sync', get label() { return i18n.t('admin_screen.parametres_synchronisation', { defaultValue: "Paramètres · Synchronisation" }); }, deeplink: { screen: 'settings', section: 'sync' } },
    { id: 'settings_org', get label() { return i18n.t('admin_screen.parametres_organisation_et_pilotage', { defaultValue: "Paramètres · Organisation et pilotage" }); }, deeplink: { screen: 'settings', section: 'organizationGroup' } },
    { id: 'settings_team', get label() { return i18n.t('admin_screen.parametres_equipe_et_acces', { defaultValue: "Paramètres · Équipe et accès" }); }, deeplink: { screen: 'settings', section: 'team' } },
    { id: 'settings_modules', get label() { return i18n.t('admin_screen.parametres_modules_visibles', { defaultValue: "Paramètres · Modules visibles" }); }, deeplink: { screen: 'settings', section: 'organization' } },
    { id: 'settings_store', get label() { return i18n.t('admin_screen.parametres_boutique_active', { defaultValue: "Paramètres · Boutique active" }); }, deeplink: { screen: 'settings', section: 'storeGroup' } },
    { id: 'settings_store_identity', get label() { return i18n.t('admin_screen.parametres_boutique_identite', { defaultValue: "Paramètres · Boutique · Identité" }); }, deeplink: { screen: 'settings', section: 'storeIdentity' } },
    { id: 'settings_store_docs', get label() { return i18n.t('admin_screen.parametres_boutique_documents', { defaultValue: "Paramètres · Boutique · Documents" }); }, deeplink: { screen: 'settings', section: 'storeDocuments' } },
    { id: 'settings_tax', get label() { return i18n.t('admin_screen.parametres_fiscalite', { defaultValue: "Paramètres · Fiscalité" }); }, deeplink: { screen: 'settings', section: 'tax' } },
    { id: 'settings_alerts', get label() { return i18n.t('admin_screen.parametres_alertes_et_notifications', { defaultValue: "Paramètres · Alertes et notifications" }); }, deeplink: { screen: 'settings', section: 'alertsGroup' } },
    { id: 'settings_channels', get label() { return i18n.t('admin_screen.parametres_canaux_de_reception', { defaultValue: "Paramètres · Canaux de réception" }); }, deeplink: { screen: 'settings', section: 'notifications' } },
    { id: 'settings_account_recipients', get label() { return i18n.t('admin_screen.parametres_destinataires_du_compte', { defaultValue: "Paramètres · Destinataires du compte" }); }, deeplink: { screen: 'settings', section: 'accountAlerts' } },
    { id: 'settings_store_recipients', get label() { return i18n.t('admin_screen.parametres_destinataires_de_la_boutique', { defaultValue: "Paramètres · Destinataires de la boutique" }); }, deeplink: { screen: 'settings', section: 'storeAlerts' } },
    { id: 'settings_support', get label() { return i18n.t('admin_screen.parametres_support_et_incidents', { defaultValue: "Paramètres · Support et incidents" }); }, deeplink: { screen: 'settings', section: 'supportGroup' } },
    { id: 'settings_assistance', get label() { return i18n.t('admin_screen.parametres_assistance', { defaultValue: "Paramètres · Assistance" }); }, deeplink: { screen: 'settings', section: 'support' } },
    { id: 'settings_incident', get label() { return i18n.t('admin_screen.parametres_declarer_un_incident', { defaultValue: "Paramètres · Déclarer un incident" }); }, deeplink: { screen: 'settings', section: 'incident' } },
    { id: 'settings_security_group', get label() { return i18n.t('admin_screen.parametres_securite_legal_et_donnees', { defaultValue: "Paramètres · Sécurité, légal et données" }); }, deeplink: { screen: 'settings', section: 'securityGroup' } },
    { id: 'settings_security', get label() { return i18n.t('admin_screen.parametres_securite_du_compte', { defaultValue: "Paramètres · Sécurité du compte" }); }, deeplink: { screen: 'settings', section: 'security' } },
    { id: 'settings_legal', get label() { return i18n.t('admin_screen.parametres_informations_legales', { defaultValue: "Paramètres · Informations légales" }); }, deeplink: { screen: 'settings', section: 'legal' } },
    { id: 'settings_data', get label() { return i18n.t('admin_screen.parametres_donnees_et_suppression', { defaultValue: "Paramètres · Données et suppression" }); }, deeplink: { screen: 'settings', section: 'data' } },
];

export default function AdminDashboard() {
    const { t } = useTranslation();
    const { colors, isDark } = useTheme();
    const { user, logout, restoreSession, isSuperAdmin } = useAuth();

    const SEGMENTS: { id: Segment; label: string; icon: string }[] = [
        { id: 'global', label: t('admin.segments.global'), icon: 'grid' },
        { id: 'users', label: t('admin.segments.users'), icon: 'people' },
        { id: 'stores', label: t('admin.segments.stores'), icon: 'business' },
        { id: 'subscriptions', label: t('admin_screen.abonnements'), icon: 'card' },
        { id: 'demos', label: t('admin_screen.demos'), icon: 'sparkles' },
        { id: 'stock', label: t('admin.segments.stock'), icon: 'cube' },
        { id: 'finance', label: t('admin.segments.finance'), icon: 'cash' },
        { id: 'crm', label: t('admin.segments.crm'), icon: 'person-add' },
        { id: 'support', label: t('admin.segments.support'), icon: 'help-buoy' },
        { id: 'disputes', label: t('admin.segments.disputes'), icon: 'warning' },
        { id: 'comms', label: t('admin.segments.comms'), icon: 'megaphone' },
        { id: 'leads', label: t('admin_screen.leads'), icon: 'mail' },
        { id: 'security', label: t('admin.segments.security'), icon: 'shield' },
        { id: 'logs', label: t('admin.segments.logs'), icon: 'list' },
        { id: 'settings', label: t('admin.segments.settings'), icon: 'settings' },
        { id: 'cgu', label: t('admin.segments.cgu'), icon: 'document-text' },
        { id: 'privacy', label: t('admin.segments.privacy'), icon: 'shield-checkmark' },
    ];

    const [seg, setSeg] = useState<Segment>('global');
    const [health, setHealth] = useState<SystemHealth | null>(null);
    const [stats, setStats] = useState<GlobalStats | null>(null);
    const [detailed, setDetailed] = useState<DetailedStats | null>(null);
    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);
    const [showPwdModal, setShowPwdModal] = useState(false);
    const [search, setSearch] = useState('');
    // Data
    const [users, setUsers] = useState<User[]>([]);
    const [stores, setStores] = useState<StoreAdmin[]>([]);
    const [products, setProducts] = useState<Product[]>([]);
    const [customers, setCustomers] = useState<Customer[]>([]);
    const [tickets, setTickets] = useState<SupportTicket[]>([]);
    const [logs, setLogs] = useState<ActivityLog[]>([]);
    const [disputes, setDisputes] = useState<any[]>([]);
    const [disputeStats, setDisputeStats] = useState<any>(null);
    const [messages, setMessages] = useState<any[]>([]);
    const [secEvents, setSecEvents] = useState<any[]>([]);
    const [secStats, setSecStats] = useState<any>(null);
    const [verificationEvents, setVerificationEvents] = useState<any[]>([]);
    const [activeSessions, setActiveSessions] = useState<any[]>([]);
    const [subscriptionOverview, setSubscriptionOverview] = useState<any>(null);
    const [subscriptionAccounts, setSubscriptionAccounts] = useState<any[]>([]);
    const [subscriptionEvents, setSubscriptionEvents] = useState<any[]>([]);
    const [subscriptionAlerts, setSubscriptionAlerts] = useState<any>(null);
    const [demoOverview, setDemoOverview] = useState<any>(null);
    const [demoSessions, setDemoSessions] = useState<any[]>([]);
    const [demoSessionsTotal, setDemoSessionsTotal] = useState(0);
    // Filters
    const [roleFilter, setRoleFilter] = useState('all');
    const [ticketFilter, setTicketFilter] = useState('open');
    const [disputeFilter, setDisputeFilter] = useState('all');
    const [logModule, setLogModule] = useState('all');
    const [secFilter, setSecFilter] = useState('all');
    const [countryFilter, setCountryFilter] = useState('all');
    const [subscriptionSearch, setSubscriptionSearch] = useState('');
    const [subscriptionStatusFilter, setSubscriptionStatusFilter] = useState('all');
    const [subscriptionProviderFilter, setSubscriptionProviderFilter] = useState('all');
    const [demoSearch, setDemoSearch] = useState('');
    const [demoStatusFilter, setDemoStatusFilter] = useState('all');
    const [demoTypeFilter, setDemoTypeFilter] = useState('all');
    const [demoSurfaceFilter, setDemoSurfaceFilter] = useState('all');
    const [verificationProviderFilter, setVerificationProviderFilter] = useState('all');
    // Compose
    const [msgTitle, setMsgTitle] = useState('');
    const [msgContent, setMsgContent] = useState('');
    const [msgActionLink, setMsgActionLink] = useState<AdminMessageActionLink | null>(null);
    const [msgTarget, setMsgTarget] = useState<AdminMessageTarget>('all');
    const [msgChannels, setMsgChannels] = useState<AdminChannel[]>(['in_app', 'push']);
    const [msgDestination, setMsgDestination] = useState('none');
    const [msgAiObjective, setMsgAiObjective] = useState('');
    const [msgAiGenerating, setMsgAiGenerating] = useState(false);
    const [msgAiRationale, setMsgAiRationale] = useState('');
    const [msgInstallationLanguage, setMsgInstallationLanguage] = useState('all');
    const [msgInstallationCountry, setMsgInstallationCountry] = useState('all');
    const [msgInstallationPlatform, setMsgInstallationPlatform] = useState('all');
    const [replyText, setReplyText] = useState('');
    const [replyingTo, setReplyingTo] = useState<string | null>(null);
    const [assistingTicketId, setAssistingTicketId] = useState<string | null>(null);
    const [disputeResolution, setDisputeResolution] = useState('');
    const [disputeNotes, setDisputeNotes] = useState('');
    const [targetUserId, setTargetUserId] = useState('');
    const [cguContent, setCguContent] = useState('');
    const [cguUpdating, setCguUpdating] = useState(false);
    const [privacyContent, setPrivacyContent] = useState('');
    const [privacyUpdating, setPrivacyUpdating] = useState(false);
    const [leadContacts, setLeadContacts] = useState<any[]>([]);
    const [leadSubscribers, setLeadSubscribers] = useState<any[]>([]);
    const [leadsLoading, setLeadsLoading] = useState(false);
    const [subscriptionActionId, setSubscriptionActionId] = useState<string | null>(null);
    // Anim
    const fadeAnim = useRef(new Animated.Value(0)).current;
    const slideAnim = useRef(new Animated.Value(30)).current;

    useEffect(() => {
        Animated.parallel([
            Animated.timing(fadeAnim, { toValue: 1, duration: 600, useNativeDriver: true }),
            Animated.timing(slideAnim, { toValue: 0, duration: 600, useNativeDriver: true }),
        ]).start();
    }, []);

    const loadData = useCallback(async () => {
        try {
            const [h, s] = await Promise.all([admin.getHealth(), admin.getGlobalStats()]);
            setHealth(h); setStats(s);
            if (seg === 'global') { try { setDetailed(await admin.getDetailedStats()); } catch { } }
            if (seg === 'users') setUsers(await admin.listUsers());
            if (seg === 'stores') { const r = await admin.listStores(); setStores(r.items); }
            if (seg === 'subscriptions') {
                const [overview, accounts, events, alerts] = await Promise.all([
                    admin.getSubscriptionsOverview(),
                    admin.listSubscriptionAccounts({
                        search: subscriptionSearch || undefined,
                        status: subscriptionStatusFilter === 'all' ? undefined : subscriptionStatusFilter,
                        provider: subscriptionProviderFilter === 'all' ? undefined : subscriptionProviderFilter,
                    }),
                    admin.listSubscriptionEvents({
                        provider: subscriptionProviderFilter === 'all' ? undefined : subscriptionProviderFilter,
                    }),
                    admin.getSubscriptionAlerts(),
                ]);
                setSubscriptionOverview(overview);
                setSubscriptionAccounts(accounts.items || []);
                setSubscriptionEvents(events.items || []);
                setSubscriptionAlerts(alerts);
            }
            if (seg === 'demos') {
                const [overview, sessions] = await Promise.all([
                    admin.getDemoSessionsOverview(),
                    admin.listDemoSessions({
                        search: demoSearch || undefined,
                        status: demoStatusFilter === 'all' ? undefined : demoStatusFilter,
                        demo_type: demoTypeFilter === 'all' ? undefined : demoTypeFilter,
                        surface: demoSurfaceFilter === 'all' ? undefined : demoSurfaceFilter,
                    }),
                ]);
                setDemoOverview(overview);
                setDemoSessions(sessions.items || []);
                setDemoSessionsTotal(sessions.total || 0);
            }
            if (seg === 'stock') { const r = await admin.listAllProducts({ search: search || undefined }); setProducts(r.items); }
            if (seg === 'crm') { const r = await admin.listAllCustomers({ search: search || undefined }); setCustomers(r.items); }
            if (seg === 'support') setTickets(await admin.listTickets(ticketFilter === 'all' ? undefined : ticketFilter));
            if (seg === 'logs') setLogs(await admin.listLogs(logModule === 'all' ? undefined : logModule));
            if (seg === 'disputes') {
                const r = await admin.listDisputes(disputeFilter === 'all' ? {} : { status: disputeFilter });
                setDisputes(r.items);
                try { setDisputeStats(await admin.getDisputeStats()); } catch { }
            }
            if (seg === 'comms') { const r = await admin.listMessages(); setMessages(r.items); }
            if (seg === 'leads') {
                setLeadsLoading(true);
                try {
                    const r = await admin.getLeads();
                    setLeadContacts(r.contacts || []);
                    setLeadSubscribers(r.subscribers || []);
                } finally { setLeadsLoading(false); }
            }
            if (seg === 'security') {
                const [events, securityStats, verifications, sessions] = await Promise.all([
                    admin.listSecurityEvents(secFilter === 'all' ? undefined : secFilter),
                    admin.getSecurityStats(),
                    admin.listVerificationEvents({ provider: verificationProviderFilter === 'all' ? undefined : verificationProviderFilter }),
                    admin.getActiveSessions(),
                ]);
                setSecEvents(events.items);
                setSecStats(securityStats);
                setVerificationEvents(verifications.items || []);
                setActiveSessions(sessions || []);
            }
            if (seg === 'cgu') {
                const res = await system.getCGU();
                setCguContent(res.content);
            }
            if (seg === 'privacy') {
                const res = await system.getPrivacy();
                setPrivacyContent(res.content);
            }
        } catch (e: any) { console.error('Admin load error:', e); }
        finally { setLoading(false); setRefreshing(false); }
    }, [
        seg,
        search,
        ticketFilter,
        logModule,
        disputeFilter,
        secFilter,
        subscriptionSearch,
        subscriptionStatusFilter,
        subscriptionProviderFilter,
        demoSearch,
        demoStatusFilter,
        demoTypeFilter,
        demoSurfaceFilter,
        verificationProviderFilter,
    ]);

    useEffect(() => { setLoading(true); loadData(); }, [loadData]);
    const onRefresh = () => { setRefreshing(true); loadData(); };
    const globalKpiItemStyle = width < 340 ? st.globalKpiItemFull : st.globalKpiItemHalf;

    const fmtMoney = (n: any, currency?: string) => formatCurrency(n, currency);
    const openExternal = async (url: string) => {
        try {
            const canOpen = await Linking.canOpenURL(url);
            if (!canOpen) {
                Alert.alert(t('admin_screen.action_indisponible'), t('admin_screen.cette_action_ne_peut_pas_etre'));
                return;
            }
            await Linking.openURL(url);
        } catch {
            Alert.alert(t('admin.actions.error'));
        }
    };
    const handleCall = (phone?: string | null) => {
        if (!phone) return Alert.alert(t('admin_screen.numero_indisponible'), t('admin_screen.aucun_numero_de_telephone_n_est'));
        openExternal(`tel:${phone}`);
    };
    const handleEmail = (email?: string | null) => {
        if (!email) return Alert.alert(t('admin_screen.adresse_indisponible'), t('admin_screen.aucune_adresse_e_mail_n_est'));
        openExternal(`mailto:${email}`);
    };
    const formatDateTime = (value?: string | null) => value ? new Date(value).toLocaleString() : '—';
    const formatPlanLabel = (plan?: string | null) => {
        if (plan === 'enterprise') return 'Enterprise';
        if (plan === 'pro') return 'Pro';
        if (plan === 'starter') return 'Starter';
        return 'Trial';
    };
    const formatProviderLabel = (provider?: string | null) => {
        if (!provider || provider === 'none') return 'Aucun';
        return provider.charAt(0).toUpperCase() + provider.slice(1);
    };
    const formatAccessPhase = (phase?: string | null) => {
        if (phase === 'active') return 'Actif';
        if (phase === 'grace') return 'Grâce';
        if (phase === 'restricted') return 'Restreint';
        if (phase === 'read_only') return 'Lecture seule';
        return phase || '—';
    };
    const formatDemoTypeLabel = (demoType?: string | null) => {
        if (demoType === 'retail') return 'Commerce';
        if (demoType === 'restaurant') return 'Restaurant';
        if (demoType === 'enterprise') return 'Enterprise';
        return demoType || '—';
    };
    const formatDemoStatusLabel = (status?: string | null) => {
        if (status === 'active') return 'Active';
        if (status === 'expired') return t('admin_screen.expiree');
        if (status === 'cleaned') return t('admin_screen.nettoyee');
        return status || '—';
    };
    const formatRemainingDuration = (seconds?: number | null) => {
        if (seconds === null || seconds === undefined) return '—';
        if (seconds <= 0) return t('admin_screen.expiree');
        const hours = Math.floor(seconds / 3600);
        const minutes = Math.floor((seconds % 3600) / 60);
        if (hours <= 0) return `${minutes} min`;
        return `${hours} h ${minutes} min`;
    };

    const handleToggleUser = async (u: User) => {
        const action = (u as any).is_active === false ? t('admin.users.reactivateBtn') : t('admin.users.banBtn');
        Alert.alert(
            t('admin.actions.confirm'),
            t('admin.users.banDesc', { name: u.name }),
            [
                { text: t('admin.actions.cancel'), style: 'cancel' },
                {
                    text: t('admin.actions.confirm'), onPress: async () => {
                        try {
                            await admin.toggleUser(u.user_id);
                            loadData();
                            Alert.alert(t('admin.actions.success'));
                        } catch {
                            Alert.alert(t('admin.actions.error'));
                        }
                    }
                }
            ]
        );
    };
    const handleSetPlan = async (u: any, plan: string) => {
        const currentPlan = u.effective_plan || u.subscription_plan || u.plan || 'starter';
        if (plan === currentPlan) return;
        Alert.alert(
            'Changer le forfait',
            `Passer ${u.name || u.email} de ${formatPlanLabel(currentPlan)} à ${formatPlanLabel(plan)} ? Effet immédiat sur mobile et web. Un abonnement payant en cours n'est pas modifié ni annulé.`,
            [
                { text: t('admin.actions.cancel'), style: 'cancel' },
                {
                    text: `Passer en ${formatPlanLabel(plan)}`, onPress: async () => {
                        try {
                            await admin.setAccountPlan(u.user_id, plan);
                            setUsers(prev => prev.map((item: any) => item.user_id === u.user_id
                                ? { ...item, plan, effective_plan: plan, subscription_plan: plan, subscription_status: 'active', effective_subscription_status: 'active' }
                                : item));
                            Alert.alert(t('admin.actions.success'), `Forfait ${formatPlanLabel(plan)} appliqué immédiatement.`);
                        } catch {
                            Alert.alert(t('admin.actions.error'));
                        }
                    }
                }
            ]
        );
    };
    const handleDeleteUser = async (u: any) => {
        Alert.alert(
            t('admin_screen.supprimer_ce_compte'),
            t('admin_screen.delete_user_warning', { name: u.name, email: u.email }),
            [
                { text: t('admin.actions.cancel'), style: 'cancel' },
                {
                    text: t('admin_screen.supprimer'), style: 'destructive', onPress: async () => {
                        try {
                            await admin.deleteUser(u.email);
                            loadData();
                            Alert.alert(t('admin_screen.compte_supprime'), t('admin_screen.user_deleted', { name: u.name }));
                        } catch {
                            Alert.alert(t('admin.actions.error'));
                        }
                    }
                }
            ]
        );
    };

    const handleToggleProduct = async (p: Product) => {
        try {
            await admin.toggleProduct(p.product_id);
            loadData();
            Alert.alert(t('admin.actions.success'));
        } catch {
            Alert.alert(t('admin.actions.error'));
        }
    };
    const handleDeleteProduct = async (p: Product) => {
        Alert.alert(
            t('admin.stock.deleteConfirmTitle'),
            t('admin.stock.deleteConfirmDesc', { name: p.name }),
            [
                { text: t('admin.actions.cancel'), style: 'cancel' },
                {
                    text: t('admin.stock.deleteBtn') || 'Supprimer', style: 'destructive', onPress: async () => {
                        try { await admin.deleteProduct(p.product_id); loadData(); Alert.alert(t('admin.actions.success')); } catch { Alert.alert(t('admin.actions.error')); }
                    }
                }
            ]
        );
    };
    const handleGrantGrace = async (accountId: string, days = 7) => {
        setSubscriptionActionId(`${accountId}:grace:${days}`);
        try {
            await admin.grantSubscriptionGrace(accountId, days);
            await loadData();
            Alert.alert(t('admin_screen.succes'), t('admin_screen.grace_granted', { count: days }));
        } catch {
            Alert.alert(t('admin.actions.error'));
        } finally {
            setSubscriptionActionId(null);
        }
    };
    const handleToggleReadOnly = async (accountId: string, enabled: boolean) => {
        setSubscriptionActionId(`${accountId}:readonly:${enabled ? 'on' : 'off'}`);
        try {
            if (enabled) await admin.enableSubscriptionReadOnly(accountId);
            else await admin.disableSubscriptionReadOnly(accountId);
            await loadData();
            Alert.alert(t('admin_screen.succes'), enabled ? t('admin_screen.lecture_seule_activee') : t('admin_screen.lecture_seule_retiree'));
        } catch {
            Alert.alert(t('admin.actions.error'));
        } finally {
            setSubscriptionActionId(null);
        }
    };
    const handleCloseTicket = async (id: string) => {
        try { await admin.closeTicket(id); loadData(); } catch { Alert.alert(t('admin.actions.error')); }
    };
    const handleAssistTicket = async (ticket: SupportTicket) => {
        if (ticket.request_type !== 'remote_assistance') {
            Alert.alert(t('admin_screen.assistance'), t('admin_screen.ce_ticket_n_est_pas_une'));
            return;
        }
        setAssistingTicketId(ticket.ticket_id);
        try {
            const session = await admin.assistTicket(ticket.ticket_id);
            await setToken(session.access_token);
            if (session.refresh_token) await setRefreshToken(session.refresh_token);
            await restoreSession(true);
            router.replace('/(tabs)' as any);
        } catch {
            Alert.alert(t('admin.actions.error'));
        } finally {
            setAssistingTicketId(null);
        }
    };
    const handleReply = async (id: string, type: 'ticket' | 'dispute') => {
        if (!replyText.trim()) return;
        try {
            if (type === 'ticket') await admin.replyTicket(id, replyText);
            else await admin.replyDispute(id, replyText);
            setReplyText(''); setReplyingTo(null); loadData();
        } catch { Alert.alert(t('admin.actions.error')); }
    };
    const handleUpdateDisputeStatus = async (id: string, status: string) => {
        try {
            await admin.updateDisputeStatus(id, status, disputeResolution || undefined, disputeNotes || undefined);
            setDisputeResolution(''); setDisputeNotes(''); loadData();
            Alert.alert(t('admin.actions.statusUpdated'));
        } catch { Alert.alert(t('admin.actions.error')); }
    };
    const handleSendMessage = async () => {
        if (!msgTitle.trim() || !msgContent.trim()) return Alert.alert(t('auth.register.errorFillRequired'));
        const finalTarget = msgTarget === 'specific' ? targetUserId.trim() : msgTarget;
        if (msgTarget === 'specific' && !targetUserId.trim()) return Alert.alert(t('admin.placeholders.targetUserId'));
        const actionLink = msgTarget !== 'anonymous_installations' && msgActionLink
            ? { label: msgActionLink.label.trim(), url: msgActionLink.url.trim() }
            : undefined;
        if (actionLink && (!actionLink.label || !isAdminMessageActionUrl(actionLink.url))) {
            return Alert.alert(t('admin.actions.invalidLinkButton'));
        }
        try {
            const messageType = finalTarget === 'all' ? 'broadcast' : msgTarget === 'specific' ? 'individual' : 'announcement';
            const isAnonymousTarget = msgTarget === 'anonymous_installations';
            const destination = ADMIN_MESSAGE_DESTINATIONS.find((item) => item.id === msgDestination);
            await admin.sendMessage({
                title: msgTitle,
                content: msgContent,
                target: finalTarget,
                type: messageType,
                channels: isAnonymousTarget ? ['push'] : msgChannels,
                installation_language: isAnonymousTarget && msgInstallationLanguage !== 'all' ? msgInstallationLanguage : undefined,
                installation_country_code: isAnonymousTarget && msgInstallationCountry !== 'all' ? msgInstallationCountry : undefined,
                installation_platform: isAnonymousTarget && msgInstallationPlatform !== 'all' ? msgInstallationPlatform : undefined,
                deeplink: destination?.deeplink,
                action_link: actionLink,
            });
            setMsgActionLink(null);
            Alert.alert(t('admin.actions.sendSuccess')); setMsgTitle(''); setMsgContent(''); setMsgAiObjective(''); setMsgAiRationale(''); setTargetUserId(''); setMsgDestination('none'); setMsgChannels(['in_app', 'push']); loadData();
        } catch { Alert.alert(t('admin.actions.error')); }
    };

    const handleGenerateNotificationMessage = async () => {
        const objective = msgAiObjective.trim() || msgContent.trim();
        if (!objective) return Alert.alert(t('admin_screen.aide_ia'), t('admin_screen.indique_l_objectif_de_la_notification'));
        const finalTarget = msgTarget === 'specific' ? targetUserId.trim() || 'specific' : msgTarget;
        try {
            setMsgAiGenerating(true);
            const suggestion = await admin.suggestNotificationMessage({
                objective,
                target: finalTarget,
                language: msgInstallationLanguage !== 'all' ? msgInstallationLanguage : 'fr',
                country_code: msgInstallationCountry !== 'all' ? msgInstallationCountry : undefined,
                tone: 'clair',
                current_title: msgTitle,
                current_content: msgContent,
            });
            setMsgTitle(suggestion.title || msgTitle);
            setMsgContent(suggestion.content || msgContent);
            if (suggestion.destination && ADMIN_MESSAGE_DESTINATIONS.some((item) => item.id === suggestion.destination)) {
                setMsgDestination(suggestion.destination);
            }
            setMsgAiRationale(suggestion.rationale || '');
        } catch {
            Alert.alert(t('admin_screen.aide_ia'), t('admin_screen.impossible_de_generer_une_proposition_pour'));
        } finally {
            setMsgAiGenerating(false);
        }
    };

    const toggleMsgChannel = (channel: AdminChannel) => {
        if (channel === 'in_app') return;
        setMsgChannels(current => current.includes(channel) ? current.filter(item => item !== channel) : [...current, channel]);
    };

    const openUserCommunication = (target: User) => {
        setMsgTitle('');
        setMsgContent('');
        setMsgActionLink(null);
        setMsgAiObjective('');
        setMsgAiRationale('');
        setMsgDestination('none');
        setMsgTarget('specific');
        setTargetUserId(target.user_id);
        setMsgChannels(['in_app', 'push']);
        setSeg('comms');
    };

    const roleColors: Record<string, string> = { superadmin: colors.danger, shopkeeper: '#3B82F6', staff: colors.primary, supplier: colors.warning };
    const statusColors: Record<string, string> = { open: colors.warning, in_progress: '#3B82F6', investigating: '#3B82F6', resolved: colors.primary, rejected: colors.danger, closed: '#6B7280', pending: '#8B5CF6' };
    const moduleColors: Record<string, string> = { stock: '#3B82F6', auth: colors.danger, crm: colors.primary, pos: colors.warning, broadcast: '#8B5CF6', communication: colors.info };
    const renderInfoLine = (label: string, value?: string | number | null) => (
        <View style={st.infoLine}>
            <Text style={[st.infoLabel, { color: colors.textMuted }]}>{label}</Text>
            <Text style={[st.infoValue, { color: colors.text }]} numberOfLines={1}>{value || '—'}</Text>
        </View>
    );
    const renderMetricPill = (label: string, value: string | number, color: string) => (
        <View style={[st.metricPill, { backgroundColor: color + '18', borderColor: color + '33' }]}>
            <Text style={[st.metricPillValue, { color }]}>{value}</Text>
            <Text style={[st.metricPillLabel, { color: colors.textMuted }]}>{label}</Text>
        </View>
    );

    // ============ RENDER SEGMENTS ============
    const renderGlobal = () => (
        <View>
            {/* Health */}
            <SectionHeader title={t('admin.health.title')} colors={colors} />
            <Card colors={colors}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                        <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: health?.database === 'connected' ? colors.primary : colors.danger }} />
                        <Text style={{ color: colors.text, fontWeight: '600' }}>{t('admin.health.database')}</Text>
                    </View>
                    <Badge
                        label={health?.database === 'connected' ? t('admin.health.online') : t('admin.health.error')}
                        color={health?.database === 'connected' ? colors.primary : colors.danger}
                    />
                </View>
                <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 6 }}>
                    {t('admin.health.version', { version: health?.version || '?' })}
                </Text>
            </Card>

            <SectionHeader title={t('admin_screen.actions_rapides')} colors={colors} />
            <View style={st.actionGrid}>
                <ActionButton label={t('admin_screen.utilisateurs')} icon="people-outline" color="#3B82F6" onPress={() => setSeg('users')} />
                <ActionButton label={t('admin_screen.abonnements')} icon="card-outline" color="#8B5CF6" onPress={() => setSeg('subscriptions')} />
                <ActionButton label={t('admin_screen.tickets')} icon="help-buoy-outline" color={colors.warning} onPress={() => setSeg('support')} />
                <ActionButton label={t('admin_screen.stock_bas')} icon="alert-circle-outline" color={colors.danger} onPress={() => setSeg('stock')} />
                <ActionButton label={t('admin_screen.message_global')} icon="megaphone-outline" color={colors.info} onPress={() => setSeg('comms')} />
                <ActionButton label={t('admin_screen.data_explorer')} icon="server-outline" color={colors.primary} onPress={() => router.push('/(admin)/data-explorer')} />
            </View>

            {/* Retention */}
            <SectionHeader title={t('admin.retention.title')} colors={colors} />
            <View style={st.globalKpiGrid}>
                <TouchableOpacity activeOpacity={0.8} onPress={() => setSeg('users')} style={[st.globalKpiItem, globalKpiItemStyle]}>
                    <StatCard label={t('admin.retention.deletedTotal')} value={stats?.deleted_users || 0} icon="trash" color={colors.danger} colors={colors} style={st.globalKpiCard} />
                </TouchableOpacity>
                <TouchableOpacity activeOpacity={0.8} onPress={() => setSeg('users')} style={[st.globalKpiItem, globalKpiItemStyle]}>
                    <StatCard label={t('admin.retention.inactive30')} value={stats?.inactive_users || 0} icon="moon" color="#6B7280" colors={colors} style={st.globalKpiCard} />
                </TouchableOpacity>
            </View>

            {/* Revenue Breakdown */}
            {detailed && (
                <>
                    <SectionHeader title={t('admin.revenue.title')} colors={colors} />
                    <Card colors={colors} style={st.revenueSummaryCard}>
                        <Text style={[st.revenueSummaryValue, { color: colors.primary }]}>{fmtMoney(stats?.total_revenue, user?.currency)}</Text>
                        <Text style={[st.revenueSummaryLabel, { color: colors.textSecondary }]}>{t('admin.revenue.title')}</Text>
                    </Card>
                    <View style={st.globalKpiGrid}>
                        <TouchableOpacity activeOpacity={0.8} onPress={() => setSeg('finance')} style={[st.globalKpiItem, globalKpiItemStyle]}>
                            <StatCard label={t('admin.revenue.week')} value={fmtMoney(detailed.revenue_week)} icon="calendar" color="#3B82F6" colors={colors} style={st.globalKpiCard} />
                        </TouchableOpacity>
                        <TouchableOpacity activeOpacity={0.8} onPress={() => setSeg('finance')} style={[st.globalKpiItem, globalKpiItemStyle]}>
                            <StatCard label={t('admin.revenue.month')} value={fmtMoney(detailed.revenue_month)} icon="trending-up" color="#8B5CF6" colors={colors} style={st.globalKpiCard} />
                        </TouchableOpacity>
                    </View>

                    <SectionHeader title={t('admin.alerts.title')} colors={colors} />
                    <View style={st.globalKpiGrid}>
                        <TouchableOpacity activeOpacity={0.8} onPress={() => setSeg('support')} style={[st.globalKpiItem, globalKpiItemStyle]}>
                            <StatCard label={t('admin.alerts.openTickets')} value={detailed.open_tickets} icon="chatbubbles" color={colors.warning} colors={colors} style={st.globalKpiCard} />
                        </TouchableOpacity>
                        <TouchableOpacity activeOpacity={0.8} onPress={() => setSeg('stock')} style={[st.globalKpiItem, globalKpiItemStyle]}>
                            <StatCard label={t('admin.alerts.lowStock')} value={detailed.low_stock_count} icon="alert-circle" color={colors.danger} colors={colors} style={st.globalKpiCard} />
                        </TouchableOpacity>
                        <TouchableOpacity activeOpacity={0.8} onPress={() => setSeg('users')} style={[st.globalKpiItem, globalKpiItemStyle]}>
                            <StatCard label={t('admin.alerts.recentSignups')} value={detailed.recent_signups} icon="person-add" color={colors.info} colors={colors} style={st.globalKpiCard} />
                        </TouchableOpacity>
                        {detailed.signups_today !== undefined && (
                            <TouchableOpacity activeOpacity={0.8} onPress={() => setSeg('users')} style={[st.globalKpiItem, globalKpiItemStyle]}>
                                <StatCard label={t('admin.distribution.signups_today')} value={detailed.signups_today} icon="today" color={colors.primary} colors={colors} style={st.globalKpiCard} />
                            </TouchableOpacity>
                        )}
                    </View>

                    {detailed.top_stores.length > 0 && (
                        <>
                            <SectionHeader title={t('admin.topStores.title')} count={detailed.top_stores.length} colors={colors} />
                            {detailed.top_stores.map((s, i) => (
                                <Card key={i} colors={colors}>
                                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                                            <View style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: '#8B5CF6', alignItems: 'center', justifyContent: 'center' }}>
                                                <Text style={{ color: '#fff', fontWeight: '800', fontSize: 12 }}>#{i + 1}</Text>
                                            </View>
                                            <Text style={{ color: colors.text, fontWeight: '600' }}>{s.name}</Text>
                                        </View>
                                        <Text style={{ color: colors.primary, fontWeight: '700' }}>{fmtMoney(s.revenue)}</Text>
                                    </View>
                                    <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 4 }}>
                                        {t('admin.stores.sales', { count: s.sales_count })}
                                    </Text>
                                </Card>
                            ))}
                        </>
                    )}

                    {/* Plan Distribution */}
                    {detailed.users_by_plan && (
                        <>
                            <SectionHeader title={t('admin.distribution.plan')} colors={colors} />
                            <View style={st.globalKpiGrid}>
                                <View style={[st.globalKpiItem, globalKpiItemStyle]}>
                                    <StatCard label={t('admin.distribution.plan_enterprise')} value={detailed.users_by_plan?.enterprise || 0} icon="trophy" color="#8B5CF6" colors={colors} style={st.globalKpiCard} />
                                </View>
                                <View style={[st.globalKpiItem, globalKpiItemStyle]}>
                                    <StatCard label={t('admin.distribution.plan_pro')} value={detailed.users_by_plan?.pro || 0} icon="flash" color="#3B82F6" colors={colors} style={st.globalKpiCard} />
                                </View>
                                <View style={[st.globalKpiItem, globalKpiItemStyle]}>
                                    <StatCard label={t('admin.distribution.plan_starter')} value={detailed.users_by_plan?.starter || 0} icon="leaf" color={colors.primary} colors={colors} style={st.globalKpiCard} />
                                </View>
                                <View style={[st.globalKpiItem, globalKpiItemStyle]}>
                                    <StatCard
                                        label={t('admin.distribution.trials_expiring')}
                                        value={detailed.trials_expiring_soon || 0}
                                        icon="timer"
                                        color={(detailed.trials_expiring_soon || 0) > 0 ? colors.danger : '#6B7280'}
                                        colors={colors}
                                        style={st.globalKpiCard}
                                    />
                                </View>
                            </View>
                        </>
                    )}

                    {detailed.users_by_country && (
                        <>
                            <SectionHeader title={t('admin.distribution.country')} colors={colors} />
                            <View style={st.globalKpiGrid}>
                                {Object.entries(detailed.users_by_country).map(([country, count]) => (
                                    <TouchableOpacity
                                        key={country}
                                        onPress={() => {
                                            setCountryFilter(country);
                                            setSeg('users');
                                        }}
                                        activeOpacity={0.7}
                                        style={[st.globalKpiItem, globalKpiItemStyle]}
                                    >
                                        <StatCard
                                            label={COUNTRY_NAMES[country] || country}
                                            value={count}
                                            icon="globe"
                                            color="#3B82F6"
                                            colors={colors}
                                            style={st.globalKpiCard}
                                        />
                                    </TouchableOpacity>
                                ))}
                            </View>
                        </>
                    )}

                    {detailed.users_by_role && (
                        <>
                            <SectionHeader title={t('admin.distribution.role')} colors={colors} />
                            <View style={st.globalKpiGrid}>
                                {Object.entries(detailed.users_by_role).map(([role, count]) => (
                                    <View key={role} style={[st.globalKpiItem, globalKpiItemStyle]}>
                                        <StatCard label={role} value={count} icon="person" color={roleColors[role] || '#6B7280'} colors={colors} style={st.globalKpiCard} />
                                    </View>
                                ))}
                            </View>
                        </>
                    )}
                </>
            )}
        </View>
    );

    const renderUsers = () => (
        <View>
            <FilterBar
                filters={[
                    { id: 'all', label: t('admin.users.filterAll') },
                    { id: 'shopkeeper', label: t('admin.users.filterShopkeepers') },
                    { id: 'staff', label: t('admin.users.filterStaff') },
                    { id: 'supplier', label: t('admin.users.filterSuppliers') },
                    { id: 'superadmin', label: t('admin.users.filterAdmins') },
                ]}
                active={roleFilter}
                onSelect={setRoleFilter as any}
                colors={colors}
            />
            <SearchBar value={search} onChangeText={setSearch} placeholder={t('admin.placeholders.searchUsers')} colors={colors} />

            {countryFilter !== 'all' && (
                <View style={{ marginBottom: 12 }}>
                    <TouchableOpacity
                        onPress={() => setCountryFilter('all')}
                        style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: colors.primary + '20', padding: 8, borderRadius: 8, alignSelf: 'flex-start' }}
                    >
                        <Ionicons name="close-circle" size={16} color={colors.primary} />
                        <Text style={{ marginLeft: 6, color: colors.primary, fontWeight: '700' }}>
                            {t('admin.users.countryLabel', { country: COUNTRY_NAMES[countryFilter] || countryFilter })}
                        </Text>
                    </TouchableOpacity>
                </View>
            )}

            <SectionHeader
                title={t('admin.users.title')}
                count={users.filter(u =>
                    (roleFilter === 'all' || u.role === roleFilter) &&
                    (countryFilter === 'all' || u.country_code === countryFilter)
                ).length}
                colors={colors}
            />
            {users.filter(u =>
                (roleFilter === 'all' || u.role === roleFilter) &&
                (countryFilter === 'all' || u.country_code === countryFilter) &&
                (!search || (u.name || '').toLowerCase().includes(search.toLowerCase()) || (u.email || '').toLowerCase().includes(search.toLowerCase()))
            ).map((u: any) => (
                <Card key={u.user_id} colors={colors}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
                            <View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: roleColors[u.role] || '#6B7280', alignItems: 'center', justifyContent: 'center' }}>
                                <Text style={{ color: '#fff', fontWeight: '700', fontSize: 13 }}>{(u.name || '?')[0].toUpperCase()}</Text>
                            </View>
                            <View style={{ flex: 1 }}>
                                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                                    <Text style={{ color: colors.text, fontWeight: '600' }}>{u.name}</Text>
                                    <Text style={{ color: colors.textMuted, fontSize: 10 }}>({u.user_id})</Text>
                                </View>
                                <Text style={{ color: colors.textMuted, fontSize: 11 }}>{u.email}</Text>
                                <View style={{ flexDirection: 'row', gap: 10, marginTop: 4, flexWrap: 'wrap' }}>
                                    {u.phone ? (
                                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                                            <Ionicons name="call-outline" size={12} color={colors.primary} />
                                            <Text style={{ color: colors.primary, fontSize: 11, fontWeight: '600' }}>{u.phone}</Text>
                                        </View>
                                    ) : null}
                                    {u.business_type ? (
                                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                                            <Ionicons name="briefcase-outline" size={12} color={colors.textSecondary} />
                                            <Text style={{ color: colors.textSecondary, fontSize: 11 }}>{u.business_type}</Text>
                                        </View>
                                    ) : null}
                                </View>
                            </View>
                        </View>
                        <View style={{ alignItems: 'flex-end', gap: 4, marginLeft: 8 }}>
                            <Badge label={u.role || 'user'} color={roleColors[u.role] || '#6B7280'} />
                            <View style={{ flexDirection: 'row', gap: 4, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                                <Badge label={u.country_code || '--'} color={colors.secondary} />
                                <TouchableOpacity onPress={() => handleToggleUser(u)}>
                                    <Badge label={u.is_active === false ? t('admin.users.banned') : t('admin.users.active')} color={u.is_active === false ? colors.danger : colors.primary} />
                                </TouchableOpacity>
                            </View>
                        </View>
                    </View>
                    <View style={st.detailGrid}>
                        {renderInfoLine('Plan', formatPlanLabel(u.effective_plan || u.subscription_plan || u.plan))}
                        {renderInfoLine('Abonnement', u.effective_subscription_status || u.subscription_status || '—')}
                        {renderInfoLine(t('admin_screen.acces'), formatAccessPhase(u.subscription_access_phase))}
                        {renderInfoLine('Compte', u.account_id || u.parent_user_id || u.user_id)}
                        {renderInfoLine(t('admin_screen.boutique_active'), u.active_store_id)}
                        {renderInfoLine(t('admin_screen.cree_le'), formatDateTime(u.created_at))}
                    </View>
                    <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap', marginTop: 10 }}>
                        <Badge label={u.is_email_verified ? t('admin_screen.e_mail_verifie') : t('admin_screen.e_mail_non_verifie')} color={u.is_email_verified ? colors.primary : colors.warning} />
                        <Badge label={u.is_phone_verified ? t('admin_screen.telephone_verifie') : t('admin_screen.telephone_non_verifie')} color={u.is_phone_verified ? colors.primary : colors.warning} />
                        {u.requires_payment_attention ? <Badge label={t('admin_screen.paiement_a_verifier')} color={colors.danger} /> : null}
                        {u.is_demo ? <Badge label={t('admin_screen.demo')} color="#8B5CF6" /> : null}
                    </View>
                    {isSuperAdmin && !u.parent_user_id && u.role !== 'supplier' && u.role !== 'staff' ? (
                        <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap', marginTop: 12, alignItems: 'center' }}>
                            <Text style={{ color: colors.textMuted, fontSize: 11, fontWeight: '700' }}>Forfait :</Text>
                            {(['starter', 'pro', 'enterprise'] as const).map(plan => {
                                const currentPlan = u.effective_plan || u.subscription_plan || u.plan || 'starter';
                                return (
                                    <ActionButton
                                        key={plan}
                                        label={formatPlanLabel(plan)}
                                        icon={plan === currentPlan ? 'checkmark-circle' : 'card-outline'}
                                        color={plan === currentPlan ? colors.primary : colors.textSecondary}
                                        onPress={() => handleSetPlan(u, plan)}
                                    />
                                );
                            })}
                        </View>
                    ) : null}
                    <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap', marginTop: 12 }}>
                        {u.phone ? <ActionButton label={t('admin_screen.appeler')} icon="call-outline" color={colors.primary} onPress={() => handleCall(u.phone)} /> : null}
                        {u.email ? <ActionButton label={t('admin_screen.e_mail')} icon="mail-outline" color="#8B5CF6" onPress={() => handleEmail(u.email)} /> : null}
                        {u.phone ? <ActionButton label={t('admin_screen.whatsapp')} icon="logo-whatsapp" color={colors.primary} onPress={() => openExternal(`https://wa.me/${String(u.phone).replace(/[^0-9]/g, '')}`)} /> : null}
                        <ActionButton label={t('admin_screen.notifier')} icon="notifications-outline" color={colors.info} onPress={() => openUserCommunication(u)} />
                        <ActionButton label={u.is_active === false ? t('admin_screen.reactiver') : 'Suspendre'} icon={u.is_active === false ? 'checkmark-circle-outline' : 'pause-circle-outline'} color={u.is_active === false ? colors.primary : colors.warning} onPress={() => handleToggleUser(u)} />
                        <ActionButton label={t('admin_screen.supprimer')} icon="trash-outline" color="#DC2626" onPress={() => handleDeleteUser(u)} />
                    </View>
                </Card>
            ))}
        </View>
    );

    const renderStores = () => (
        (() => {
            const filteredStores = stores.filter((s) => {
                if (!search.trim()) return true;
                const query = search.toLowerCase();
                return [
                    s.name,
                    s.owner_name,
                    s.owner_email,
                    s.store_id,
                ].some((value) => String(value || '').toLowerCase().includes(query));
            });

            return (
                <View>
                    <SearchBar value={search} onChangeText={setSearch} placeholder={t('admin.placeholders.searchStores')} colors={colors} />
                    <SectionHeader title={t('admin.segments.stores')} count={filteredStores.length} colors={colors} />
                    {filteredStores.map(s => (
                        <Card key={s.store_id} colors={colors}>
                            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                                <View style={{ flex: 1 }}>
                                    <Text style={{ color: colors.text, fontWeight: '700', fontSize: 16 }}>{s.name}</Text>
                                    <Text style={{ color: colors.textMuted, fontSize: 13 }}>{t('admin.stores.owner')}: {s.owner_name}</Text>
                                    <Text style={{ color: colors.textMuted, fontSize: 11 }}>{s.owner_email}</Text>
                                </View>
                                <Text style={{ color: colors.primary, fontWeight: '800' }}>{fmtMoney(s.total_revenue)}</Text>
                            </View>
                            <View style={st.metricRow}>
                                {renderMetricPill('Produits', formatNumber(s.product_count || 0), '#3B82F6')}
                                {renderMetricPill('Ventes', formatNumber(s.sales_count || 0), colors.warning)}
                                {renderMetricPill('CA', fmtMoney(s.total_revenue), colors.primary)}
                            </View>
                            <View style={st.detailGrid}>
                                {renderInfoLine(t('admin_screen.id_boutique'), s.store_id)}
                                {renderInfoLine(t('admin_screen.id_proprietaire'), s.user_id)}
                                {renderInfoLine(t('admin_screen.creee_le'), formatDateTime(s.created_at))}
                            </View>
                            <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap', marginTop: 12 }}>
                                <ActionButton label={t('admin_screen.contacter')} icon="mail-outline" color="#8B5CF6" onPress={() => handleEmail(s.owner_email)} />
                                <ActionButton label={t('admin_screen.voir_utilisateurs')} icon="people-outline" color="#3B82F6" onPress={() => { setSeg('users'); setSearch(s.owner_email || s.owner_name || ''); }} />
                                <ActionButton label={t('admin_screen.voir_stock')} icon="cube-outline" color={colors.primary} onPress={() => { setSeg('stock'); setSearch(s.store_id); }} />
                            </View>
                        </Card>
                    ))}
                    {filteredStores.length === 0 && (
                        <EmptyState icon="business-outline" message={t('admin.stores.empty') || t('admin.stock.empty')} colors={colors} />
                    )}
                </View>
            );
        })()
    );

    const renderSubscriptions = () => (
        <View>
            <FilterBar
                filters={[
                    { id: 'all', label: t('admin_screen.tous') },
                    { id: 'active', label: t('admin_screen.actifs') },
                    { id: 'expired', label: t('admin_screen.expires') },
                    { id: 'cancelled', label: t('admin_screen.annules') },
                ]}
                active={subscriptionStatusFilter}
                onSelect={setSubscriptionStatusFilter as any}
                colors={colors}
            />
            <FilterBar
                filters={[
                    { id: 'all', label: t('admin_screen.tous_les_providers') },
                    { id: 'stripe', label: t('admin_screen.stripe') },
                    { id: 'revenuecat', label: t('admin_screen.revenuecat') },
                    { id: 'none', label: t('admin_screen.sans_provider') },
                ]}
                active={subscriptionProviderFilter}
                onSelect={setSubscriptionProviderFilter as any}
                colors={colors}
            />
            <SearchBar value={subscriptionSearch} onChangeText={setSubscriptionSearch} placeholder={t('admin_screen.compte_proprietaire_e_mail_devise')} colors={colors} />

            {subscriptionOverview && (
                <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
                    <StatCard label={t('admin_screen.payants_actifs')} value={subscriptionOverview.active_paid_accounts || 0} icon="card" color="#3B82F6" colors={colors} />
                    <StatCard label={t('admin_screen.trials_actifs')} value={subscriptionOverview.active_trials || 0} icon="flash" color="#8B5CF6" colors={colors} />
                    <StatCard label={t('admin_screen.trials_7_j')} value={subscriptionOverview.trials_expiring_7d || 0} icon="time" color={colors.warning} colors={colors} />
                    <StatCard label={t('admin_screen.expirations_proches')} value={subscriptionOverview.subscriptions_expiring_soon || 0} icon="alert-circle" color={colors.danger} colors={colors} />
                </View>
            )}

            {subscriptionAlerts?.items?.length > 0 && (
                <View style={{ marginBottom: 16 }}>
                    <SectionHeader title={t('admin_screen.alertes_abonnements')} count={subscriptionAlerts.items.length} colors={colors} />
                    {subscriptionAlerts.items.map((alert: any, index: number) => (
                        <Card key={`${alert.code}-${index}`} colors={colors}>
                            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                                <Text style={{ color: colors.text, fontWeight: '700', flex: 1 }}>{alert.title}</Text>
                                <Badge label={`${alert.count || 0}`} color={alert.severity === 'critical' ? colors.danger : colors.warning} />
                            </View>
                            <Text style={{ color: colors.textSecondary, fontSize: 13 }}>{alert.message}</Text>
                        </Card>
                    ))}
                </View>
            )}

            <SectionHeader title={t('admin_screen.comptes_abonnes')} count={subscriptionAccounts.length} colors={colors} />
            {subscriptionAccounts.map((account: any) => {
                const actionGraceId = `${account.account_id}:grace:7`;
                const actionReadOnlyId = `${account.account_id}:readonly:${account.manual_read_only_enabled ? 'off' : 'on'}`;
                return (
                    <Card key={account.account_id} colors={colors}>
                        <View style={{ gap: 8 }}>
                            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                                <View style={{ flex: 1 }}>
                                    <Text style={{ color: colors.text, fontWeight: '700', fontSize: 15 }}>{account.display_name || account.owner_name || account.account_id}</Text>
                                    <Text style={{ color: colors.textMuted, fontSize: 12 }}>{account.owner_email || account.billing_contact_email || '—'}</Text>
                                </View>
                                <Badge label={formatPlanLabel(account.plan)} color={account.plan === 'enterprise' ? '#8B5CF6' : account.plan === 'pro' ? '#3B82F6' : colors.primary} />
                            </View>

                            <Text style={{ color: colors.textSecondary, fontSize: 12 }}>
                                {formatProviderLabel(account.subscription_provider)} · {formatAccessPhase(account.subscription_access_phase)} · {account.country_code || '—'} · {account.currency || '—'}
                            </Text>
                            <Text style={{ color: colors.textMuted, fontSize: 12 }}>
                                {t('admin_screen.boutiques')} {account.stores_count || 0} {t('admin_screen.utilisateurs_2')} {account.users_count || 0}
                            </Text>
                            {(account.last_payment_amount || account.last_payment_at) && (
                                <Text style={{ color: colors.textMuted, fontSize: 12 }}>
                                    {t('admin_screen.dernier_paiement')} {account.last_payment_amount ? fmtMoney(account.last_payment_amount, account.last_payment_currency || account.currency) : '—'} · {formatDateTime(account.last_payment_at)}
                                </Text>
                            )}

                            <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap', marginTop: 4 }}>
                                <TouchableOpacity
                                    onPress={() => handleGrantGrace(account.account_id, 7)}
                                    disabled={subscriptionActionId === actionGraceId}
                                    style={{ backgroundColor: '#3B82F622', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8, opacity: subscriptionActionId === actionGraceId ? 0.6 : 1 }}
                                >
                                    <Text style={{ color: '#3B82F6', fontSize: 12, fontWeight: '700' }}>
                                        {subscriptionActionId === actionGraceId ? 'Traitement…' : 'Accorder 7 jours'}
                                    </Text>
                                </TouchableOpacity>
                                <TouchableOpacity
                                    onPress={() => handleToggleReadOnly(account.account_id, !account.manual_read_only_enabled)}
                                    disabled={subscriptionActionId === actionReadOnlyId}
                                    style={{ backgroundColor: account.manual_read_only_enabled ? '#10B98122' : '#F59E0B22', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8, opacity: subscriptionActionId === actionReadOnlyId ? 0.6 : 1 }}
                                >
                                    <Text style={{ color: account.manual_read_only_enabled ? colors.primary : colors.warning, fontSize: 12, fontWeight: '700' }}>
                                        {subscriptionActionId === actionReadOnlyId
                                            ? 'Traitement…'
                                            : account.manual_read_only_enabled
                                                ? 'Retirer lecture seule'
                                                : 'Passer en lecture seule'}
                                    </Text>
                                </TouchableOpacity>
                            </View>
                        </View>
                    </Card>
                );
            })}
            {subscriptionAccounts.length === 0 && <EmptyState icon="card-outline" message={t('admin_screen.aucun_compte_ne_correspond_aux_filtres')} colors={colors} />}

            <SectionHeader title={t('admin_screen.evenements_recents')} count={subscriptionEvents.length} colors={colors} />
            {subscriptionEvents.slice(0, 12).map((event: any, index: number) => (
                <Card key={event.event_id || `${event.account_id}-${index}`} colors={colors}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                        <Text style={{ color: colors.text, fontWeight: '700', flex: 1 }}>{event.event_type || t('admin_screen.evenement')}</Text>
                        <Badge label={formatProviderLabel(event.provider)} color="#8B5CF6" />
                    </View>
                    <Text style={{ color: colors.textSecondary, fontSize: 12 }}>{event.account_id || '—'} · {event.status || '—'}</Text>
                    <Text style={{ color: colors.textMuted, fontSize: 11, marginTop: 4 }}>{formatDateTime(event.created_at)}</Text>
                </Card>
            ))}
        </View>
    );

    const renderDemos = () => (
        <View>
            <FilterBar
                filters={[
                    { id: 'all', label: t('admin_screen.tous_statuts') },
                    { id: 'active', label: t('admin_screen.actives') },
                    { id: 'expired', label: t('admin_screen.expirees') },
                    { id: 'cleaned', label: t('admin_screen.nettoyees') },
                ]}
                active={demoStatusFilter}
                onSelect={setDemoStatusFilter as any}
                colors={colors}
            />
            <FilterBar
                filters={[
                    { id: 'all', label: t('admin_screen.tous_types') },
                    { id: 'retail', label: t('admin_screen.commerce') },
                    { id: 'restaurant', label: t('admin_screen.restaurant') },
                    { id: 'enterprise', label: t('admin_screen.enterprise') },
                ]}
                active={demoTypeFilter}
                onSelect={setDemoTypeFilter as any}
                colors={colors}
            />
            <FilterBar
                filters={[
                    { id: 'all', label: t('admin_screen.toutes_surfaces') },
                    { id: 'mobile', label: t('admin_screen.mobile') },
                    { id: 'web', label: t('admin_screen.web') },
                ]}
                active={demoSurfaceFilter}
                onSelect={setDemoSurfaceFilter as any}
                colors={colors}
            />
            <SearchBar value={demoSearch} onChangeText={setDemoSearch} placeholder={t('admin_screen.session_e_mail_compte')} colors={colors} />

            {demoOverview && (
                <>
                    <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
                        <StatCard label={t('admin_screen.actives')} value={demoOverview.active_sessions || 0} icon="flash" color={colors.primary} colors={colors} />
                        <StatCard label={t('admin_screen.expirees')} value={demoOverview.expired_sessions || 0} icon="time" color={colors.warning} colors={colors} />
                        <StatCard label={t('admin_screen.nettoyees')} value={demoOverview.cleaned_sessions || 0} icon="trash" color="#8B5CF6" colors={colors} />
                        <StatCard label={t('admin_screen.contacts_captes')} value={demoOverview.contacts_captured || 0} icon="mail" color="#3B82F6" colors={colors} />
                    </View>

                    {Object.keys(demoOverview.by_currency || {}).length > 0 && (
                        <Card colors={colors} style={{ marginBottom: 12 }}>
                            <Text style={{ color: colors.text, fontWeight: '800', fontSize: 13, marginBottom: 10, textTransform: 'uppercase', letterSpacing: 0.5 }}>{t('admin_screen.par_devise')}</Text>
                            {Object.entries(demoOverview.by_currency as Record<string, number>).map(([currency, count]) => {
                                const total = demoOverview.total_sessions || 1;
                                const pct = Math.round((count / total) * 100);
                                const colorMap: Record<string, string> = { XOF: colors.primary, XAF: '#14B8A6', EUR: '#3B82F6', USD: '#8B5CF6', GNF: colors.warning, CDF: '#F97316' };
                                const barColor = colorMap[currency] || '#6B7280';
                                return (
                                    <View key={currency} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 }}>
                                        <Text style={{ color: colors.text, fontWeight: '800', fontSize: 13, width: 36 }}>{currency === 'unknown' ? '—' : currency}</Text>
                                        <View style={{ flex: 1, height: 6, backgroundColor: colors.glassBorder, borderRadius: 3, overflow: 'hidden' }}>
                                            <View style={{ width: `${pct}%`, height: '100%', backgroundColor: barColor, borderRadius: 3 }} />
                                        </View>
                                        <Text style={{ color: colors.textMuted, fontSize: 12, width: 28, textAlign: 'right' }}>{count}</Text>
                                        <Text style={{ color: colors.textMuted, fontSize: 11, width: 32 }}>{pct}%</Text>
                                    </View>
                                );
                            })}
                        </Card>
                    )}

                    {Object.keys(demoOverview.by_country || {}).length > 0 && (
                        <Card colors={colors} style={{ marginBottom: 12 }}>
                            <Text style={{ color: colors.text, fontWeight: '800', fontSize: 13, marginBottom: 10, textTransform: 'uppercase', letterSpacing: 0.5 }}>{t('admin_screen.par_pays')}</Text>
                            {Object.entries(demoOverview.by_country as Record<string, number>).slice(0, 10).map(([country, count]) => {
                                const total = demoOverview.total_sessions || 1;
                                const pct = Math.round((count / total) * 100);
                                return (
                                    <View key={country} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 6 }}>
                                        <Text style={{ color: colors.textSecondary, fontWeight: '700', fontSize: 12, width: 36 }}>{country === 'unknown' ? '—' : country}</Text>
                                        <View style={{ flex: 1, height: 4, backgroundColor: colors.glassBorder, borderRadius: 2, overflow: 'hidden' }}>
                                            <View style={{ width: `${pct}%`, height: '100%', backgroundColor: colors.primary, borderRadius: 2, opacity: 0.7 }} />
                                        </View>
                                        <Text style={{ color: colors.textMuted, fontSize: 12, width: 28, textAlign: 'right' }}>{count}</Text>
                                    </View>
                                );
                            })}
                        </Card>
                    )}
                </>
            )}

            <SectionHeader title={t('admin_screen.sessions_demo')} count={demoSessionsTotal || demoSessions.length} colors={colors} />
            {demoSessions.map((session: any) => (
                <Card key={session.demo_session_id} colors={colors}>
                    <View style={{ gap: 8 }}>
                        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                            <View style={{ flex: 1 }}>
                                <Text style={{ color: colors.text, fontWeight: '700' }}>{session.demo_session_id}</Text>
                                <Text style={{ color: colors.textMuted, fontSize: 12 }}>{session.account_id || session.owner_user_id || '—'}</Text>
                            </View>
                            <Badge
                                label={formatDemoStatusLabel(session.status)}
                                color={session.status === 'active' ? colors.primary : session.status === 'expired' ? colors.warning : '#8B5CF6'}
                            />
                        </View>
                        <Text style={{ color: colors.textSecondary, fontSize: 12 }}>
                            {formatDemoTypeLabel(session.demo_type)} · {(session.surface || '—').toUpperCase()} · {session.country_code || '—'} · {session.currency || '—'}
                        </Text>
                        <Text style={{ color: colors.textSecondary, fontSize: 12 }}>
                            {t('admin_screen.contact')} {session.contact_email || t('admin_screen.non_capte')}
                        </Text>
                        <Text style={{ color: colors.textMuted, fontSize: 12 }}>
                            {t('admin_screen.debut')} {formatDateTime(session.started_at || session.created_at)}
                        </Text>
                        <Text style={{ color: colors.textMuted, fontSize: 12 }}>
                            {t('admin_screen.expiration')} {formatDateTime(session.expires_at)} {t('admin_screen.restant')} {formatRemainingDuration(session.remaining_seconds)}
                        </Text>
                    </View>
                </Card>
            ))}
            {demoSessions.length === 0 && <EmptyState icon="sparkles-outline" message={t('admin_screen.aucune_session_demo_ne_correspond_aux')} colors={colors} />}
        </View>
    );

    const renderStock = () => (
        <View>
            <SearchBar value={search} onChangeText={setSearch} placeholder={t('admin.placeholders.searchProducts')} colors={colors} />
            <SectionHeader title={t('admin.segments.stock')} count={products.length} colors={colors} />
            {products.map(p => (
                <Card key={p.product_id} colors={colors}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
                        <View style={{ flex: 1 }}>
                            <Text style={{ color: colors.text, fontWeight: '700' }}>{p.name}</Text>
                            <Text style={{ color: colors.textMuted, fontSize: 12 }}>
                                {t('admin.stock.units', { count: (p as any).quantity || (p as any).current_stock || 0 })} · {t('admin.stock.seller')}: {(p as any).seller_name || (p as any).owner_name}
                            </Text>
                            <Text style={{ color: colors.textMuted, fontSize: 10 }}>{t('admin_screen.id')} {p.product_id}</Text>
                        </View>
                        <Badge label={p.is_active ? 'Actif' : t('admin_screen.masque')} color={p.is_active ? colors.primary : '#6B7280'} />
                    </View>
                    <View style={st.metricRow}>
                        {renderMetricPill('Stock', formatNumber((p as any).quantity || (p as any).current_stock || 0), ((p as any).quantity || 0) <= (p.min_stock || 0) ? colors.danger : colors.primary)}
                        {renderMetricPill('Achat', fmtMoney(p.purchase_price || 0), colors.warning)}
                        {renderMetricPill('Vente', fmtMoney(p.selling_price || 0), '#3B82F6')}
                    </View>
                    <View style={st.detailGrid}>
                        {renderInfoLine('Stock minimum', p.min_stock)}
                        {renderInfoLine('Stock maximum', p.max_stock)}
                        {renderInfoLine(t('admin_screen.categorie'), (p as any).category_name || p.category_id)}
                        {renderInfoLine('Boutique', (p as any).store_name || (p as any).store_id || p.location_id)}
                        {renderInfoLine('SKU', p.sku)}
                        {renderInfoLine(t('admin_screen.cree_le'), formatDateTime(p.created_at))}
                    </View>
                    <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap', marginTop: 12 }}>
                        <ActionButton
                            label={p.is_active ? t('admin.actions.disable') : t('admin.actions.enable')}
                            icon={p.is_active ? 'eye' : 'eye-off'}
                            color={p.is_active ? '#3B82F6' : '#6B7280'}
                            onPress={() => handleToggleProduct(p)}
                        />
                        <ActionButton
                            label={t('admin.stock.deleteBtn')}
                            icon="trash"
                            color={colors.danger}
                            onPress={() => handleDeleteProduct(p)}
                        />
                    </View>
                </Card>
            ))}
            {products.length === 0 && <EmptyState icon="cube-outline" message={t('admin.stock.empty')} colors={colors} />}
        </View>
    );

    const renderFinance = () => (
        <View>
            <SectionHeader title={t('admin.segments.finance')} colors={colors} />
            {stats && (
                <LinearGradient colors={['#7C3AED', '#4F46E5']} style={{ borderRadius: 16, padding: 20, marginBottom: 12 }}>
                    <Text style={{ color: 'rgba(255,255,255,0.7)', fontSize: 13 }}>{t('admin.revenue.total_label')}</Text>
                    <Text style={{ color: '#fff', fontSize: 32, fontWeight: '800', marginTop: 4 }}>{fmtMoney(stats.total_revenue, user?.currency)}</Text>
                    <View style={{ flexDirection: 'row', gap: 20, marginTop: 12 }}>
                        <View><Text style={{ color: 'rgba(255,255,255,0.6)', fontSize: 11 }}>{t('admin.segments.sales')}</Text><Text style={{ color: '#fff', fontWeight: '700' }}>{stats.sales}</Text></View>
                        <View><Text style={{ color: 'rgba(255,255,255,0.6)', fontSize: 11 }}>{t('admin.segments.stock')}</Text><Text style={{ color: '#fff', fontWeight: '700' }}>{stats.products}</Text></View>
                        <View><Text style={{ color: 'rgba(255,255,255,0.6)', fontSize: 11 }}>{t('admin.segments.stores')}</Text><Text style={{ color: '#fff', fontWeight: '700' }}>{stats.stores}</Text></View>
                    </View>
                </LinearGradient>
            )}
            {detailed && (
                <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                    <StatCard label={t('admin.revenue.today')} value={fmtMoney(detailed.revenue_today)} icon="today" color={colors.primary} colors={colors} />
                    <StatCard label={t('admin.revenue.week')} value={fmtMoney(detailed.revenue_week)} icon="calendar" color="#3B82F6" colors={colors} />
                    <StatCard label={t('admin.revenue.month')} value={fmtMoney(detailed.revenue_month)} icon="stats-chart" color="#8B5CF6" colors={colors} />
                </View>
            )}
        </View>
    );

    const renderCRM = () => (
        <View>
            <SearchBar value={search} onChangeText={setSearch} placeholder={t('admin.placeholders.searchCustomers')} colors={colors} />
            <SectionHeader title={t('admin.segments.crm')} count={customers.length} colors={colors} />
            {customers.map((c: any) => (
                <Card key={c.customer_id || c.name} colors={colors}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
                            <View style={{ width: 32, height: 32, borderRadius: 16, backgroundColor: colors.info, alignItems: 'center', justifyContent: 'center' }}>
                                <Text style={{ color: '#fff', fontWeight: '700' }}>{(c.name || '?')[0].toUpperCase()}</Text>
                            </View>
                            <View style={{ flex: 1 }}>
                                <Text style={{ color: colors.text, fontWeight: '600' }}>{c.name}</Text>
                                <Text style={{ color: colors.textMuted, fontSize: 11 }} numberOfLines={1}>{c.phone || c.email || 'N/A'}</Text>
                                <View style={{ flexDirection: 'row', gap: 10, flexWrap: 'wrap', marginTop: 4 }}>
                                    {c.store_name ? <Text style={{ color: colors.textSecondary, fontSize: 11 }}>{t('admin_screen.boutique')} {c.store_name}</Text> : null}
                                    {c.last_purchase_at ? <Text style={{ color: colors.textMuted, fontSize: 11 }}>{t('admin_screen.dernier_achat')} {new Date(c.last_purchase_at).toLocaleDateString()}</Text> : null}
                                </View>
                            </View>
                        </View>
                        {c.total_purchases > 0 && <Text style={{ color: colors.primary, fontWeight: '700', marginLeft: 8 }}>{fmtMoney(c.total_purchases, user?.currency)}</Text>}
                    </View>
                    <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap', marginTop: 12 }}>
                        {c.phone ? <ActionButton label={t('admin_screen.appeler')} icon="call-outline" color={colors.primary} onPress={() => handleCall(c.phone)} /> : null}
                        {c.email ? <ActionButton label={t('admin_screen.e_mail')} icon="mail-outline" color="#8B5CF6" onPress={() => handleEmail(c.email)} /> : null}
                        {c.phone ? <ActionButton label={t('admin_screen.whatsapp')} icon="logo-whatsapp" color={colors.primary} onPress={() => openExternal(`https://wa.me/${String(c.phone).replace(/[^0-9]/g, '')}`)} /> : null}
                    </View>
                </Card>
            ))}
            {customers.length === 0 && <EmptyState icon="people-outline" message={t('admin.users.empty')} colors={colors} />}
        </View>
    );

    const renderSupport = () => (
        <View>
            <FilterBar
                filters={[
                    { id: 'all', label: t('admin.support.filterAll') },
                    { id: 'open', label: t('admin.support.filterOpen') },
                    { id: 'in_progress', label: t('admin_screen.en_cours') },
                    { id: 'pending', label: t('admin.support.filterPending') },
                    { id: 'closed', label: t('admin.support.filterClosed') }
                ]}
                active={ticketFilter}
                onSelect={setTicketFilter as any}
                colors={colors}
            />
            <SectionHeader title={t('admin.segments.support')} count={tickets.length} colors={colors} />
            {tickets.map((t_info: any) => (
                <Card key={t_info.ticket_id} colors={colors}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 6, gap: 8 }}>
                        <Text style={{ color: colors.text, fontWeight: '600', flex: 1 }} numberOfLines={1}>{t_info.subject}</Text>
                        <Badge label={t_info.status} color={statusColors[t_info.status] || '#6B7280'} />
                    </View>
                    <View style={st.detailGrid}>
                        {renderInfoLine('Utilisateur', t_info.user_name)}
                        {renderInfoLine('E-mail', t_info.user_email)}
                        {renderInfoLine('Type', t_info.type)}
                        {renderInfoLine('Plan', t_info.plan)}
                        {renderInfoLine('Surface', t_info.support_surface)}
                        {renderInfoLine(t('admin_screen.priorite'), t_info.priority)}
                        {renderInfoLine('ID ticket', t_info.ticket_id)}
                        {renderInfoLine(t('admin_screen.cree_le'), formatDateTime(t_info.created_at))}
                        {renderInfoLine(t('admin_screen.mis_a_jour'), formatDateTime(t_info.updated_at))}
                        {renderInfoLine('Messages', t_info.messages?.length || 0)}
                    </View>
                    {t_info.messages?.length > 0 && (
                        <View style={{ backgroundColor: colors.inputBg, borderRadius: 10, padding: 10, marginTop: 10, borderWidth: 1, borderColor: colors.glassBorder }}>
                            <Text style={{ color: colors.textMuted, fontSize: 11, fontWeight: '700', marginBottom: 4 }}>{t('admin_screen.dernier_message')}</Text>
                            <Text style={{ color: colors.textSecondary, fontSize: 12 }} numberOfLines={4}>
                                {t_info.messages[t_info.messages.length - 1]?.content}
                            </Text>
                        </View>
                    )}
                    <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap', marginTop: 12 }}>
                        {t_info.status !== 'closed' && (
                            <>
                                {t_info.request_type === 'remote_assistance' ? (
                                    <ActionButton
                                        label={assistingTicketId === t_info.ticket_id ? 'Ouverture...' : t('admin_screen.acceder_au_compte')}
                                        icon="log-in-outline"
                                        color={colors.primary}
                                        onPress={() => handleAssistTicket(t_info)}
                                    />
                                ) : null}
                                <ActionButton label={t('admin.actions.reply')} icon="chatbubble-outline" color={colors.primary} onPress={() => setReplyingTo(replyingTo === t_info.ticket_id ? null : t_info.ticket_id)} />
                                <ActionButton label={t('admin.actions.close')} icon="checkmark-circle-outline" color={colors.primary} onPress={() => handleCloseTicket(t_info.ticket_id)} />
                            </>
                        )}
                        {t_info.user_email ? <ActionButton label={t('admin_screen.e_mail')} icon="mail-outline" color="#8B5CF6" onPress={() => handleEmail(t_info.user_email)} /> : null}
                    </View>
                    {replyingTo === t_info.ticket_id && (
                        <View style={{ marginTop: 12, gap: 8 }}>
                            <TextInput
                                value={replyText}
                                onChangeText={setReplyText}
                                placeholder={t('admin.placeholders.reply')}
                                placeholderTextColor={colors.textMuted}
                                style={{ backgroundColor: colors.inputBg, borderRadius: 8, padding: 10, color: colors.text, borderWidth: 1, borderColor: colors.glassBorder }}
                                multiline
                            />
                            <TouchableOpacity
                                onPress={() => handleReply(t_info.ticket_id, 'ticket')}
                                style={{ backgroundColor: colors.primary, borderRadius: 8, padding: 10, alignItems: 'center' }}
                            >
                                <Text style={{ color: '#fff', fontWeight: '700' }}>{t('admin.actions.send')}</Text>
                            </TouchableOpacity>
                        </View>
                    )}
                </Card>
            ))}
            {tickets.length === 0 && <EmptyState icon="help-buoy-outline" message={t('admin.support.empty')} colors={colors} />}
        </View>
    );

    const renderDisputes = () => (
        <View>
            <FilterBar
                filters={[
                    { id: 'all', label: t('admin.disputes.filterAll') },
                    { id: 'open', label: t('admin.disputes.filterOpen') },
                    { id: 'investigating', label: t('admin.disputes.filterInvestigating') },
                    { id: 'resolved', label: t('admin.disputes.filterResolved') },
                    { id: 'rejected', label: t('admin.disputes.filterRejected') }
                ]}
                active={disputeFilter}
                onSelect={setDisputeFilter as any}
                colors={colors}
            />
            {disputeStats && (
                <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
                    <StatCard label={t('admin.disputes.statsOpen') || 'Ouverts'} value={disputeStats.open} icon="alert-circle" color={colors.warning} colors={colors} />
                    <StatCard label={t('admin.disputes.statsInvestigating') || 'En cours'} value={disputeStats.investigating} icon="search" color="#3B82F6" colors={colors} />
                    <StatCard label={t('admin.disputes.statsResolved') || t('admin_screen.resolus')} value={disputeStats.resolved} icon="checkmark-circle" color={colors.primary} colors={colors} />
                </View>
            )}
            <SectionHeader title={t('admin.segments.disputes')} count={disputes.length} colors={colors} />
            {disputes.map((d: any) => (
                <Card key={d.dispute_id} colors={colors}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                        <Text style={{ color: colors.text, fontWeight: '600', flex: 1 }} numberOfLines={1}>{d.subject}</Text>
                        <Badge label={d.status} color={statusColors[d.status] || '#6B7280'} />
                    </View>
                    <Text style={{ color: colors.textSecondary, fontSize: 12 }}>
                        {d.reporter_name} ({d.reporter_id}) · {t('admin.disputes.type')}: {d.type}
                    </Text>
                    <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 4 }}>{d.description}</Text>

                    {d.resolution && (
                        <View style={{ marginTop: 8, padding: 8, backgroundColor: colors.bgLight, borderRadius: 8, borderWidth: 1, borderColor: '#10B98133' }}>
                            <Text style={{ color: colors.primary, fontSize: 11, fontWeight: '700' }}>{t('admin.disputes.resolutionLabel') || t('admin_screen.resolution')}</Text>
                            <Text style={{ color: colors.text, fontSize: 12 }}>{d.resolution}</Text>
                        </View>
                    )}

                    {d.status !== 'resolved' && d.status !== 'rejected' && (
                        <View style={{ marginTop: 12, gap: 8 }}>
                            <TextInput
                                value={disputeResolution}
                                onChangeText={setDisputeResolution}
                                placeholder={t('admin.placeholders.disputeResolution')}
                                placeholderTextColor={colors.textMuted}
                                style={{ backgroundColor: colors.inputBg, borderRadius: 8, padding: 10, color: colors.text, borderWidth: 1, borderColor: colors.glassBorder }}
                                multiline
                            />
                            <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
                                <TouchableOpacity onPress={() => handleUpdateDisputeStatus(d.dispute_id, 'investigating')} style={{ backgroundColor: '#3B82F622', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8, flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                                    <Ionicons name="search" size={14} color="#3B82F6" />
                                    <Text style={{ color: '#3B82F6', fontSize: 12, fontWeight: '600' }}>{t('admin.disputes.investigateBtn')}</Text>
                                </TouchableOpacity>
                                <TouchableOpacity onPress={() => handleUpdateDisputeStatus(d.dispute_id, 'resolved')} style={{ backgroundColor: '#10B98122', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8, flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                                    <Ionicons name="checkmark-circle" size={14} color={colors.primary} />
                                    <Text style={{ color: colors.primary, fontSize: 12, fontWeight: '600' }}>{t('admin.disputes.resolveBtn')}</Text>
                                </TouchableOpacity>
                                <TouchableOpacity onPress={() => handleUpdateDisputeStatus(d.dispute_id, 'rejected')} style={{ backgroundColor: '#EF444422', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8, flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                                    <Ionicons name="close-circle" size={14} color={colors.danger} />
                                    <Text style={{ color: colors.danger, fontSize: 12, fontWeight: '600' }}>{t('admin.disputes.rejectBtn')}</Text>
                                </TouchableOpacity>
                            </View>
                        </View>
                    )}
                </Card>
            ))}
            {disputes.length === 0 && <EmptyState icon="warning-outline" message={t('admin.disputes.empty')} colors={colors} />}
        </View>
    );

    const renderComms = () => (
        <View>
            <SectionHeader title={t('admin.segments.comms')} colors={colors} />
            <Card colors={colors}>
                <TextInput
                    value={msgTitle}
                    onChangeText={setMsgTitle}
                    placeholder={t('admin.placeholders.msgTitle')}
                    placeholderTextColor={colors.textMuted}
                    style={{ backgroundColor: colors.inputBg, borderRadius: 8, padding: 10, color: colors.text, borderWidth: 1, borderColor: colors.glassBorder, marginBottom: 8 }}
                />
                <TextInput
                    value={msgContent}
                    onChangeText={setMsgContent}
                    placeholder={t('admin.placeholders.msgContent')}
                    placeholderTextColor={colors.textMuted}
                    style={{ backgroundColor: colors.inputBg, borderRadius: 8, padding: 10, color: colors.text, borderWidth: 1, borderColor: colors.glassBorder, minHeight: 80, marginBottom: 8 }}
                    multiline
                />
                <View style={{ backgroundColor: colors.inputBg, borderRadius: 10, borderWidth: 1, borderColor: colors.glassBorder, padding: 10, marginBottom: 8, gap: 8 }}>
                    <Text style={{ color: colors.textSecondary, fontSize: 12, fontWeight: '700' }}>{t('admin_screen.aide_ia')}</Text>
                    <TextInput
                        value={msgAiObjective}
                        onChangeText={setMsgAiObjective}
                        placeholder={t('admin_screen.objectif_de_la_notification')}
                        placeholderTextColor={colors.textMuted}
                        style={{ color: colors.text, minHeight: 54 }}
                        multiline
                    />
                    <TouchableOpacity
                        onPress={handleGenerateNotificationMessage}
                        disabled={msgAiGenerating}
                        style={{ backgroundColor: '#8B5CF6', borderRadius: 8, padding: 10, alignItems: 'center', opacity: msgAiGenerating ? 0.7 : 1 }}
                    >
                        <Text style={{ color: '#fff', fontWeight: '700' }}>{msgAiGenerating ? t('admin_screen.generation') : t('admin_screen.generer_avec_l_ia')}</Text>
                    </TouchableOpacity>
                    {!!msgAiRationale && (
                        <Text style={{ color: colors.textMuted, fontSize: 11 }}>{msgAiRationale}</Text>
                    )}
                </View>
                <Text style={{ color: colors.textSecondary, fontSize: 12, marginBottom: 6 }}>{t('admin.comms.targetLabel')}:</Text>
                <Text style={{ color: colors.textMuted, fontSize: 11, marginBottom: 8 }}>
                    {t('admin_screen.pour_cibler_les_personnes_qui_ont')}
                </Text>
                <FilterBar
                    filters={[
                        { id: 'all', label: t('admin.comms.targetAll') },
                        { id: 'anonymous_installations', label: t('admin_screen.installations_sans_compte') },
                        { id: 'shopkeeper', label: t('admin.comms.targetShopkeepers') },
                        { id: 'supplier', label: t('admin.comms.targetSuppliers') },
                        { id: 'staff', label: t('admin_screen.staff') },
                        { id: 'specific', label: t('admin.comms.targetSpecific') }
                    ]}
                    active={msgTarget}
                    onSelect={(value) => {
                        const nextTarget = value as AdminMessageTarget;
                        setMsgTarget(nextTarget);
                        if (nextTarget === 'anonymous_installations') {
                            setMsgChannels(['push']);
                        }
                    }}
                    colors={colors}
                />

                {msgTarget === 'specific' && (
                    <TextInput
                        value={targetUserId}
                        onChangeText={setTargetUserId}
                        placeholder={t('admin.placeholders.targetUserId')}
                        placeholderTextColor={colors.textMuted}
                        style={{ backgroundColor: colors.inputBg, borderRadius: 8, padding: 10, color: colors.text, borderWidth: 1, borderColor: colors.glassBorder, marginTop: 8, marginBottom: 8 }}
                    />
                )}

                {msgTarget === 'anonymous_installations' && (
                    <View style={{ gap: 8, marginTop: 8, marginBottom: 8 }}>
                        <Text style={{ color: colors.textSecondary, fontSize: 12 }}>{t('admin_screen.filtres_installations_anonymes')}</Text>
                        <FilterBar
                            filters={ADMIN_INSTALLATION_COUNTRIES.map((item) => ({ id: item.code, label: item.label }))}
                            active={msgInstallationCountry}
                            onSelect={setMsgInstallationCountry}
                            colors={colors}
                        />
                        <FilterBar
                            filters={ADMIN_INSTALLATION_LANGUAGES.map((item) => ({ id: item.code, label: item.label }))}
                            active={msgInstallationLanguage}
                            onSelect={setMsgInstallationLanguage}
                            colors={colors}
                        />
                        <FilterBar
                            filters={ADMIN_INSTALLATION_PLATFORMS.map((item) => ({ id: item.code, label: item.label }))}
                            active={msgInstallationPlatform}
                            onSelect={setMsgInstallationPlatform}
                            colors={colors}
                        />
                        <Text style={{ color: colors.textMuted, fontSize: 11 }}>
                            {t('admin_screen.les_installations_sans_compte_recoivent_uniqueme')}
                        </Text>
                    </View>
                )}

                <Text style={{ color: colors.textSecondary, fontSize: 12, marginTop: 10, marginBottom: 6 }}>{t('admin_screen.destination_au_clic')}</Text>
                <FilterBar
                    filters={ADMIN_MESSAGE_DESTINATIONS.map((item) => ({ id: item.id, label: item.label }))}
                    active={msgDestination}
                    onSelect={setMsgDestination}
                    colors={colors}
                />

                {msgTarget !== 'anonymous_installations' && (
                    <View style={{ marginTop: 12, gap: 8 }}>
                        {msgActionLink ? (
                            <>
                                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                                    <Text style={{ color: colors.text, fontWeight: '700' }}>{t('admin.actions.linkButton')}</Text>
                                    <TouchableOpacity accessibilityRole="button" accessibilityLabel={t('admin.actions.removeLinkButton')} onPress={() => setMsgActionLink(null)} style={{ padding: 10 }}>
                                        <Ionicons name="close-outline" size={22} color={colors.textSecondary} />
                                    </TouchableOpacity>
                                </View>
                                {(['label', 'url'] as const).map((field) => {
                                    const isUrl = field === 'url';
                                    const label = t(isUrl ? 'admin.placeholders.linkButtonUrl' : 'admin.placeholders.linkButtonLabel');
                                    return (
                                        <TextInput
                                            key={field}
                                            value={msgActionLink[field]}
                                            onChangeText={(value) => setMsgActionLink({ ...msgActionLink, [field]: value })}
                                            accessibilityLabel={label}
                                            placeholder={label}
                                            placeholderTextColor={colors.textMuted}
                                            keyboardType={isUrl ? 'url' : 'default'}
                                            autoCapitalize={isUrl ? 'none' : 'sentences'}
                                            autoCorrect={!isUrl}
                                            maxLength={isUrl ? ADMIN_MESSAGE_ACTION_URL_LIMIT : ADMIN_MESSAGE_ACTION_LABEL_LIMIT}
                                            style={{ backgroundColor: colors.inputBg, borderRadius: 8, padding: 12, color: colors.text, borderWidth: 1, borderColor: colors.glassBorder }}
                                        />
                                    );
                                })}
                            </>
                        ) : (
                            <TouchableOpacity accessibilityRole="button" onPress={() => setMsgActionLink({ label: '', url: '' })} style={{ flexDirection: 'row', gap: 8, alignItems: 'center', minHeight: 44 }}>
                                <Ionicons name="link-outline" size={20} color={colors.primary} />
                                <Text style={{ color: colors.primary, fontWeight: '700' }}>{t('admin.actions.addLinkButton')}</Text>
                            </TouchableOpacity>
                        )}
                    </View>
                )}

                <Text style={{ color: colors.textSecondary, fontSize: 12, marginTop: 10, marginBottom: 6 }}>{t('admin_screen.canaux')}</Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                    {[
                        { id: 'in_app' as AdminChannel, label: t('admin_screen.in_app') },
                        { id: 'push' as AdminChannel, label: t('admin_screen.push') },
                        { id: 'email' as AdminChannel, label: t('admin_screen.email') },
                    ].map((channel) => {
                        const active = msgChannels.includes(channel.id);
                        const disabled = channel.id === 'in_app' || msgTarget === 'anonymous_installations';
                        return (
                            <TouchableOpacity
                                key={channel.id}
                                onPress={() => toggleMsgChannel(channel.id)}
                                disabled={disabled}
                                style={{
                                    borderRadius: 999,
                                    paddingVertical: 8,
                                    paddingHorizontal: 12,
                                    borderWidth: 1,
                                    borderColor: active ? colors.primary : colors.glassBorder,
                                    backgroundColor: active ? colors.primary + '22' : colors.inputBg,
                                    opacity: disabled ? 0.8 : 1,
                                }}
                            >
                                <Text style={{ color: active ? colors.primary : colors.textSecondary, fontWeight: '700', fontSize: 12 }}>{channel.label}</Text>
                            </TouchableOpacity>
                        );
                    })}
                </View>

                <View style={{ marginTop: 8 }}>
                    <TouchableOpacity onPress={handleSendMessage} style={{ backgroundColor: '#3B82F6', borderRadius: 10, padding: 12, alignItems: 'center' }}>
                        <Text style={{ color: '#fff', fontWeight: '700' }}>{t('admin.actions.send')}</Text>
                    </TouchableOpacity>
                </View>
            </Card>
            <SectionHeader title={t('admin.comms.history')} count={messages.length} colors={colors} />
            {messages.map((m: any, i: number) => (
                <Card key={m.message_id || i} colors={colors}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                        <Text style={{ color: colors.text, fontWeight: '600' }}>{m.title}</Text>
                        <Badge label={m.type} color={m.type === 'broadcast' ? '#8B5CF6' : '#3B82F6'} />
                    </View>
                    <Text style={{ color: colors.textSecondary, fontSize: 12 }} numberOfLines={2}>{m.content}</Text>
                    <AdminMessageLinkButton link={m.action_link} />
                    <Text style={{ color: colors.textMuted, fontSize: 11, marginTop: 4 }}>
                        {t('admin_screen.cible')} {m.target} · {m.sent_by} · {new Date(m.sent_at).toLocaleDateString()}
                    </Text>
                </Card>
            ))}
            {messages.length === 0 && <EmptyState icon="megaphone-outline" message={t('admin.comms.empty')} colors={colors} />}
        </View>
    );

    const renderLeads = () => (
        <View>
            <SectionHeader title={t('admin_screen.contact_messages')} count={leadContacts.length} colors={colors} />
            {leadsLoading && <ActivityIndicator color={colors.primary} style={{ marginVertical: 20 }} />}
            {leadContacts.map((c: any, i: number) => (
                <Card key={c._id || i} colors={colors}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                        <Text style={{ color: colors.text, fontWeight: '700', fontSize: 15 }}>{c.name}</Text>
                        <Badge label={c.type || 'contact'} color="#3B82F6" />
                    </View>
                    <Text style={{ color: colors.primary, fontSize: 13, marginBottom: 4 }}>{c.email}</Text>
                    {c.company ? <Text style={{ color: colors.textSecondary, fontSize: 12, marginBottom: 4 }}>{t('admin_screen.entreprise')} {c.company}</Text> : null}
                    <Text style={{ color: colors.textSecondary, fontSize: 13, marginBottom: 4 }}>{c.message}</Text>
                    <Text style={{ color: colors.textMuted, fontSize: 11 }}>{new Date(c.created_at).toLocaleDateString()}</Text>
                </Card>
            ))}
            {!leadsLoading && leadContacts.length === 0 && <EmptyState icon="mail-outline" message={t('admin_screen.no_contact_messages_yet')} colors={colors} />}

            <SectionHeader title={t('admin_screen.newsletter_subscribers')} count={leadSubscribers.length} colors={colors} />
            {leadSubscribers.map((s: any, i: number) => (
                <Card key={s._id || i} colors={colors}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                        <Text style={{ color: colors.text, fontWeight: '600' }}>{s.email}</Text>
                        <Text style={{ color: colors.textMuted, fontSize: 11 }}>{new Date(s.created_at).toLocaleDateString()}</Text>
                    </View>
                </Card>
            ))}
            {!leadsLoading && leadSubscribers.length === 0 && <EmptyState icon="newspaper-outline" message={t('admin_screen.no_subscribers_yet')} colors={colors} />}
        </View>
    );

    const renderSecurity = () => (
        <View>
            <FilterBar
                filters={[
                    { id: 'all', label: t('admin.security.filterAll') },
                    { id: 'login_success', label: t('admin.security.filterLoginSuccess') || 'Connexions' },
                    { id: 'login_failed', label: t('admin.security.filterLoginFailed') || t('admin_screen.echecs') },
                    { id: 'password_changed', label: t('admin.security.filterPwdChanged') || 'MDP changed' }
                ]}
                active={secFilter}
                onSelect={setSecFilter as any}
                colors={colors}
            />
            {secStats && (
                <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
                    <StatCard label={t('admin.security.statsFailures')} value={secStats.failed_logins_24h || 0} icon="lock-closed" color={colors.danger} colors={colors} />
                    <StatCard label={t('admin.security.statsSuspicious')} value={secStats.successful_logins_24h || 0} icon="eye" color={colors.warning} colors={colors} />
                    <StatCard label={t('admin.security.statsAlerts')} value={secStats.blocked_users || 0} icon="notifications" color={colors.danger} colors={colors} />
                    <StatCard label={t('admin_screen.verifications')} value={verificationEvents.length} icon="mail" color="#3B82F6" colors={colors} />
                    <StatCard label={t('admin_screen.sessions_actives')} value={activeSessions.length} icon="pulse" color="#8B5CF6" colors={colors} />
                </View>
            )}
            <SectionHeader title={t('admin.segments.security')} count={secEvents.length} colors={colors} />
            {secEvents.map((e: any, i: number) => {
                const eColor = e.type === 'login_failed' ? colors.danger : e.type?.includes('success') ? colors.primary : colors.warning;
                return (
                    <Card key={e.event_id || i} colors={colors}>
                        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                                <Ionicons name={e.type === 'login_failed' ? 'close-circle' : 'shield-checkmark'} size={18} color={eColor} />
                                <Text style={{ color: colors.text, fontWeight: '700' }}>{e.type}</Text>
                            </View>
                            <Text style={{ color: colors.textMuted, fontSize: 11 }}>{new Date(e.created_at).toLocaleString()}</Text>
                        </View>
                        <Text style={{ color: colors.textSecondary, fontSize: 13 }}>{e.user_email || e.details}</Text>
                    </Card>
                );
            })}
            {secEvents.length === 0 && <EmptyState icon="shield-outline" message={t('admin.security.empty')} colors={colors} />}

            <SectionHeader title={t('admin_screen.journal_des_verifications')} count={verificationEvents.length} colors={colors} />
            <FilterBar
                filters={[
                    { id: 'all', label: t('admin_screen.tous_les_providers') },
                    { id: 'firebase', label: t('admin_screen.firebase') },
                    { id: 'resend', label: t('admin_screen.resend') },
                ]}
                active={verificationProviderFilter}
                onSelect={setVerificationProviderFilter as any}
                colors={colors}
            />
            {verificationEvents.map((event: any, index: number) => (
                <Card key={event.verification_id || `${event.created_at}-${index}`} colors={colors}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                        <Text style={{ color: colors.text, fontWeight: '700', flex: 1 }}>
                            {(event.channel || 'canal').toUpperCase()} · {(event.type || 'verification').replace(/_/g, ' ')}
                        </Text>
                        <Badge label={formatProviderLabel(event.provider)} color={event.provider === 'firebase' ? '#3B82F6' : colors.primary} />
                    </View>
                    <Text style={{ color: colors.textSecondary, fontSize: 12 }}>
                        {event.email || event.phone || event.user_id || t('admin_screen.utilisateur_non_precise')}
                    </Text>
                    <Text style={{ color: colors.textMuted, fontSize: 11, marginTop: 4 }}>{formatDateTime(event.created_at)}</Text>
                </Card>
            ))}
            {verificationEvents.length === 0 && <EmptyState icon="mail-outline" message={t('admin_screen.aucune_verification_remontee')} colors={colors} />}

            <SectionHeader title={t('admin_screen.sessions_actives')} count={activeSessions.length} colors={colors} />
            {activeSessions.map((session: any, index: number) => (
                <Card key={session.session_id || `${session.user_id}-${index}`} colors={colors}>
                    <Text style={{ color: colors.text, fontWeight: '700' }}>{session.user_name || 'Inconnu'}</Text>
                    <Text style={{ color: colors.textSecondary, fontSize: 12, marginTop: 2 }}>{session.user_email || session.user_id || '—'}</Text>
                    <Text style={{ color: colors.textMuted, fontSize: 11, marginTop: 6 }}>
                        {t('admin_screen.creee')} {formatDateTime(session.created_at)}
                    </Text>
                    <Text style={{ color: colors.textMuted, fontSize: 11, marginTop: 2 }}>
                        {t('admin_screen.expire')} {formatDateTime(session.expires_at)}
                    </Text>
                </Card>
            ))}
            {activeSessions.length === 0 && <EmptyState icon="pulse-outline" message={t('admin_screen.aucune_session_active_remontee')} colors={colors} />}
        </View>
    );

    const renderLogs = () => (
        <View>
            <FilterBar
                filters={[
                    { id: 'all', label: t('admin.logs.filterAll') },
                    { id: 'auth', label: t('admin.logs.filterAuth') },
                    { id: 'stock', label: t('admin.logs.filterStock') },
                    { id: 'crm', label: t('admin.logs.filterCRM') },
                    { id: 'system', label: t('admin.logs.filterSystem') }
                ]}
                active={logModule}
                onSelect={setLogModule as any}
                colors={colors}
            />
            <SectionHeader title={t('admin.segments.logs')} count={logs.length} colors={colors} />
            {logs.map((l: any, i: number) => (
                <Card key={l.log_id || l.id || i} colors={colors}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                        <Badge label={l.module} color={moduleColors[l.module] || '#6B7280'} />
                        <Text style={{ color: colors.textMuted, fontSize: 11 }}>{new Date(l.created_at || l.timestamp).toLocaleString()}</Text>
                    </View>
                    <Text style={{ color: colors.text, fontSize: 13, marginTop: 4 }}>{l.description || l.action}</Text>
                    <Text style={{ color: colors.textMuted, fontSize: 11, marginTop: 2 }}>{l.user_name || l.admin_name}</Text>
                </Card>
            ))}
            {logs.length === 0 && <EmptyState icon="list-outline" message={t('admin.logs.empty')} colors={colors} />}
        </View>
    );

    const renderSettings = () => (
        <View>
            <SectionHeader title={t('admin.settings.system_info')} colors={colors} />
            <Card colors={colors}>
                <View style={{ gap: 16 }}>
                    {[
                        { label: t('admin.health.version_label') || 'Version', value: health?.version || '1.0.0', icon: 'information-circle' },
                        { label: t('admin.health.status_label') || 'Statut', value: health?.status || 'Active', icon: 'server' },
                        { label: t('admin.health.db_label') || t('admin_screen.base_de_donnees'), value: health?.database || 'Connected', icon: 'hardware-chip' },
                    ].map((item, i) => (
                        <View key={i} style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 8, borderBottomWidth: i < 2 ? 1 : 0, borderColor: colors.divider }}>
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                                <Ionicons name={item.icon as any} size={20} color={colors.primary} />
                                <Text style={{ color: colors.text, fontWeight: '500' }}>{item.label}</Text>
                            </View>
                            <Text style={{ color: colors.textSecondary }}>{item.value}</Text>
                        </View>
                    ))}
                </View>
            </Card>
            <SectionHeader title={t('admin.settings.actions')} colors={colors} />
            <View style={{ gap: 8 }}>
                <TouchableOpacity onPress={() => setShowPwdModal(true)} style={{ backgroundColor: '#F59E0B22', borderRadius: 12, padding: 14, flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderColor: '#F59E0B44' }}>
                    <Ionicons name="key" size={20} color={colors.warning} />
                    <Text style={{ color: colors.warning, fontWeight: '700', fontSize: 15 }}>{t('admin.settings.change_password')}</Text>
                </TouchableOpacity>

                <TouchableOpacity onPress={() => router.push('/(admin)/data-explorer')} style={{ backgroundColor: '#8B5CF622', borderRadius: 12, padding: 14, flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderColor: '#8B5CF644' }}>
                    <Ionicons name="server" size={20} color="#8B5CF6" />
                    <Text style={{ color: '#8B5CF6', fontWeight: '700', fontSize: 15 }}>{t('admin.settings.data_explorer')}</Text>
                </TouchableOpacity>

                <TouchableOpacity onPress={() => { logout(); router.replace('/(auth)/login' as any); }} style={{ backgroundColor: '#EF444422', borderRadius: 12, padding: 14, flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderColor: '#EF444444' }}>
                    <Ionicons name="log-out" size={20} color={colors.danger} />
                    <Text style={{ color: colors.danger, fontWeight: '700', fontSize: 15 }}>{t('admin.settings.logout')}</Text>
                </TouchableOpacity>
            </View>
        </View>
    );

    const handleSaveCGU = async () => {
        try {
            setCguUpdating(true);
            await admin.updateCGU(cguContent);
            Alert.alert(t('admin.actions.success'), t('admin.cgu.save_success'));
        } catch (err) {
            Alert.alert(t('admin.actions.error'), t('admin.cgu.save_error'));
        } finally {
            setCguUpdating(false);
        }
    };

    const renderCGU = () => (
        <View style={{ gap: 16 }}>
            <SectionHeader title={t('admin.segments.cgu')} colors={colors} />
            <Text style={{ color: colors.textMuted, fontSize: 13, marginBottom: 8 }}>
                {t('admin.cgu.editor_desc')}
            </Text>
            <Card colors={colors}>
                <TextInput
                    multiline
                    value={cguContent}
                    onChangeText={setCguContent}
                    style={{
                        color: colors.text,
                        fontSize: 14,
                        minHeight: 400,
                        textAlignVertical: 'top',
                        fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace'
                    }}
                    placeholder={t('admin.placeholders.markdown')}
                    placeholderTextColor={colors.textMuted}
                />
            </Card>
            <TouchableOpacity
                onPress={handleSaveCGU}
                disabled={cguUpdating}
                style={{
                    backgroundColor: colors.primary,
                    padding: 16,
                    borderRadius: 12,
                    alignItems: 'center',
                    opacity: cguUpdating ? 0.6 : 1
                }}
            >
                {cguUpdating ? (
                    <ActivityIndicator color="#fff" />
                ) : (
                    <Text style={{ color: '#fff', fontWeight: 'bold', fontSize: 16 }}>{t('admin.actions.save_cgu')}</Text>
                )}
            </TouchableOpacity>

            <TouchableOpacity
                onPress={() => router.push('/terms')}
                style={{
                    backgroundColor: colors.bgLight,
                    padding: 16,
                    borderRadius: 12,
                    alignItems: 'center',
                    borderWidth: 1,
                    borderColor: colors.divider
                }}
            >
                <Text style={{ color: colors.text, fontWeight: '600' }}>{t('admin.actions.preview')}</Text>
            </TouchableOpacity>
        </View>
    );

    const handleSavePrivacy = async () => {
        try {
            setPrivacyUpdating(true);
            await admin.updatePrivacy(privacyContent);
            Alert.alert(t('admin.actions.success'), t('admin.privacy.save_success'));
        } catch (err) {
            Alert.alert(t('admin.actions.error'), t('admin.privacy.save_error'));
        } finally {
            setPrivacyUpdating(false);
        }
    };

    const renderPrivacy = () => (
        <View style={{ gap: 16 }}>
            <SectionHeader title={t('admin.segments.privacy')} colors={colors} />
            <Text style={{ color: colors.textMuted, fontSize: 13, marginBottom: 8 }}>
                {t('admin.privacy.editor_desc')}
            </Text>
            <Card colors={colors}>
                <TextInput
                    multiline
                    value={privacyContent}
                    onChangeText={setPrivacyContent}
                    style={{
                        color: colors.text,
                        fontSize: 14,
                        minHeight: 400,
                        textAlignVertical: 'top',
                        fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace'
                    }}
                    placeholder={t('admin.placeholders.markdown')}
                    placeholderTextColor={colors.textMuted}
                />
            </Card>
            <TouchableOpacity
                onPress={handleSavePrivacy}
                disabled={privacyUpdating}
                style={{
                    backgroundColor: colors.primary,
                    padding: 16,
                    borderRadius: 12,
                    alignItems: 'center',
                    opacity: privacyUpdating ? 0.6 : 1
                }}
            >
                {privacyUpdating ? (
                    <ActivityIndicator color="#fff" />
                ) : (
                    <Text style={{ color: '#fff', fontWeight: 'bold', fontSize: 16 }}>{t('admin.actions.save_privacy')}</Text>
                )}
            </TouchableOpacity>

            <TouchableOpacity
                onPress={() => router.push('/privacy')}
                style={{
                    backgroundColor: colors.bgLight,
                    padding: 16,
                    borderRadius: 12,
                    alignItems: 'center',
                    borderWidth: 1,
                    borderColor: colors.divider
                }}
            >
                <Text style={{ color: colors.text, fontWeight: '600' }}>{t('admin.actions.preview')}</Text>
            </TouchableOpacity>
        </View>
    );

    const segMap: Record<Segment, () => React.ReactNode> = {
        global: renderGlobal, users: renderUsers, stores: renderStores, subscriptions: renderSubscriptions, demos: renderDemos, stock: renderStock,
        finance: renderFinance, crm: renderCRM, support: renderSupport, disputes: renderDisputes,
        comms: renderComms, leads: renderLeads, security: renderSecurity, logs: renderLogs, settings: renderSettings,
        cgu: renderCGU, privacy: renderPrivacy,
    };

    return (
        <View style={{ flex: 1, backgroundColor: colors.bgDark }}>
            <LinearGradient colors={(isDark ? ['#1E1B4B', '#312E81', '#1E1B4B'] : [colors.bgLight, colors.bgMid, colors.bgDark]) as [string, string, string]} style={st.header}>
                <Animated.View style={{ opacity: fadeAnim, transform: [{ translateY: slideAnim }] }}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                        <View>
                            <Text style={[st.headerTitle, { color: colors.text }]}>{t('admin.dashboard_title') || 'Stockman Console'}</Text>
                            <Text style={[st.headerSub, { color: isDark ? 'rgba(255,255,255,0.6)' : colors.textMuted }]}>{user?.email}</Text>
                        </View>
                        <View style={{ flexDirection: 'row', gap: 8 }}>
                            <TouchableOpacity onPress={onRefresh} style={[st.headerBtn, { backgroundColor: isDark ? 'rgba(255,255,255,0.12)' : 'rgba(15,23,42,0.08)' }]}>
                                <Ionicons name="refresh" size={18} color={colors.text} />
                            </TouchableOpacity>
                            <TouchableOpacity onPress={() => { logout(); router.replace('/(auth)/login' as any); }} style={[st.headerBtn, { backgroundColor: isDark ? 'rgba(255,255,255,0.12)' : 'rgba(15,23,42,0.08)' }]}>
                                <Ionicons name="log-out" size={18} color={colors.danger} />
                            </TouchableOpacity>
                        </View>
                    </View>
                    {stats && (
                        <View style={[st.quickStats, { backgroundColor: isDark ? 'rgba(255,255,255,0.06)' : 'rgba(255,255,255,0.82)' }]}>
                            {[
                                { l: t('admin.segments.users'), v: formatNumber(stats.users), c: '#3B82F6' },
                                { l: t('admin.segments.stores'), v: formatNumber(stats.stores), c: '#8B5CF6' },
                                { l: t('admin.segments.stock'), v: formatNumber(stats.products), c: colors.primary },
                                { l: t('admin.segments.sales') || 'Sales', v: formatNumber(stats.sales), c: colors.warning },
                            ].map((s, i) => (
                                <View key={i} style={st.quickItem}>
                                    <Text style={[st.quickVal, { color: s.c }]}>{s.v}</Text>
                                    <Text style={[st.quickLabel, { color: isDark ? 'rgba(255,255,255,0.5)' : colors.textMuted }]}>{s.l}</Text>
                                </View>
                            ))}
                        </View>
                    )}
                </Animated.View>
            </LinearGradient>

            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={[st.segScroll, { borderBottomColor: colors.divider }]} contentContainerStyle={st.segContainer}>
                {SEGMENTS.map(s => (
                    <TouchableOpacity key={s.id} onPress={() => { setSeg(s.id); setSearch(''); }} style={[st.segBtn, seg === s.id && { borderBottomColor: colors.primary, borderBottomWidth: 2 }]}>
                        <Ionicons name={s.icon as any} size={16} color={seg === s.id ? colors.primary : colors.textMuted} />
                        <Text style={[st.segLabel, { color: seg === s.id ? colors.primary : colors.textMuted }]}>{s.label}</Text>
                    </TouchableOpacity>
                ))}
            </ScrollView>

            <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 16, paddingBottom: 40 }}
                refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />}>
                {loading ? <ActivityIndicator size="large" color={colors.primary} style={{ marginTop: 40 }} /> : segMap[seg]?.()}
            </ScrollView>

            <ChangePasswordModal visible={showPwdModal} onClose={() => setShowPwdModal(false)} />
        </View>
    );
}

const st = StyleSheet.create({
    header: { paddingTop: 50, paddingBottom: 16, paddingHorizontal: 20 },
    headerTitle: { fontSize: 24, fontWeight: '800' },
    headerSub: { fontSize: 12, marginTop: 2 },
    headerBtn: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
    quickStats: { flexDirection: 'row', justifyContent: 'space-around', marginTop: 16, borderRadius: 12, padding: 10 },
    quickItem: { alignItems: 'center' },
    quickVal: { fontSize: 18, fontWeight: '800' },
    quickLabel: { fontSize: 10, marginTop: 2 },
    segScroll: { borderBottomWidth: 1, maxHeight: 50 },
    segContainer: { paddingHorizontal: 8, gap: 2 },
    segBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, paddingVertical: 12 },
    segLabel: { fontSize: 12, fontWeight: '600' },
    globalKpiGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    globalKpiItem: { minWidth: 0 },
    globalKpiItemHalf: { width: '48.6%' },
    globalKpiItemFull: { width: '100%' },
    globalKpiCard: { width: '100%', minWidth: 0 },
    revenueSummaryCard: { alignItems: 'flex-start', marginBottom: 8 },
    revenueSummaryValue: { fontSize: 24, fontWeight: '800' },
    revenueSummaryLabel: { fontSize: 12, marginTop: 4 },
    actionGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 },
    detailGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 },
    infoLine: { width: '48%', minWidth: 130, borderRadius: 10, padding: 10, backgroundColor: 'rgba(148,163,184,0.10)' },
    infoLabel: { fontSize: 10, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.4 },
    infoValue: { fontSize: 12, fontWeight: '700', marginTop: 3 },
    metricRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 },
    metricPill: { minWidth: 92, flexGrow: 1, borderRadius: 12, padding: 10, borderWidth: 1 },
    metricPillValue: { fontSize: 14, fontWeight: '800' },
    metricPillLabel: { fontSize: 10, fontWeight: '700', marginTop: 2, textTransform: 'uppercase', letterSpacing: 0.3 },
});
