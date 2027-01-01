'use client';

import Button from '../components/ui/Button';
import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { useTranslation } from "react-i18next";
import { Package, LogIn, LayoutDashboard, LineChart, ShoppingCart, ShieldCheck, AlertCircle as AlertIcon, Menu, Monitor, Users, Truck, Store, Settings2, BarChart3, Bell, ClipboardList, ScanBarcode, ArrowLeftRight, Star, CheckCircle2, XCircle, Zap, LogOut, Sparkles, HelpCircle, Chrome, GraduationCap } from "lucide-react";
import { useSearchParams } from "next/navigation";
import dynamic from "next/dynamic";
import Sidebar from "../components/Sidebar";
import Dashboard from "../components/Dashboard";
import ExecutiveDashboard from "../components/ExecutiveDashboard";
import TrialBanner from "../components/TrialBanner";
import EcommerceSetupInvitation, { canOfferEcommerceSetupOnWeb } from "../components/EcommerceSetupInvitation";
import WebsiteImportBanner from "../components/WebsiteImportBanner";
import { trWeb, getWebLocale } from '../lib/webText';

// Lazy-loaded tabs: only fetched when the user opens that section.
// Keeps the initial JS bundle small — first paint no longer ships
// POS, Accounting, Inventory, CRM, Recharts, AdminDashboard, etc.
const lazyTab = <T extends React.ComponentType<any>>(loader: () => Promise<{ default: T }>) =>
    dynamic(loader, { ssr: false });

const Inventory = lazyTab(() => import("../components/Inventory"));
const Locations = lazyTab(() => import("../components/Locations"));
const POS = lazyTab(() => import("../components/POS"));
const Accounting = lazyTab(() => import("../components/Accounting"));
const CRM = lazyTab(() => import("../components/CRM"));
const Orders = lazyTab(() => import("../components/Orders"));
const Suppliers = lazyTab(() => import("../components/Suppliers"));
const Activity = lazyTab(() => import("../components/Activity"));
const Alerts = lazyTab(() => import("../components/Alerts"));
const Settings = lazyTab(() => import("../components/Settings"));
const Staff = lazyTab(() => import("../components/Staff"));
const AdminDashboard = lazyTab(() => import("../components/AdminDashboard"));
const Subscription = lazyTab(() => import("../components/Subscription"));
const SupplierPortal = lazyTab(() => import("../components/SupplierPortal"));
const StockHistory = lazyTab(() => import("../components/StockHistory"));
const AbcAnalysis = lazyTab(() => import("../components/AbcAnalysis"));
const InventoryCounting = lazyTab(() => import("../components/InventoryCounting"));
const ExpiryAlerts = lazyTab(() => import("../components/ExpiryAlerts"));
const MultiStoreDashboard = lazyTab(() => import("../components/MultiStoreDashboard"));
const ProductionView = lazyTab(() => import("../components/ProductionView"));
const TableManagement = lazyTab(() => import("../components/TableManagement"));
const Reservations = lazyTab(() => import("../components/Reservations"));
const KitchenDisplay = lazyTab(() => import("../components/KitchenDisplay"));
const ReportsLibrary = lazyTab(() => import("../components/ReportsLibrary"));
const Planner = lazyTab(() => import("../components/Planner"));
const ChatModal = lazyTab(() => import("../components/ChatModal"));
const AiChatPanel = lazyTab(() => import("../components/AiChatPanel"));
const SupportPanel = lazyTab(() => import("../components/SupportPanel"));
const NotificationCenter = lazyTab(() => import("../components/NotificationCenter"));
const VerifyEmailPanel = lazyTab(() => import("../components/VerifyEmailPanel"));
const CompleteSocialProfilePanel = lazyTab(() => import("../components/CompleteSocialProfilePanel"));
const EnterpriseSignupModal = lazyTab(() => import("../components/EnterpriseSignupModal"));
const GlobalFiltersBar = lazyTab(() => import("../components/analytics/GlobalFiltersBar"));

import { syncService } from '../services/syncService';
import { auth, userFeatures, chat as chatApi, admin as adminApi, demo as demoApi, subscription, ApiError, UserFeatures, removeToken, setWebAccessMode, clearWebAccessMode, type AuthResponse, type DemoSessionInfo } from "../services/api";
import { completeRedirectSignIn, signInWithProvider } from "../services/firebaseAuth";
import { getAccessContext, hasPlatformModule } from "../utils/access";
import { AnalyticsFiltersProvider } from "../contexts/AnalyticsFiltersContext";
import { BUSINESS_TYPE_GROUP_IDS, MOBILE_APP_URL, PLAN_COMPARISON_ROWS } from "../data/marketing";
import { DEMO_COUNTRIES } from "../data/demoCurrencies";

const TAB_GUIDE_KEYS: Record<string, string> = {
  dashboard: 'executive_dashboard_tour',
  pos: 'pos_tour',
  inventory: 'inventory_tour',
  locations: 'locations_tour',
  alerts: 'alerts_tour',
  activity: 'activity_tour',
  stock_history: 'stock_history_tour',
  inventory_counting: 'counting_tour',
  expiry_alerts: 'expiry_tour',
  stats: 'abc_tour',
  accounting: 'accounting_tour',
  crm: 'crm_tour',
  orders: 'orders_tour',
  reports: 'reports_tour',
  staff: 'staff_tour',
  suppliers: 'suppliers_tour',
  multi_stores: 'multi_stores_tour',
  settings: 'settings_tour',
  subscription: 'subscription_tour',
};

// Onglets réellement rendus ci-dessous : tout autre hash/session retombe sur le tableau de bord,
// jamais sur une page blanche.
const RENDERABLE_TABS = new Set([
  'dashboard', 'multi_stores', 'pos', 'inventory', 'locations', 'orders', 'ecommerce',
  'accounting', 'reports', 'crm', 'staff', 'suppliers', 'activity', 'alerts',
  'stock_history', 'stats', 'inventory_counting', 'expiry_alerts', 'subscription',
  'production', 'tables', 'reservations', 'kitchen', 'admin', 'supplier_portal',
  'planner', 'settings',
]);
const sanitizeTab = (tab: string | null | undefined) => (tab && RENDERABLE_TABS.has(tab) ? tab : 'dashboard');

export default function Home() {
  const { t, ready, i18n } = useTranslation();
  const [isLogged, setIsLogged] = useState(false);
  const [inventoryRefreshKey, setInventoryRefreshKey] = useState(0);
  const [activeTab, setActiveTabRaw] = useState(() => {
    if (typeof window !== 'undefined') {
      // Lien d'e-mail d'activation : mémoriser l'import demandé pour qu'il
      // survive à l'écran de connexion, puis ouvrir l'inventaire.
      if (new URLSearchParams(window.location.search).get('action') === 'import_text') {
        window.sessionStorage.setItem('stockman_pending_import_text', '1');
        return 'inventory';
      }
      // Retour Stripe (inscription ou tableau de bord) : rouvrir Réglages,
      // où Boutique en ligne → Paiement resynchronise le statut.
      if (new URLSearchParams(window.location.search).has('stripe_connect')) {
        return 'settings';
      }
      // Retour Orange Money commerçant : rouvrir l'écran d'origine (abonnement ou caisse).
      const omFlow = new URLSearchParams(window.location.search).get('om_flow');
      if (omFlow === 'subscription' || omFlow === 'pos') return omFlow;
      const hash = window.location.hash.replace('#', '');
      if (hash.startsWith('web-login=')) return 'dashboard';
      if (hash) return sanitizeTab(hash);
      return sanitizeTab(window.sessionStorage.getItem('stockman_active_tab'));
    }
    return 'dashboard';
  });

  const setActiveTab = useCallback((rawTab: string) => {
    const tab = sanitizeTab(rawTab);
    setActiveTabRaw((prev) => {
      if (typeof window !== 'undefined' && tab !== prev) {
        window.sessionStorage.setItem('stockman_active_tab', tab);
        window.history.pushState({ tab }, '', `#${tab}`);
      }
      return tab;
    });
  }, []);

  const openEcommerceSettings = useCallback(() => {
    window.sessionStorage.setItem('settings:target-section', 'ecommerce');
    setActiveTab('settings');
    window.setTimeout(() => window.dispatchEvent(new Event('settings:open-ecommerce')), 0);
  }, [setActiveTab]);

  // Handle browser back/forward buttons
  useEffect(() => {
    const onPopState = (e: PopStateEvent) => {
      const hash = window.location.hash.replace('#', '');
      if (hash && !hash.startsWith('web-login=')) {
        const tab = sanitizeTab(hash);
        setActiveTabRaw(tab);
        window.sessionStorage.setItem('stockman_active_tab', tab);
      }
    };
    window.addEventListener('popstate', onPopState);
    // Seed current state so the first back doesn't leave the SPA
    if (typeof window !== 'undefined' && !window.history.state?.tab) {
      const currentTab = sanitizeTab(window.location.hash.replace('#', ''));
      if (!currentTab.startsWith('web-login=')) {
        const pendingImport = window.sessionStorage.getItem('stockman_pending_import_text') === '1';
        window.history.replaceState(
          { tab: pendingImport ? 'inventory' : currentTab },
          '',
          // Garder la requête (retour Stripe, paiement d'abonnement...) :
          // les écrans concernés la lisent puis la nettoient eux-mêmes.
          pendingImport ? '?action=import_text#inventory' : `${window.location.search}#${currentTab}`,
        );
      }
    }
    return () => window.removeEventListener('popstate', onPopState);
  }, []);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [user, setUser] = useState<any>(null);
  const [features, setFeatures] = useState<UserFeatures | null>(null);
  const [modules, setModules] = useState<Record<string, boolean>>({});
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [resetMode, setResetMode] = useState(false);
  const [resetToken, setResetToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [resetNotice, setResetNotice] = useState<string | null>(null);
  const [resetLoading, setResetLoading] = useState(false);
  useEffect(() => {
    const token = new URLSearchParams(window.location.search).get('reset_password') || '';
    if (token) { setResetToken(token); setResetMode(true); }
  }, []);
  const [checkoutLoadingPlan, setCheckoutLoadingPlan] = useState<string | null>(null);
  const [socialLoading, setSocialLoading] = useState<null | 'google'>(null);
  const [initialLoading, setInitialLoading] = useState(true);
  const [demoBootLoading, setDemoBootLoading] = useState(false);
  const searchParams = useSearchParams();
  const parsedDemoIntent = useRef(false);
  const pendingPaymentPlanRef = useRef<string | null>(null);

  const [showSignup, setShowSignup] = useState(false);
  const [pendingDomainIntent, setPendingDomainIntent] = useState<{ kind: 'buy' | 'connect'; domain: string } | null>(null);
  const [pendingPosTableId, setPendingPosTableId] = useState<string | null>(null);
  const [academyAvailable, setAcademyAvailable] = useState(false);

  useEffect(() => {
    let active = true;
    import('../services/api')
      .then((m) => m.academy.status())
      .then((res) => {
        if (active) setAcademyAvailable(Boolean(res?.available));
      })
      .catch(() => {
        if (active) setAcademyAvailable(false);
      });
    return () => {
      active = false;
    };
  }, [user?.user_id, user?.plan]);
  const [showDemoCurrencyPicker, setShowDemoCurrencyPicker] = useState(false);
  const [pendingDemoType, setPendingDemoType] = useState<string | null>(null);
  const [demoCountrySearch, setDemoCountrySearch] = useState('');
  const [demoSessionInfo, setDemoSessionInfo] = useState<DemoSessionInfo | null>(null);
  const [showDemoLeadPrompt, setShowDemoLeadPrompt] = useState(false);
  const [demoLeadEmail, setDemoLeadEmail] = useState('');
  const [demoLeadError, setDemoLeadError] = useState<string | null>(null);
  const [demoLeadSaving, setDemoLeadSaving] = useState(false);
  const effectivePlan = user?.effective_plan || user?.plan;
  const subscriptionPlan = user?.subscription_plan || user?.plan || effectivePlan;
  const subscriptionAccessPhase = user?.subscription_access_phase || 'active';
  const requestedPaymentPlan = searchParams.get('pay');
  const validRequestedPaymentPlan = requestedPaymentPlan && ['starter', 'pro', 'enterprise'].includes(requestedPaymentPlan) ? requestedPaymentPlan : null;
  const requiresPaymentAttention = Boolean(user?.requires_payment_attention);
  const access = getAccessContext(user);
  const isOrgAdmin = access.isOrgAdmin;
  const isBillingAdmin = access.isBillingAdmin;
  const hasOperationalAccess = access.hasOperationalAccess;
  const isBillingOnly = access.isBillingOnly;
  const isWebConsultationOnly =
    isLogged &&
    user?.role !== 'admin' &&
    user?.role !== 'superadmin' &&
    user?.role !== 'supplier' &&
    effectivePlan !== 'enterprise';
  const isRestaurantBusiness = features?.is_restaurant ?? ['restaurant', 'fast_food', 'traiteur'].includes(features?.sector || '');
  const pageScrollRef = useRef<HTMLDivElement>(null);
  const [enterpriseOfferRequest, setEnterpriseOfferRequest] = useState(0);
  const clearEnterpriseOfferRequest = useCallback(() => setEnterpriseOfferRequest(0), []);
  useEffect(() => {
    if (activeTab !== 'subscription') clearEnterpriseOfferRequest();
  }, [activeTab, clearEnterpriseOfferRequest]);
  const openEnterpriseOffer = () => {
    setActiveTab('subscription');
    setEnterpriseOfferRequest((current) => current + 1);
  };
  useEffect(() => {
    pageScrollRef.current?.scrollTo({ top: 0, left: 0 });
  }, [activeTab]);
  const analyticsEnabled = useMemo(
    () => activeTab === 'dashboard' ? !isRestaurantBusiness : ['multi_stores', 'stock_history', 'stats', 'reports'].includes(activeTab),
    [activeTab, isRestaurantBusiness],
  );
  const needsProfileCompletion = isLogged && user?.needs_profile_completion === true;
  const needsEmailVerification = isLogged && user?.required_verification === 'email' && user?.is_email_verified !== true;
  const isSubscriptionRecoveryMode =
    isLogged &&
    user?.role !== 'admin' &&
    user?.role !== 'superadmin' &&
    user?.role !== 'supplier' &&
    ['restricted', 'read_only'].includes(subscriptionAccessPhase);

  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [isChatOpen, setIsChatOpen] = useState(false);
  const [isMessagesOpen, setIsMessagesOpen] = useState(false);
  const [isSupportOpen, setIsSupportOpen] = useState(false);
  const [isNotificationsOpen, setIsNotificationsOpen] = useState(false);
  const [unreadMessages, setUnreadMessages] = useState(0);
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [unreadAdminAlerts, setUnreadAdminAlerts] = useState(0);
  const activeGuideKey = useMemo(
    () => (activeTab === 'dashboard' && isRestaurantBusiness ? 'dashboard_tour' : TAB_GUIDE_KEYS[activeTab]),
    [activeTab, isRestaurantBusiness],
  );
  const formatDemoExpiration = (value?: string | null) => {
    if (!value) return t('demo_lead.not_available');
    return new Intl.DateTimeFormat(i18n.resolvedLanguage || i18n.language || undefined, {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date(value));
  };

  const hydrateAuthenticatedUser = useCallback((userData: any) => {
    syncService.setScope(userData?.user_id ? {
      user_id: userData.user_id,
      owner_id: userData.parent_user_id || userData.user_id,
      store_id: userData.active_store_id || null,
    } : null);
    setUser(userData);
    setIsLogged(true);
    // Retour après connexion depuis l'écran de consentement IA : les paramètres
    // OAuth sont conservés dans l'adresse, jamais dans un jeton côté navigateur.
    if (!userData?.is_demo && typeof window !== 'undefined') {
      const oauthReturn = sessionStorage.getItem('stockman_oauth_return');
      if (oauthReturn?.startsWith('/oauth/authorize?')) {
        sessionStorage.removeItem('stockman_oauth_return');
        window.location.assign(oauthReturn);
        return;
      }
    }
    const normalizedPlan = userData?.effective_plan || userData?.plan;
    const consultationOnly =
      userData?.role !== 'admin' &&
      userData?.role !== 'superadmin' &&
      userData?.role !== 'supplier' &&
      normalizedPlan !== 'enterprise';
    setWebAccessMode(consultationOnly ? 'read_only' : 'full');
    if (userData?.currency) {
      localStorage.setItem('user_currency', userData.currency);
    }
    if (userData?.language) {
      import('../services/i18n').then(({ applyWebLanguage }) => {
        void applyWebLanguage(userData.language);
      }).catch(() => { });
    }
    import('../services/api').then(({ settings: settingsApi }) => {
      settingsApi.get().then((s: any) => {
        if (s?.currency) localStorage.setItem('user_currency', s.currency);
        if (s?.language) {
          import('../services/i18n').then(({ applyWebLanguage }) => {
            void applyWebLanguage(s.language);
          }).catch(() => { });
        }
        if (s?.modules) setModules(s.modules);
      }).catch(() => { });
    });
    userFeatures.get().then(setFeatures).catch(() => { });
    if (typeof window !== 'undefined' && !userData?.is_demo) {
      try {
        if (sessionStorage.getItem('stockman_pending_domain') || sessionStorage.getItem('stockman_connect_domain') || sessionStorage.getItem('stockman_domain_connect_return')) {
          window.setTimeout(() => openEcommerceSettings(), 150);
        }
      } catch {
        // Ignore storage errors
      }
    }
  }, [openEcommerceSettings]);

  useEffect(() => {
    const handleAssistanceSession = (event: Event) => {
      const session = (event as CustomEvent<AuthResponse>).detail;
      if (!session?.user) return;
      hydrateAuthenticatedUser(session.user);
      setActiveTab('dashboard');
      setIsSidebarOpen(false);
      setIsChatOpen(false);
      setIsMessagesOpen(false);
      setIsSupportOpen(false);
      setIsNotificationsOpen(false);
      setUnreadMessages(0);
      setUnreadNotifications(0);
    };

    window.addEventListener('stockman:assistance-session', handleAssistanceSession);
    return () => window.removeEventListener('stockman:assistance-session', handleAssistanceSession);
  }, [hydrateAuthenticatedUser, setActiveTab]);

  // Module Fournisseurs coupé par l'admin Stockman : un lien ou une notification ne rouvre pas ses écrans.
  useEffect(() => {
    if (user && activeTab === 'suppliers' && !hasPlatformModule(user, 'suppliers')) setActiveTab('dashboard');
  }, [activeTab, setActiveTab, user]);

  const loadUser = useCallback(async () => {
    try {
      const userData = await auth.me();
      hydrateAuthenticatedUser(userData);
    } catch (err) {
      removeToken();
      clearWebAccessMode();
      setIsLogged(false);
      setUser(null);
    }
  }, [hydrateAuthenticatedUser]);

  const clearQueryParam = useCallback((key: string) => {
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    if (!url.searchParams.has(key)) return;
    url.searchParams.delete(key);
    window.history.replaceState({}, '', url.toString());
  }, []);

  const startPendingStripeCheckout = useCallback(async (plan: string) => {
    if (!['starter', 'pro', 'enterprise'].includes(plan)) return;
    setCheckoutLoadingPlan(plan);
    setError(null);
    try {
      const session = await subscription.stripeCheckout(plan);
      window.location.href = session.checkout_url;
    } catch (err) {
      setError(err instanceof ApiError ? err.message : trWeb('web_text.impossible_d_ouvrir_le_paiement_stripe_20ee8c', 'Impossible d\'ouvrir le paiement Stripe. Vérifiez votre compte de facturation.'));
      setCheckoutLoadingPlan(null);
    }
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    const demoKeys = ['demo_access_token', 'demo_refresh_token', 'demo_type', 'demo_expires_at', 'demo_session_id'];
    const hasAny = demoKeys.some((k) => url.searchParams.has(k));
    if (hasAny) {
      demoKeys.forEach((k) => url.searchParams.delete(k));
      window.history.replaceState({}, '', url.toString());
    }
  }, []);

  const launchDemo = useCallback((demoType: string, countryCode: string) => {
    setShowDemoCurrencyPicker(false);
    setPendingDemoType(null);
    let cancelled = false;
    setDemoBootLoading(true);
    setError(null);
    removeToken();
    clearWebAccessMode();
    setIsLogged(false);
    setUser(null);
    setFeatures(null);
    setModules({});

    const timeout = window.setTimeout(() => {
      if (!cancelled) {
        cancelled = true;
        clearQueryParam('demo');
        setDemoBootLoading(false);
        setError(trWeb('web_text.la_preparation_de_la_demo_a_a09ef2', 'La préparation de la démo a pris trop de temps. Veuillez actualiser la page.'));
      }
    }, 15000);

    auth.logout()
      .catch(() => undefined)
      .then(() => demoApi.createSession(demoType, countryCode))
      .then((payload) => {
        if (cancelled) return;
        hydrateAuthenticatedUser(payload.user);
        setDemoSessionInfo(payload.demo_session);
        setDemoLeadEmail(payload.demo_session.contact_email || '');
        setShowDemoLeadPrompt(!payload.demo_session.contact_email);
        clearQueryParam('demo');
      })
      .catch((err) => {
        if (cancelled) return;
        clearQueryParam('demo');
        setError(err instanceof ApiError ? err.message : trWeb('web_text.impossible_de_lancer_la_demo_enterprise_39a0e9', 'Impossible de lancer la démo Enterprise.'));
      })
      .finally(() => {
        if (cancelled) return;
        window.clearTimeout(timeout);
        setDemoBootLoading(false);
      });

    return () => {
      cancelled = true;
      window.clearTimeout(timeout);
    };
  }, [clearQueryParam, hydrateAuthenticatedUser]);

  useEffect(() => {
    const demoIntent = searchParams.get('demo');
    if (!demoIntent || parsedDemoIntent.current) return;

    if (demoIntent !== 'enterprise') {
      clearQueryParam('demo');
      parsedDemoIntent.current = true;
      return;
    }

    if (initialLoading || demoBootLoading) return;

    parsedDemoIntent.current = true;
    clearQueryParam('demo');
    setPendingDemoType('enterprise');
    setShowDemoCurrencyPicker(true);
  }, [clearQueryParam, demoBootLoading, initialLoading, searchParams]);

  useEffect(() => {
    const pendingDomainParam = searchParams.get('domain');
    if (pendingDomainParam && typeof window !== 'undefined') {
      const cleaned = pendingDomainParam.trim();
      try {
        sessionStorage.setItem('stockman_pending_domain', cleaned);
      } catch {
        // Ignore storage errors
      }
      if (cleaned) setPendingDomainIntent({ kind: 'buy', domain: cleaned });
      clearQueryParam('domain');
    }
    // Retour Domain Connect : rouvrir l'écran Domaine, qui relance la vérification.
    if (searchParams.get('domain_connect') === 'return' && typeof window !== 'undefined') {
      try { sessionStorage.setItem('stockman_domain_connect_return', '1'); } catch { /* ignore */ }
      clearQueryParam('domain_connect');
    }
    const connectDomainParam = searchParams.get('connect_domain');
    if (connectDomainParam && typeof window !== 'undefined') {
      const cleaned = connectDomainParam.trim();
      try {
        sessionStorage.setItem('stockman_connect_domain', cleaned);
      } catch {
        // Ignore storage errors
      }
      if (cleaned) setPendingDomainIntent({ kind: 'connect', domain: cleaned });
      clearQueryParam('connect_domain');
    }
    if (!pendingDomainParam && !connectDomainParam && typeof window !== 'undefined') {
      try {
        const storedConnect = (sessionStorage.getItem('stockman_connect_domain') || '').trim();
        const storedBuy = (sessionStorage.getItem('stockman_pending_domain') || '').trim();
        if (storedConnect) setPendingDomainIntent({ kind: 'connect', domain: storedConnect });
        else if (storedBuy) setPendingDomainIntent({ kind: 'buy', domain: storedBuy });
      } catch {
        // Ignore storage errors
      }
    }
    if (searchParams.get('signup') === 'true') {
      setShowSignup(true);
      clearQueryParam('signup');
    }
  }, [searchParams, clearQueryParam]);

  useEffect(() => {
    const requestedPlan = searchParams.get('pay');
    if (!requestedPlan || !['starter', 'pro', 'enterprise'].includes(requestedPlan)) return;
    pendingPaymentPlanRef.current = requestedPlan;
    if (isLogged) {
      clearQueryParam('pay');
      void startPendingStripeCheckout(requestedPlan);
    }
  }, [searchParams, isLogged, clearQueryParam, startPendingStripeCheckout]);

  useEffect(() => {
    let cancelled = false;
    if (!isLogged || !user?.is_demo || !user?.demo_session_id) {
      setDemoSessionInfo(null);
      setShowDemoLeadPrompt(false);
      setDemoLeadEmail('');
      setDemoLeadError(null);
      return;
    }

    demoApi.getCurrentSession()
      .then((session) => {
        if (cancelled) return;
        setDemoSessionInfo(session);
        setDemoLeadEmail(session.contact_email || '');
        setDemoLeadError(null);
        setShowDemoLeadPrompt(!session.contact_email);
      })
      .catch(() => {
        if (cancelled) return;
        setDemoSessionInfo(null);
      });

    return () => {
      cancelled = true;
    };
  }, [isLogged, user?.is_demo, user?.demo_session_id]);

  const fetchUnread = useCallback(async () => {
    try {
      const res = await chatApi.getUnreadCount();
      setUnreadMessages(res.unread || 0);
    } catch {
    }
  }, []);

  useEffect(() => {
    setUnreadMessages(0);
    if (!isLogged || !user?.user_id) return;
    fetchUnread();
    const interval = setInterval(fetchUnread, 30000);
    return () => clearInterval(interval);
  }, [isLogged, user?.user_id, fetchUnread]);

  const isAdminUser = isLogged && (user?.role === 'admin' || user?.role === 'superadmin');
  const fetchAdminUnread = useCallback(async () => {
    if (!isAdminUser) return;
    try {
      const res = await adminApi.listNotifications(40);
      setUnreadAdminAlerts(res.unread || 0);
    } catch {
    }
  }, [isAdminUser]);

  useEffect(() => {
    if (!isAdminUser) {
      setUnreadAdminAlerts(0);
      return;
    }
    fetchAdminUnread();
    const interval = setInterval(fetchAdminUnread, 30000);
    return () => clearInterval(interval);
  }, [isAdminUser, activeTab, fetchAdminUnread]);

  const handleLogin = async () => {
    setError(null);
    setLoading(true);
    try {
      const response = await auth.login(email, password);
      hydrateAuthenticatedUser(response.user);
      const pendingPlan = pendingPaymentPlanRef.current;
      if (pendingPlan) {
        pendingPaymentPlanRef.current = null;
        clearQueryParam('pay');
        await startPendingStripeCheckout(pendingPlan);
      }
    } catch (err: any) {
      setError(err instanceof ApiError ? err.message : t('common.auth_error', { defaultValue: "Erreur d'authentification" }));
    } finally {
      setLoading(false);
    }
  };


  const handlePasswordResetRequest = async () => {
    if (!email.trim()) { setError(trWeb('web_text.saisissez_votre_adresse_e_mail_e6a398', 'Saisissez votre adresse e-mail.')); return; }
    setError(null); setResetLoading(true);
    try {
      const result = await auth.requestPasswordReset(email.trim());
      setResetNotice(result.message);
    } catch (err: any) {
      setError(err instanceof ApiError ? err.message : trWeb('web_text.envoi_impossible_reessayez_705631', 'Envoi impossible. Réessayez.'));
    } finally { setResetLoading(false); }
  };
  const handlePasswordResetConfirm = async () => {
    if (newPassword.length < 6) { setError(trWeb('web_text.choisissez_un_mot_de_passe_de_947403', 'Choisissez un mot de passe de 6 caractères minimum.')); return; }
    setError(null); setResetLoading(true);
    try {
      const result = await auth.confirmPasswordReset(resetToken, newPassword);
      setResetNotice(result.message);
      setResetMode(false); setResetToken(''); setNewPassword('');
      window.history.replaceState({}, '', window.location.pathname);
    } catch (err: any) {
      setError(err instanceof ApiError ? err.message : trWeb('web_text.reinitialisation_impossible_demandez_un_nouveau__7b740d', 'Réinitialisation impossible. Demandez un nouveau lien.'));
    } finally { setResetLoading(false); }
  };

  const handleSocialToken = useCallback(async (firebaseIdToken: string) => {
    setError(null);
    try {
      const response = await auth.socialLogin(firebaseIdToken, 'web');
      hydrateAuthenticatedUser(response.user);
      const pendingPlan = pendingPaymentPlanRef.current;
      if (pendingPlan) {
        pendingPaymentPlanRef.current = null;
        clearQueryParam('pay');
        await startPendingStripeCheckout(pendingPlan);
      }
    } catch (err: any) {
      setError(err instanceof ApiError ? err.message : t('home.login.social_error', { defaultValue: "Connexion sociale impossible." }));
    } finally {
      setSocialLoading(null);
    }
  }, [clearQueryParam, hydrateAuthenticatedUser, startPendingStripeCheckout, t]);

  const handleSocialLogin = async (provider: 'google') => {
    if (socialLoading) return;
    setError(null);
    setSocialLoading(provider);
    try {
      const firebaseIdToken = await signInWithProvider(provider);
      if (!firebaseIdToken) return;
      await handleSocialToken(firebaseIdToken);
    } catch (err: any) {
      setError(err instanceof ApiError ? err.message : t('home.login.social_error', { defaultValue: "Connexion sociale impossible." }));
      setSocialLoading(null);
    }
  };

  const handleLogout = async () => {
    await auth.logout().catch(() => undefined);
    syncService.setScope(null);
    removeToken();
    clearWebAccessMode();
    localStorage.removeItem('user_currency');
    localStorage.removeItem('stockman_active_tab');
    window.sessionStorage.removeItem('stockman_active_tab');
    setUser(null);
    setIsLogged(false);
    setIsChatOpen(false);
    setIsMessagesOpen(false);
    setUnreadMessages(0);
    setUnreadNotifications(0);
    setActiveTab('dashboard');
  };

  const handleSaveDemoLead = async () => {
    const normalizedEmail = demoLeadEmail.trim().toLowerCase();
    if (!normalizedEmail) {
      setDemoLeadError(t('demo_lead.required'));
      return;
    }
    setDemoLeadSaving(true);
    setDemoLeadError(null);
    try {
      const updatedSession = await demoApi.captureContact(normalizedEmail);
      setDemoSessionInfo(updatedSession);
      setDemoLeadEmail(updatedSession.contact_email || normalizedEmail);
      setShowDemoLeadPrompt(false);
    } catch (err) {
      setDemoLeadError(err instanceof ApiError ? err.message : t('demo_lead.save_error'));
    } finally {
      setDemoLeadSaving(false);
    }
  };

  const [mounted, setMounted] = useState(false);
  const webLoginExchange = useRef<Promise<AuthResponse> | null>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    let cancelled = false;

    const bootstrapAuth = async () => {
      try {
        const fragment = window.location.hash.slice(1);
        if (fragment.startsWith('web-login=')) {
          const code = new URLSearchParams(fragment).get('web-login') || '';
          window.history.replaceState({ tab: 'dashboard' }, '', '#dashboard');
          window.sessionStorage.setItem('stockman_active_tab', 'dashboard');
          webLoginExchange.current = auth.exchangeWebLogin(code);
        }
        if (webLoginExchange.current) {
          const session = await webLoginExchange.current;
          if (cancelled) return;
          webLoginExchange.current = null;
          hydrateAuthenticatedUser(session.user);
          setActiveTabRaw('dashboard');
          return;
        }
        const token = await completeRedirectSignIn();
        if (cancelled) return;

        if (token) {
          setSocialLoading('google');
          await handleSocialToken(token);
          return;
        }

        await loadUser();
      } catch {
        if (cancelled) return;
        if (webLoginExchange.current) {
          webLoginExchange.current = null;
          setError(t('home.login.mobile_link_error'));
        }
        removeToken();
        clearWebAccessMode();
        setIsLogged(false);
        setUser(null);
      } finally {
        if (!cancelled) {
          setInitialLoading(false);
        }
      }
    };

    void bootstrapAuth();
    return () => {
      cancelled = true;
    };
  }, [handleSocialToken, hydrateAuthenticatedUser, loadUser, t]);

  useEffect(() => {
    if (isLogged && isBillingOnly && activeTab !== 'subscription') {
      setActiveTab('subscription');
    }
  }, [activeTab, isBillingOnly, isLogged]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleTabNavigation = (event: Event) => {
      const customEvent = event as CustomEvent<{ tab?: string }>;
      const nextTab = customEvent.detail?.tab;
      if (!nextTab) return;
      setActiveTab(nextTab);
    };
    window.addEventListener('stockman:navigate-tab', handleTabNavigation as EventListener);
    return () => {
      window.removeEventListener('stockman:navigate-tab', handleTabNavigation as EventListener);
    };
  }, [setActiveTab]);

  const openActiveTabGuide = useCallback(() => {
    if (!activeGuideKey || typeof window === 'undefined') return;
    window.dispatchEvent(new CustomEvent('stockman:open-guide', {
      detail: { guideKey: activeGuideKey, reset: true },
    }));
  }, [activeGuideKey]);

  // L'assistant IA indisponible propose d'ouvrir le guide de la page affichée.
  useEffect(() => {
    window.addEventListener('stockman:open-active-guide', openActiveTabGuide);
    return () => window.removeEventListener('stockman:open-active-guide', openActiveTabGuide);
  }, [openActiveTabGuide]);

  if (!mounted || !ready || initialLoading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center px-6">
        <div className="glass-card p-8 text-center max-w-md w-full">
          <div className="w-10 h-10 mx-auto mb-4 border-4 border-primary/20 border-t-primary rounded-full animate-spin" />
          <h1 className="text-xl font-black text-white mb-2">{trWeb('web_text.stockman_e14846', 'Stockman')}</h1>
          <p className="text-slate-400 text-sm">Chargement&hellip;</p>
        </div>
      </div>
    );
  }

  if (demoBootLoading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center px-6">
        <div className="glass-card p-8 text-center max-w-md w-full">
          <div className="w-10 h-10 mx-auto mb-4 border-4 border-primary/20 border-t-primary rounded-full animate-spin" />
          <h1 className="text-xl font-black text-white mb-2">{trWeb('web_text.preparation_de_la_demo_enterprise_2f61ec', 'Préparation de la démo Enterprise')}</h1>
          <p className="text-slate-400 text-sm">
            {trWeb('web_text.nous_ouvrons_votre_session_de_demonstration_901882', 'Nous ouvrons votre session de démonstration sur l\'app web.')} </p>
        </div>
      </div>
    );
  }

  if (needsProfileCompletion) {
    return (
      <CompleteSocialProfilePanel
        user={user}
        onCompleted={(nextUser: any) => hydrateAuthenticatedUser(nextUser)}
        onLogout={handleLogout}
      />
    );
  }

  if (needsEmailVerification) {
    return (
      <VerifyEmailPanel
        user={user}
        onVerified={(verifiedUser: any) => {
          setUser(verifiedUser);
          userFeatures.get().then(setFeatures).catch(() => { });
          import('../services/api').then(({ settings: settingsApi }) => {
            settingsApi.get().then((s: any) => { if (s?.modules) setModules(s.modules); }).catch(() => { });
          });
        }}
        onLogout={handleLogout}
      />
    );
  }

  if (isSubscriptionRecoveryMode && !(isBillingAdmin && activeTab === 'subscription')) {
    const planLabel = subscriptionPlan === 'enterprise' ? trWeb('web_text.enterprise_b4afff', 'Enterprise') : subscriptionPlan === 'pro' ? trWeb('web_text.pro_66d0c5', 'Pro') : trWeb('web_text.starter_438226', 'Starter');
    return (
      <div className="min-h-screen bg-background flex items-center justify-center px-6 py-12">
        <div className="w-full max-w-3xl glass-card p-8 md:p-10 border border-amber-500/20">
          <div className="flex items-center gap-4 mb-6">
            <div className="w-14 h-14 rounded-2xl bg-amber-500/10 text-amber-400 flex items-center justify-center">
              <AlertIcon size={28} />
            </div>
            <div>
              <p className="text-xs uppercase tracking-[0.35em] text-amber-400 font-black">{t('home.recovery.badge')}</p>
              <h1 className="text-3xl font-black text-white tracking-tight">
                {t('home.recovery.title', { plan: planLabel })}
              </h1>
            </div>
          </div>
          <p className="text-slate-300 leading-relaxed text-sm md:text-base mb-6">
            {t('home.recovery.desc')}
          </p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-8">
            <div className="rounded-2xl border border-white/10 bg-white/5 p-4">
              <p className="text-xs uppercase tracking-widest text-slate-500 font-black mb-2">{t('home.recovery.phase')}</p>
              <p className="text-white font-bold capitalize">{subscriptionAccessPhase}</p>
            </div>
            <div className="rounded-2xl border border-white/10 bg-white/5 p-4">
              <p className="text-xs uppercase tracking-widest text-slate-500 font-black mb-2">{t('home.recovery.grace_end')}</p>
              <p className="text-white font-bold">{user?.grace_until ? new Date(user.grace_until).toLocaleDateString(getWebLocale()) : '—'}</p>
            </div>
            <div className="rounded-2xl border border-white/10 bg-white/5 p-4">
              <p className="text-xs uppercase tracking-widest text-slate-500 font-black mb-2">{t('home.recovery.read_only')}</p>
              <p className="text-white font-bold">{user?.read_only_after ? new Date(user.read_only_after).toLocaleDateString(getWebLocale()) : '—'}</p>
            </div>
          </div>
          <div className="rounded-2xl border border-white/10 bg-white/5 p-5 mb-8">
            <p className="text-sm text-slate-300 mb-2">{t('home.recovery.can_do')}</p>
            <ul className="text-sm text-slate-400 space-y-2">
              <li>{t('home.recovery.can_do_1')}</li>
              <li>{t('home.recovery.can_do_2')}</li>
              <li>{t('home.recovery.can_do_3')}</li>
            </ul>
          </div>
          <div className="flex flex-col sm:flex-row gap-3">
            {isBillingAdmin && <Button variant="primary" size="md"
              onClick={() => setActiveTab('subscription')}
              className="tracking-tight"
            >
              <Zap size={18} /> {t('home.recovery.cta_regularize')}
            </Button>}
            <button
              onClick={handleLogout}
              className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-2xl border border-white/10 bg-white/5 text-slate-200 font-black tracking-tight hover:bg-white/10"
            >
              <LogOut size={18} /> {t('home.recovery.cta_logout')}
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Guard Enterprise : Starter/Pro n'ont pas accès au web
  if (false && isLogged && user?.role !== 'admin' && user?.role !== 'superadmin' && user?.role !== 'supplier' && effectivePlan !== 'enterprise') {
    const currentPlan = effectivePlan === 'pro' ? 'Pro' : 'Starter';

    const WEB_MODULES_CONFIG = [
      { key: 'dashboard', icon: LayoutDashboard, color: 'text-sky-400', bg: 'bg-sky-500/10', border: 'border-sky-500/20', count: 5 },
      { key: 'inventory', icon: Package, color: 'text-emerald-400', bg: 'bg-emerald-500/10', border: 'border-emerald-500/20', count: 6 },
      { key: 'pos', icon: ShoppingCart, color: 'text-violet-400', bg: 'bg-violet-500/10', border: 'border-violet-500/20', count: 6 },
      { key: 'accounting', icon: LineChart, color: 'text-amber-400', bg: 'bg-amber-500/10', border: 'border-amber-500/20', count: 6 },
      { key: 'crm', icon: Users, color: 'text-rose-400', bg: 'bg-rose-500/10', border: 'border-rose-500/20', count: 6 },
      { key: 'orders', icon: ClipboardList, color: 'text-cyan-400', bg: 'bg-cyan-500/10', border: 'border-cyan-500/20', count: 5 },
      { key: 'suppliers', icon: Truck, color: 'text-orange-400', bg: 'bg-orange-500/10', border: 'border-orange-500/20', count: 5 },
      { key: 'alerts', icon: Bell, color: 'text-red-400', bg: 'bg-red-500/10', border: 'border-red-500/20', count: 5 },
      { key: 'staff', icon: Users, color: 'text-indigo-400', bg: 'bg-indigo-500/10', border: 'border-indigo-500/20', count: 5 },
      { key: 'multi_stores', icon: Store, color: 'text-teal-400', bg: 'bg-teal-500/10', border: 'border-teal-500/20', count: 6 },
      { key: 'history', icon: BarChart3, color: 'text-purple-400', bg: 'bg-purple-500/10', border: 'border-purple-500/20', count: 5 },
      { key: 'settings', icon: Settings2, color: 'text-slate-400', bg: 'bg-slate-500/10', border: 'border-slate-500/20', count: 5 },
    ];

    const renderCell = (val: boolean | string) => {
      if (val === true) return <CheckCircle2 size={16} className="text-emerald-400 mx-auto" />;
      if (val === false) return <XCircle size={16} className="text-slate-700 mx-auto" />;
      if (val === 'unlimited') return <span className="text-xs font-bold text-slate-300">{t('home.compare.unlimited')}</span>;
      if (val === 'limited') return <span className="text-xs font-bold text-slate-300">{t('home.compare.limited')}</span>;
      return <span className="text-xs font-bold text-slate-300">{val}</span>;
    };

    return (
      <main className="min-h-screen bg-background overflow-y-auto">
        {/* ── HERO ── */}
        <div className="relative overflow-hidden border-b border-white/5 bg-gradient-to-b from-primary/10 to-transparent">
          <div className="max-w-6xl mx-auto px-6 py-14 text-center">
            <div className="inline-flex items-center gap-2 bg-amber-500/10 text-amber-400 text-xs font-bold px-4 py-2 rounded-full border border-amber-500/20 mb-6">
              <ShieldCheck size={13} /> {t('home.upsell.badge', { plan: currentPlan })}
            </div>
            <h1 className="text-4xl md:text-5xl font-black text-white mb-4 leading-tight">
              {t('home.upsell.h1')}<br />
              <span className="text-primary">{t('home.upsell.h1_gradient')}</span>
            </h1>
            <p className="text-slate-400 max-w-2xl mx-auto text-base mb-8">
              {t('home.upsell.subtitle')}
            </p>
            <div className="max-w-3xl mx-auto rounded-2xl border border-white/10 bg-white/[0.03] p-5 text-left mb-8">
              <p className="text-xs font-black uppercase tracking-[0.2em] text-primary mb-3">{t('home.upsell.mobile_note_title')}</p>
              <p className="text-sm text-slate-300 leading-6">{t('home.upsell.mobile_note_desc')}</p>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mt-4">
                {BUSINESS_TYPE_GROUP_IDS.map((id) => (
                  <div key={id} className="rounded-xl border border-white/10 bg-black/20 p-3">
                    <p className="text-xs font-black text-white mb-1">{t(`home.business_groups.${id}.title`)}</p>
                    <p className="text-[11px] text-slate-500 leading-5">{t(`home.business_groups.${id}.description`)}</p>
                  </div>
                ))}
              </div>
            </div>
            <div className="flex flex-col sm:flex-row gap-3 justify-center">
              <a
                href={MOBILE_APP_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-2 px-8 py-3.5 bg-white/5 hover:bg-white/10 text-slate-300 hover:text-white font-bold rounded-xl transition-all text-sm"
              >
                <Package size={16} /> {t('home.upsell.cta_mobile')}
              </a>
              {academyAvailable && (
                <a
                  href="/academy"
                  className="inline-flex items-center justify-center gap-2 px-8 py-3.5 bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/30 text-emerald-300 font-bold rounded-xl transition-all text-sm"
                >
                  Stockman Academy
                </a>
              )}
              <a
                href="/pricing"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-2 px-8 py-3.5 bg-primary hover:bg-primary/90 text-white font-black rounded-xl transition-all shadow-xl shadow-primary/25 text-sm"
              >
                <Zap size={16} /> {t('home.upsell.cta_upgrade')}
              </a>
              <button
                onClick={handleLogout}
                className="inline-flex items-center justify-center gap-2 px-6 py-3.5 bg-white/5 hover:bg-white/10 text-slate-400 hover:text-white font-bold rounded-xl transition-all text-sm"
              >
                <LogOut size={14} /> {t('home.upsell.cta_logout')}
              </button>
            </div>
          </div>
        </div>

        <div className="max-w-6xl mx-auto px-6 py-12 space-y-16">

          {/* ── MODULES ── */}
          <section>
            <div className="text-center mb-10">
              <p className="text-xs font-bold text-primary uppercase tracking-widest mb-2">{t('home.upsell.modules_eyebrow')}</p>
              <h2 className="text-2xl font-black text-white">{t('home.upsell.modules_title')}</h2>
              <p className="text-slate-500 text-sm mt-1">{t('home.upsell.modules_subtitle')}</p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {WEB_MODULES_CONFIG.map(mod => {
                const Icon = mod.icon;
                const features = Array.from({ length: mod.count }, (_, i) => t(`home.modules.${mod.key}.f${i + 1}`));
                return (
                  <div key={mod.key} className={`rounded-2xl border ${mod.border} ${mod.bg} p-5 flex flex-col gap-3`}>
                    <div className="flex items-center gap-3">
                      <div className="p-2 rounded-lg bg-black/30">
                        <Icon size={18} className={mod.color} />
                      </div>
                      <div>
                        <h3 className={`text-sm font-black ${mod.color}`}>{t(`home.modules.${mod.key}.name`)}</h3>
                        <p className="text-[11px] text-slate-500">{t(`home.modules.${mod.key}.tagline`)}</p>
                      </div>
                    </div>
                    <ul className="space-y-1.5">
                      {features.map(f => (
                        <li key={f} className="flex items-start gap-2">
                          <CheckCircle2 size={12} className="text-emerald-400 shrink-0 mt-0.5" />
                          <span className="text-xs text-slate-300 leading-relaxed">{f}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                );
              })}
            </div>
          </section>

          {/* ── COMPARISON TABLE ── */}
          <section>
            <div className="text-center mb-8">
              <p className="text-xs font-bold text-primary uppercase tracking-widest mb-2">{t('home.upsell.compare_eyebrow')}</p>
              <h2 className="text-2xl font-black text-white">{t('home.upsell.compare_title')}</h2>
            </div>
            <div className="rounded-2xl border border-white/10 overflow-hidden">
              <div className="grid grid-cols-4 bg-white/5 border-b border-white/10">
                <div className="p-4 text-xs font-bold text-slate-500 uppercase tracking-wide">{t('home.compare.col_feature')}</div>
                <div className="p-4 text-center">
                  {user?.plan === 'starter' && (
                    <span className="inline-block bg-amber-500/20 text-amber-400 text-[10px] font-black px-2 py-0.5 rounded-full mb-1">{t('home.compare.current_plan')}</span>
                  )}
                  <p className="text-sm font-black text-slate-400">{trWeb('web_text.starter_438226', 'Starter')}</p>
                </div>
                <div className="p-4 text-center">
                  {user?.plan === 'pro' && (
                    <span className="inline-block bg-amber-500/20 text-amber-400 text-[10px] font-black px-2 py-0.5 rounded-full mb-1">{t('home.compare.current_plan')}</span>
                  )}
                  <p className="text-sm font-black text-blue-400">{trWeb('web_text.pro_66d0c5', 'Pro')}</p>
                </div>
                <div className="p-4 text-center relative">
                  <span className="inline-block bg-primary/20 text-primary text-[10px] font-black px-2 py-0.5 rounded-full mb-1">{t('home.compare.recommended')}</span>
                  <p className="text-sm font-black text-primary">{trWeb('web_text.enterprise_b4afff', 'Enterprise')}</p>
                </div>
              </div>
              {PLAN_COMPARISON_ROWS.map((row, i) => (
                <div key={row.key} className={`grid grid-cols-4 border-b border-white/5 ${i % 2 === 0 ? '' : 'bg-white/[0.02]'}`}>
                  <div className="p-3.5 text-xs text-slate-300 flex items-center">{t(`home.compare.${row.key}`)}</div>
                  <div className="p-3.5 flex items-center justify-center">{renderCell(row.starter)}</div>
                  <div className="p-3.5 flex items-center justify-center">{renderCell(row.pro)}</div>
                  <div className="p-3.5 flex items-center justify-center bg-primary/5">{renderCell(row.enterprise)}</div>
                </div>
              ))}
            </div>
          </section>

          {/* ── FINAL CTA ── */}
          <section className="rounded-2xl border border-primary/30 bg-primary/5 p-8 text-center">
            <Star size={32} className="text-primary mx-auto mb-4" />
            <h2 className="text-2xl font-black text-white mb-2">{t('home.upsell.cta_final_title')}</h2>
            <p className="text-slate-400 text-sm max-w-lg mx-auto mb-6">{t('home.upsell.cta_final_desc')}</p>
            <a
              href="/pricing"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-2 px-10 py-4 bg-primary hover:bg-primary/90 text-white font-black rounded-xl transition-all shadow-xl shadow-primary/30 text-base"
            >
              <Zap size={18} /> {t('home.upsell.cta_final_btn')}
            </a>
            <p className="text-slate-600 text-xs mt-4">
              {t('home.upsell.mobile_remains', { plan: currentPlan })}
            </p>
          </section>

        </div>
      </main>
    );
  }

  if (isLogged && user?.role !== 'admin' && user?.role !== 'superadmin' && user?.role !== 'supplier' && !isBillingAdmin && !hasOperationalAccess) {
    return (
      <div className="min-h-screen bg-background text-white flex items-center justify-center p-6">
        <div className="max-w-md glass-card p-8 text-center">
          <h1 className="text-2xl font-bold mb-3">{t('home.limited_access.title')}</h1>
          <p className="text-slate-400 text-sm leading-6">{t('home.limited_access.desc')}</p>
        </div>
      </div>
    );
  }

  /*

  if (isLogged && user?.role !== ‘admin’ && user?.role !== ‘superadmin’ && user?.role !== ‘supplier’ && !isBillingAdmin && !hasOperationalAccess) {
    return (
      <div className="min-h-screen bg-background text-white flex items-center justify-center p-6">
        <div className="max-w-md glass-card p-8 text-center">
          <h1 className="text-2xl font-bold mb-3">{t(‘home.limited_access.title’)}</h1>
          <p className="text-slate-400 text-sm leading-6">{t(‘home.limited_access.desc’)}</p>
        </div>
      </div>
    );
  }

  */

  if (isLogged) {
    return (
      <AnalyticsFiltersProvider key={user?.user_id} enabled={analyticsEnabled}>
        <>
          {showDemoLeadPrompt && (
            <div className="fixed inset-0 z-[70] bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-4">
              <div className="w-full max-w-lg rounded-[28px] border border-white/10 bg-surface shadow-2xl shadow-black/40 overflow-hidden">
                <div className="px-6 py-5 border-b border-white/10 bg-white/5">
                  <p className="text-[11px] uppercase tracking-[0.28em] text-primary font-black mb-2">{t('demo_lead.badge')}</p>
                  <h2 className="text-2xl font-black text-white tracking-tight">{t('demo_lead.title')}</h2>
                </div>
                <div className="p-6 space-y-4">
                  <p className="text-sm text-slate-300 leading-6">
                    {t('demo_lead.description')}
                  </p>
                  <div className="rounded-2xl border border-white/10 bg-white/5 px-4 py-3 text-sm text-slate-300">
                    <span className="font-semibold text-white">{demoSessionInfo?.label || t('demo_lead.default_label')}</span>
                    <span className="text-slate-500"> · </span>
                    {t('demo_lead.expires_at', { value: formatDemoExpiration(demoSessionInfo?.expires_at) })}
                  </div>
                  <div className="space-y-2">
                    <label htmlFor="demo-contact-email" className="block text-xs uppercase tracking-widest text-slate-500 font-black">
                      {t('demo_lead.contact_label')}
                    </label>
                    <input
                      id="demo-contact-email"
                      type="email"
                      value={demoLeadEmail}
                      onChange={(e) => setDemoLeadEmail(e.target.value)}
                      placeholder={t('demo_lead.contact_placeholder')}
                      autoComplete="email"
                      className="w-full rounded-2xl border border-white/10 bg-slate-950/60 px-4 py-3 text-white placeholder:text-slate-500 focus:outline-none focus:border-primary/40"
                    />
                  </div>
                  {demoLeadError ? <p className="text-sm text-rose-300">{demoLeadError}</p> : null}
                  <div className="flex flex-col sm:flex-row gap-3">
                    <button
                      type="button"
                      onClick={() => setShowDemoLeadPrompt(false)}
                      className="flex-1 rounded-2xl border border-white/10 bg-white/5 px-4 py-3 text-slate-200 font-black"
                    >
                      {t('demo_lead.later')}
                    </button>
                    <Button variant="primary" size="md"
                      type="button"
                      onClick={handleSaveDemoLead}
                      disabled={demoLeadSaving}
                      className="flex-1"
                    >
                      {demoLeadSaving ? t('demo_lead.saving') : t('demo_lead.save')}
                    </Button>
                  </div>
                </div>
              </div>
            </div>
          )}
          <main className="flex h-dvh overflow-hidden bg-background">
            <Sidebar
              activeTab={activeTab}
              setActiveTab={setActiveTab}
              onLogout={handleLogout}
              user={user}
              features={features || undefined}
              modules={modules}
              isMobileOpen={isSidebarOpen}
              onMobileClose={() => setIsSidebarOpen(false)}
              onOpenChat={() => setIsMessagesOpen(true)}
              onOpenSupport={() => setIsSupportOpen(true)}
              onOpenNotifications={() => setIsNotificationsOpen(true)}
              unreadMessages={unreadMessages}
              unreadNotifications={unreadNotifications}
              unreadAdminAlerts={unreadAdminAlerts}
            />

            <div className="flex min-h-0 min-w-0 flex-1 flex-col">
              <div className="flex shrink-0 items-center gap-2 border-b border-white/10 bg-background px-3 py-2 md:hidden">
                <button type="button" aria-label={t('home.mobile_menu')} aria-expanded={isSidebarOpen}
                  onClick={() => setIsSidebarOpen(!isSidebarOpen)}
                  className="grid size-11 shrink-0 place-items-center rounded-lg bg-white/5 text-slate-200">
                  <Menu size={20} />
                </button>
                <img src="/icon.png" alt="" className="size-7 shrink-0 rounded-lg" />
                <span className="min-w-0 flex-1 truncate font-bold text-gradient">{trWeb('web_text.stockman_e14846', 'Stockman')}</span>
                {academyAvailable && (
                  <a
                    href="/academy"
                    aria-label="Stockman Academy"
                    title="Stockman Academy"
                    className="grid size-11 shrink-0 place-items-center rounded-lg bg-emerald-500/15 text-emerald-400 hover:bg-emerald-500/25"
                  >
                    <GraduationCap size={20} />
                  </a>
                )}
                {activeGuideKey && (
                  <button type="button" aria-label={t('home.current_tab_guide')} onClick={openActiveTabGuide}
                    className="grid size-11 shrink-0 place-items-center rounded-lg text-slate-200 hover:bg-white/10">
                    <HelpCircle size={20} />
                  </button>
                )}
                <button type="button" aria-label={t('home.ai_assistant')} onClick={() => setIsChatOpen(true)}
                  className="grid size-11 shrink-0 place-items-center rounded-lg bg-primary/15 text-primary">
                  <Sparkles size={20} />
                </button>
              </div>
              <div ref={pageScrollRef} className="flex min-h-0 min-w-0 flex-1 flex-col overflow-auto overscroll-y-contain">
                <div className="shrink-0">
                  {typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('om_status') === 'success' && (
                    <p role="status" className="border-b border-emerald-500/20 bg-emerald-500/10 px-4 py-2 text-sm text-emerald-200">{trWeb('web_text.retour_orange_money_nous_confirmons_votre_228be3', 'Retour Orange Money : nous confirmons votre paiement, ne payez pas une deuxième fois.')}</p>
                  )}
                  {typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('om_status') === 'cancelled' && (
                    <p role="status" className="border-b border-amber-500/20 bg-amber-500/10 px-4 py-2 text-sm text-amber-200">{trWeb('web_text.paiement_orange_money_annule_rien_n_4bc70c', 'Paiement Orange Money annulé : rien n’a été débité.')}</p>
                  )}
                  <TrialBanner onNavigateToSubscription={() => setActiveTab('subscription')} userRole={user?.role} />
                  <p className="flex items-start gap-2 border-b border-white/10 px-4 py-2 text-sm text-slate-200 lg:hidden">
                    <Monitor size={16} aria-hidden="true" className="mt-0.5 shrink-0 text-primary" />
                    {t('home.desktop_recommendation')}
                  </p>
                  {isWebConsultationOnly && (
                    <div className="border-b border-amber-500/20 bg-amber-500/10 px-4 py-2">
                      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                        <span className="inline-flex items-center gap-2 text-sm font-semibold text-amber-300">
                          <ShieldCheck size={14} aria-hidden="true" />
                          {t('home.web_read_only.badge', { plan: effectivePlan === 'pro' ? 'Pro' : 'Starter' })}
                        </span>
                        {isBillingAdmin && (
                          <Button variant="primary" size="md" type="button" onClick={openEnterpriseOffer}>
                            <Zap size={15} aria-hidden="true" />
                            {t('home.web_read_only.cta_upgrade')}
                          </Button>
                        )}
                      </div>
                      <details className="text-sm text-slate-200">
                        <summary className="w-fit cursor-pointer py-2 font-medium text-primary">
                          {t('home.web_read_only.cta_explain')}
                        </summary>
                        <p className="mb-1">{t('home.web_read_only.consultation')}</p>
                        <p className="mb-2">{t('home.web_read_only.transition')}</p>
                      </details>
                    </div>
                  )}
                </div>
                {analyticsEnabled && (
                  <div className="shrink-0">
                    <GlobalFiltersBar />
                  </div>
                )}
                {/* La caisse occupe exactement la hauteur restante : produits et panier défilent chacun de leur côté,
                    et les boutons de vente restent visibles en bas du panier. */}
                <div className={activeTab === 'pos' ? 'flex min-h-0 min-w-0 flex-1 flex-col' : 'flex min-w-0 grow shrink-0 flex-col'}>
                {user && user.role === 'shopkeeper' && !user.parent_user_id && !isRestaurantBusiness && !user.is_demo && user.can_access_web !== false && (activeTab === 'dashboard' || activeTab === 'inventory') && (
                  <WebsiteImportBanner onImported={() => setInventoryRefreshKey((k) => k + 1)} />
                )}
                {activeTab === 'dashboard' && (
                  isRestaurantBusiness
                    ? <Dashboard onNavigate={setActiveTab} features={features} />
                    : <ExecutiveDashboard
                        onNavigate={setActiveTab}
                        canUseAdvancedAnalytics={effectivePlan === 'enterprise' || user?.role === 'admin' || user?.role === 'superadmin'}
                      />
                )}
                {user?.can_write_data === false && (
                  <div className="mx-4 mt-3 mb-1 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-500/30 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-100">
                    <span>
                      <strong>Mode consultation web (plan {String(effectivePlan || 'Starter').toUpperCase()})</strong> {trWeb('web_text.l_encaissement_et_les_modifications_se_71c6a8', '— L’encaissement et les modifications se font sur l’application mobile. Passez à Enterprise pour piloter le service depuis le navigateur.')} </span>
                    <button
                      type="button"
                      onClick={() => setActiveTab('subscription')}
                      className="rounded-xl bg-amber-400 px-3 py-1.5 text-xs font-black text-slate-950 hover:bg-amber-300 transition"
                    >
                      Voir l’abonnement
                    </button>
                  </div>
                )}
                {activeTab === 'multi_stores' && <MultiStoreDashboard user={user} />}
                {activeTab === 'pos' && <POS initialTableId={pendingPosTableId} onInitialTableHandled={() => setPendingPosTableId(null)} />}
                {activeTab === 'inventory' && <Inventory key={inventoryRefreshKey} />}
                {activeTab === 'locations' && <Locations />}
                {(activeTab === 'orders' || activeTab === 'ecommerce') && <Orders ecommerceSetup={canOfferEcommerceSetupOnWeb(user) ? (
                  <EcommerceSetupInvitation key={`${user?.user_id}:${user?.active_store_id || ''}`} onConfigure={openEcommerceSettings} />
                ) : null} />}
                {activeTab === 'accounting' && <Accounting />}
                {activeTab === 'reports' && <ReportsLibrary user={user} features={features} />}
                {activeTab === 'crm' && <CRM user={user} />}
                {activeTab === 'staff' && <Staff />}
                {activeTab === 'suppliers' && <Suppliers />}
                {activeTab === 'activity' && <Activity />}
                {activeTab === 'alerts' && <Alerts />}
                {activeTab === 'stock_history' && <StockHistory />}
                {activeTab === 'stats' && <AbcAnalysis />}
                {activeTab === 'inventory_counting' && <InventoryCounting />}
                {activeTab === 'expiry_alerts' && <ExpiryAlerts />}
                {activeTab === 'subscription' && <Subscription enterpriseOfferRequest={enterpriseOfferRequest} onEnterpriseOfferShown={clearEnterpriseOfferRequest} />}
                {activeTab === 'production' && <ProductionView onNavigate={setActiveTab} />}
                {activeTab === 'tables' && <TableManagement onTableSelect={(tb: { table_id: string }) => { setPendingPosTableId(tb.table_id); setActiveTab('pos'); }} />}
                {activeTab === 'reservations' && <Reservations />}
                {activeTab === 'kitchen' && <KitchenDisplay />}
                {activeTab === 'admin' && <AdminDashboard />}
                {activeTab === 'supplier_portal' && <SupplierPortal />}
                {activeTab === 'planner' && <Planner user={user} />}
                {activeTab === 'settings' && <Settings user={user} onOpenSupport={() => setIsSupportOpen(true)} />}
                {!RENDERABLE_TABS.has(activeTab) && (
                  <div className="p-8 text-center text-slate-300">
                    <p className="font-bold text-white mb-2">{trWeb('web_text.ecran_indisponible_71dfbc', 'Écran indisponible')}</p>
                    <button type="button" onClick={() => setActiveTab('dashboard')} className="underline">{trWeb('web_text.retour_au_tableau_de_bord_72006d', 'Retour au tableau de bord')}</button>
                  </div>
                )}
                </div>
              </div>
            </div>

            {/* Floating action buttons */}
            <div className="fixed bottom-6 right-6 z-40 hidden items-center gap-3 md:flex">
              {activeGuideKey && (
                <button
                  onClick={openActiveTabGuide}
                  className="flex items-center gap-2 px-4 py-3 bg-white/10 hover:bg-white/15 text-white font-bold rounded-2xl border border-white/15 shadow-xl transition-all hover:scale-105 active:scale-95"
                >
                  <HelpCircle size={18} />
                  <span className="text-sm">{t('home.current_tab_guide', { defaultValue: "Guide de cet onglet" })}</span>
                </button>
              )}
              <button
                onClick={() => setIsChatOpen(true)}
                className="flex items-center gap-2 px-4 py-3 bg-primary hover:bg-primary/90 text-white font-bold rounded-2xl shadow-xl shadow-primary/30 transition-all hover:scale-105 active:scale-95"
              >
                <Sparkles size={18} />
                <span className="text-sm">{t('home.ai_assistant')}</span>
              </button>
            </div>

            {/* Messages / conversations modal */}
            <ChatModal
              isOpen={isMessagesOpen}
              onClose={() => {
                setIsMessagesOpen(false);
                void fetchUnread();
              }}
              currentUser={user}
            />

            {/* AI chat panel */}
            <AiChatPanel
              isOpen={isChatOpen}
              onClose={() => setIsChatOpen(false)}
              currentUser={user}
              features={features}
            />

            {/* Support panel */}
            <SupportPanel
              isOpen={isSupportOpen}
              onClose={() => setIsSupportOpen(false)}
              user={user}
            />

            {/* Notification center */}
            <NotificationCenter
              isOpen={isNotificationsOpen}
              onClose={() => setIsNotificationsOpen(false)}
              onUnreadChange={setUnreadNotifications}
            />

          </main>
        </>
      </AnalyticsFiltersProvider>
    );
  }

  const filteredDemoCountries = demoCountrySearch.trim()
    ? DEMO_COUNTRIES.filter(c =>
        c.name.toLowerCase().includes(demoCountrySearch.toLowerCase()) ||
        c.code.toLowerCase().includes(demoCountrySearch.toLowerCase()) ||
        c.currencyLabel.toLowerCase().includes(demoCountrySearch.toLowerCase())
      )
    : DEMO_COUNTRIES;

  return (
    <>
      {showDemoCurrencyPicker && pendingDemoType && (
        <div className="fixed inset-0 z-[80] bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-[28px] border border-white/10 bg-surface shadow-2xl shadow-black/40 flex flex-col max-h-[85vh]">
            <div className="px-6 py-5 border-b border-white/10 bg-white/5 shrink-0">
              <p className="text-[11px] uppercase tracking-[0.28em] text-primary font-black mb-1">{trWeb('web_text.demo_c3fe0c', 'Démo')} {pendingDemoType}</p>
              <h2 className="text-xl font-black text-white tracking-tight">{trWeb('web_text.choisissez_votre_pays_6710ed', 'Choisissez votre pays')}</h2>
              <p className="text-sm text-slate-400 mt-1">{trWeb('web_text.la_demo_utilisera_votre_devise_locale_e011fb', 'La démo utilisera votre devise locale.')}</p>
            </div>
            <div className="px-4 pt-4 shrink-0">
              <input
                type="text"
                autoFocus
                value={demoCountrySearch}
                onChange={e => setDemoCountrySearch(e.target.value)}
                placeholder={trWeb('web_text.rechercher_un_pays_ou_une_devise_520b45', 'Rechercher un pays ou une devise…')}
                className="w-full rounded-2xl border border-white/10 bg-slate-950/60 px-4 py-2.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-primary/40"
              />
            </div>
            <div className="overflow-y-auto px-4 py-3 space-y-1 flex-1 min-h-0">
              {filteredDemoCountries.length === 0 && (
                <p className="text-sm text-slate-500 text-center py-6">{trWeb('web_text.aucun_resultat_9e524f', 'Aucun résultat')}</p>
              )}
              {filteredDemoCountries.map(country => (
                <button
                  key={country.code}
                  type="button"
                  onClick={() => { setDemoCountrySearch(''); launchDemo(pendingDemoType, country.code); }}
                  className="w-full flex items-center gap-3 rounded-xl px-3 py-2.5 text-left hover:bg-white/5 transition-colors group"
                >
                  <span className="text-2xl leading-none">{country.flag}</span>
                  <span className="flex-1 text-sm text-white font-medium">{country.name}</span>
                  <span className="text-xs font-black text-slate-400 group-hover:text-primary transition-colors">{country.currencyLabel}</span>
                </button>
              ))}
            </div>
            <div className="px-4 pb-4 pt-2 border-t border-white/10 shrink-0">
              <button
                type="button"
                onClick={() => { setShowDemoCurrencyPicker(false); setPendingDemoType(null); setDemoCountrySearch(''); }}
                className="w-full rounded-2xl border border-white/10 bg-white/5 px-4 py-2.5 text-sm text-slate-300 font-semibold hover:bg-white/10 transition-colors"
              >
                {trWeb('web_text.annuler_49ba32', 'Annuler')} </button>
            </div>
          </div>
        </div>
      )}
      <main className="min-h-dvh bg-background px-4 py-4 sm:px-6 sm:py-6">
        <div className="mx-auto grid w-full max-w-md grid-cols-1 items-start gap-4 lg:max-w-5xl lg:grid-cols-2 lg:gap-x-12 lg:gap-y-6">
          <div className="flex items-center gap-3 lg:col-span-2">
            <img src="/icon.png" alt="" className="h-9 w-9 rounded-lg" />
            <h1 className="text-2xl font-bold text-gradient">{trWeb('web_text.stockman_e14846', 'Stockman')}</h1>
            {academyAvailable && (
              <a
                href="/academy"
                className="ml-auto inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/15 px-3.5 py-1.5 text-xs font-bold text-emerald-400 hover:bg-emerald-500/25 transition-colors"
              >
                <GraduationCap size={16} />
                Stockman Academy
              </a>
            )}
          </div>

          <div className="row-start-3 flex min-w-0 flex-col gap-6 lg:col-start-1 lg:row-start-2">
            <div className="flex flex-col gap-4">
              <h2 className="text-4xl font-extrabold text-white leading-tight">
                {t('home.brand.h2')} <br />
                <span className="text-secondary">{t('home.brand.h2_gradient')}</span>
              </h2>
              <p className="text-xl text-muted leading-relaxed max-w-lg">
                {t('home.brand.subtitle')}
              </p>
            </div>

            <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-5">
              <p className="text-xs font-black uppercase tracking-[0.2em] text-primary mb-3">{t('home.brand.business_label')}</p>
              <div className="flex flex-wrap gap-2">
                {BUSINESS_TYPE_GROUP_IDS.flatMap((id) =>
                  (t(`home.business_groups.${id}.tags`, { returnObjects: true }) as string[])
                ).map((tag) => (
                  <span key={tag} className="rounded-full border border-white/10 bg-black/20 px-3 py-1 text-xs font-semibold text-slate-300">
                    {tag}
                  </span>
                ))}
              </div>
              <p className="text-sm text-slate-400 leading-6 mt-4">{t('home.brand.mobile_note')}</p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 mt-4">
              <div className="flex items-center gap-4 group">
                <div className="p-3 rounded-xl bg-white/5 border border-white/10 group-hover:border-primary/50 transition-colors">
                  <LayoutDashboard size={24} className="text-primary" />
                </div>
                <span className="text-lg font-medium text-slate-200">{t('home.brand.feature_1')}</span>
              </div>
              <div className="flex items-center gap-4 group">
                <div className="p-3 rounded-xl bg-white/5 border border-white/10 group-hover:border-primary/50 transition-colors">
                  <LineChart size={24} className="text-primary" />
                </div>
                <span className="text-lg font-medium text-slate-200">{t('home.brand.feature_2')}</span>
              </div>
              <div className="flex items-center gap-4 group">
                <div className="p-3 rounded-xl bg-white/5 border border-white/10 group-hover:border-primary/50 transition-colors">
                  <ShoppingCart size={24} className="text-primary" />
                </div>
                <span className="text-lg font-medium text-slate-200">{t('home.brand.feature_3')}</span>
              </div>
              <div className="flex items-center gap-4 group">
                <div className="p-3 rounded-xl bg-white/5 border border-white/10 group-hover:border-primary/50 transition-colors">
                  <ShieldCheck size={24} className="text-primary" />
                </div>
                <span className="text-lg font-medium text-slate-200">{t('home.brand.feature_4')}</span>
              </div>
            </div>
          </div>

          <section aria-labelledby="stockman-login-title" className="glass-card relative row-start-2 flex min-w-0 flex-col gap-4 p-4 shadow-2xl sm:p-6 lg:col-start-2">
            {pendingDomainIntent && (
              <div className="flex flex-col gap-3 relative z-10">
                <div className="rounded-xl border border-primary/30 bg-primary/10 px-3.5 py-2.5 text-xs text-slate-200">
                  <span className="font-semibold text-primary">
                    {pendingDomainIntent.kind === 'connect' ? trWeb('web_text.domaine_a_connecter_6cd7e3', 'Domaine à connecter :') : 'Domaine choisi : '}
                  </span>
                  <span className="font-bold text-white">{pendingDomainIntent.domain}</span>
                  <span className="block mt-0.5 text-slate-300">
                    {trWeb('web_text.connectez_vous_a_votre_compte_starter_737954', 'Connectez-vous à votre compte Starter, Pro ou Enterprise, ou créez votre boutique pour finaliser.')} </span>
                </div>
                <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-white/5 p-1 border border-white/10">
                  <button
                    type="button"
                    aria-pressed="true"
                    className="rounded-lg bg-primary px-3 py-2 text-xs font-bold text-white shadow cursor-default"
                  >
                    {trWeb('web_text.j_ai_deja_un_compte_c683d2', 'J\'ai déjà un compte')} </button>
                  <button
                    type="button"
                    aria-pressed="false"
                    onClick={() => setShowSignup(true)}
                    className="rounded-lg px-3 py-2 text-xs font-semibold text-slate-300 hover:text-white hover:bg-white/5 transition-colors cursor-pointer bg-transparent border-none"
                  >
                    {trWeb('web_text.creer_ma_boutique_6febdb', 'Créer ma boutique')} </button>
                </div>
              </div>
            )}
            <div className="flex flex-col gap-1 relative z-10">
              <h2 id="stockman-login-title" className="text-xl font-bold text-white">{t('home.login.title')}</h2>
              <p className="text-slate-400">{t('home.login.subtitle')}</p>
            </div>

            {validRequestedPaymentPlan && (
              <div className="bg-primary/10 border border-primary/20 rounded-xl p-4 text-primary text-sm font-semibold relative z-10">
                {trWeb('web_text.connectez_vous_pour_payer_le_plan_2ba896', 'Connectez-vous pour payer le plan')} {validRequestedPaymentPlan === 'enterprise' ? trWeb('web_text.enterprise_b4afff', 'Enterprise') : validRequestedPaymentPlan === 'pro' ? trWeb('web_text.pro_66d0c5', 'Pro') : trWeb('web_text.starter_438226', 'Starter')} {trWeb('web_text.avec_le_compte_a_facturer_ff0b44', 'avec le compte à facturer.')} </div>
            )}

            {error && (
              <div className="bg-red-500/10 border border-red-500/20 rounded-xl p-4 flex items-center gap-3 text-red-400 text-sm relative z-10">
                <AlertIcon size={18} />
                <span>{error}</span>
              </div>
            )}

            <div className="flex flex-col gap-4 relative z-10">
              <div className="flex flex-col gap-2">
                <label htmlFor="stockman-login-email" className="text-sm font-semibold text-slate-300">{t('home.login.email_label')}</label>
                <input
                  id="stockman-login-email"
                  type="email"
                  autoComplete="username"
                  placeholder={t('home.login.email_placeholder')}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="bg-white/5 border border-white/10 rounded-xl p-3.5 text-white focus:outline-none focus:border-primary/50 focus:ring-1 focus:ring-primary/50 transition-all"
                />
              </div>

              <div className="flex flex-col gap-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label htmlFor="stockman-login-password" className="text-sm font-semibold text-slate-300">{t('home.login.password_label')}</label>
                  <button type="button" onClick={() => { setResetMode(true); setResetNotice(null); }} className="text-xs text-primary hover:underline bg-transparent border-none cursor-pointer p-0">{t('home.login.forgot_password')}</button>
                </div>
                <input
                  id="stockman-login-password"
                  type="password"
                  autoComplete="current-password"
                  placeholder="••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleLogin()}
                  className="bg-white/5 border border-white/10 rounded-xl p-3.5 text-white focus:outline-none focus:border-primary/50 focus:ring-1 focus:ring-primary/50 transition-all"
                />
              </div>
            </div>


            {resetNotice && (
              <div className="bg-emerald-500/10 border border-emerald-500/20 rounded-xl p-4 text-emerald-300 text-sm relative z-10">{resetNotice}</div>
            )}
            {resetMode && (
              <div className="flex flex-col gap-3 rounded-xl border border-white/10 bg-white/5 p-4 relative z-10">
                <p className="text-sm font-semibold text-white">{resetToken ? trWeb('web_text.choisissez_un_nouveau_mot_de_passe_c7eb2c', 'Choisissez un nouveau mot de passe') : trWeb('web_text.mot_de_passe_oublie_d95cb5', 'Mot de passe oublié ?')}</p>
                <p className="text-sm text-slate-400">{resetToken ? trWeb('web_text.apres_validation_connectez_vous_avec_ce_9c9b53', 'Après validation, connectez-vous avec ce nouveau mot de passe.') : trWeb('web_text.nous_envoyons_un_lien_valable_une_f08bbb', 'Nous envoyons un lien valable une heure à votre adresse e-mail.')}</p>
                {resetToken && (
                  <input type="password" autoComplete="new-password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} placeholder={trWeb('web_text.nouveau_mot_de_passe_3a7138', 'Nouveau mot de passe')} className="bg-white/5 border border-white/10 rounded-xl p-3.5 text-white focus:outline-none focus:border-primary/50" />
                )}
                <button type="button" disabled={resetLoading} onClick={resetToken ? handlePasswordResetConfirm : handlePasswordResetRequest} className="btn-primary w-full min-h-11 rounded-xl px-3 py-2.5 font-bold disabled:opacity-60">
                  {resetLoading ? trWeb('web_text.en_cours_f8bf36', 'En cours…') : resetToken ? trWeb('web_text.valider_le_nouveau_mot_de_passe_b612c0', 'Valider le nouveau mot de passe') : trWeb('web_text.recevoir_le_lien_c74ded', 'Recevoir le lien')}
                </button>
                <button type="button" onClick={() => setResetMode(false)} className="text-sm text-slate-400 hover:text-white bg-transparent border-none cursor-pointer">{trWeb('web_text.retour_a_la_connexion_dfad59', 'Retour à la connexion')}</button>
              </div>
            )}
            <div className="flex flex-col gap-4 relative z-10">
              <button
                onClick={handleLogin}
                disabled={loading || !!checkoutLoadingPlan}
                className={`btn-primary w-full min-h-11 px-3 py-2.5 rounded-xl flex items-center justify-center gap-3 text-base shadow-xl shadow-primary/20 ${loading || checkoutLoadingPlan ? 'opacity-70 cursor-wait' : ''}`}
              >
                {checkoutLoadingPlan ? (
                  <>
                    <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    {trWeb('web_text.ouverture_du_paiement_e586cb', 'Ouverture du paiement...')} </>
                ) : loading ? (
                  <>
                    <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    {t('home.login.btn_loading')}
                  </>
                ) : (
                  <><LogIn size={20} /> {t('home.login.btn_login')}</>
                )}
              </button>

              <div className="flex items-center gap-3 text-xs text-slate-400">
                <div className="flex-1 h-px bg-white/10" />
                <span>{t('home.login.or_continue', { defaultValue: 'Ou continuer avec' })}</span>
                <div className="flex-1 h-px bg-white/10" />
              </div>

              <div className="grid grid-cols-1 gap-3">
                <button
                  onClick={() => handleSocialLogin('google')}
                  disabled={!!socialLoading}
                  className={`w-full py-3 rounded-xl border border-white/10 bg-white/5 text-white flex items-center justify-center gap-3 hover:border-primary/50 transition-colors ${socialLoading ? 'opacity-70 cursor-wait' : ''}`}
                >
                  {socialLoading === 'google' ? (
                    <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  ) : (
                    <Chrome size={18} />
                  )}
                  {t('home.login.continue_google', { defaultValue: 'Google' })}
                </button>
              </div>
              <div className="grid grid-cols-1 gap-3 mt-1 mb-2">
                <button
                  onClick={() => {
                    setPendingDemoType('enterprise');
                    setShowDemoCurrencyPicker(true);
                  }}
                  disabled={demoBootLoading || loading}
                  className={`w-full py-3 rounded-xl border border-primary/20 bg-primary/10 text-primary font-bold flex items-center justify-center gap-3 hover:bg-primary/20 transition-colors ${demoBootLoading ? 'opacity-70 cursor-wait' : ''}`}
                >
                  <Zap size={18} />
                  {t('home.login.demoEnterprise', { defaultValue: 'Démo Web (Enterprise)' })}
                </button>
              </div>
              {academyAvailable && (
                <div className="grid grid-cols-1 gap-3 mb-2">
                  <a
                    href="/academy"
                    className="w-full py-3 rounded-xl border border-emerald-500/30 bg-emerald-500/15 text-emerald-400 font-bold flex items-center justify-center gap-3 hover:bg-emerald-500/25 transition-colors"
                  >
                    <GraduationCap size={18} />
                    Stockman Academy
                  </a>
                </div>
              )}
              <div className="text-center">
                <span className="text-sm text-muted">{t('home.login.create_account')}{' '}
                  <button
                    onClick={() => setShowSignup(true)}
                    className="text-primary font-bold hover:underline bg-transparent border-none cursor-pointer p-0"
                  >{t('home.login.create_account_link')}</button>
                </span>
                <div className="mt-3 flex flex-wrap items-center justify-center gap-x-3 gap-y-2 text-xs">
                  <a href="/pricing" className="text-slate-400 hover:text-white transition-colors">{t('home.login.compare_plans')}</a>
                  {academyAvailable && (
                    <>
                      <span className="text-white/10">|</span>
                      <a href="/academy" className="text-emerald-400 hover:text-emerald-300 transition-colors">Stockman Academy</a>
                    </>
                  )}
                  <span className="text-white/10">|</span>
                  <a href={MOBILE_APP_URL} target="_blank" rel="noopener noreferrer" className="text-slate-400 hover:text-white transition-colors">{t('home.login.open_mobile')}</a>
                  {validRequestedPaymentPlan && (
                    <>
                      <span className="text-white/10">|</span>
                      <button onClick={() => setShowSignup(true)} className="text-slate-400 hover:text-white transition-colors bg-transparent border-none cursor-pointer p-0">
                        {trWeb('web_text.creer_un_compte_dd9f91', 'Créer un compte')} </button>
                    </>
                  )}
                </div>
                <div className="mt-2 flex items-center justify-center gap-3 text-xs">
                  <a href="/terms" target="_blank" rel="noopener noreferrer" className="text-slate-500 hover:text-slate-300 transition-colors">{trWeb('web_text.cgu_6dff01', 'CGU')}</a>
                  <span className="text-white/10">|</span>
                  <a href="/privacy" target="_blank" rel="noopener noreferrer" className="text-slate-500 hover:text-slate-300 transition-colors">{trWeb('web_text.confidentialite_893146', 'Confidentialité')}</a>
                </div>
              </div>
            </div>
          </section>
        </div>
      </main>

      {showSignup && (
        <EnterpriseSignupModal
          onClose={() => setShowSignup(false)}
          onSuccess={(response: AuthResponse) => {
            setShowSignup(false);
            setEmail(response.user.email);
            setPassword('');
            hydrateAuthenticatedUser(response.user);
            const pendingPlan = pendingPaymentPlanRef.current;
            if (pendingPlan) {
              pendingPaymentPlanRef.current = null;
              clearQueryParam('pay');
              void startPendingStripeCheckout(pendingPlan);
            }
          }}
        />
      )}
    </>
  );
}
