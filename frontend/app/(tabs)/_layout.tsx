import { getActiveLocale } from '../../utils/activeLocale';
﻿import React, { useState, useCallback, useEffect, useMemo, useRef } from 'react';
import { Tabs, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as Notifications from 'expo-notifications';
import * as WebBrowser from 'expo-web-browser';
import Constants from 'expo-constants';
import { useTheme } from '../../contexts/ThemeContext';
import { FAST_FOOD_ALIASES, type RestaurantServiceMode } from '../../../shared/restaurant';
import { useAuth } from '../../contexts/AuthContext';
import { academy as academyApi, alerts as alertsApi, demo as demoApi, ecommerce as ecommerceApi, settings as settingsApi, userFeatures as userFeaturesApi, DemoSessionInfo, EcommerceStats, UserSettings } from '../../services/api';

import StoreSelector from '../../components/StoreSelector';
import EcommerceSetupInvitation from '../../components/EcommerceSetupInvitation';
import { ActivityIndicator, Alert, AppState, DeviceEventEmitter, Linking, Platform, Text, TextInput, View, TouchableOpacity, useWindowDimensions } from 'react-native';
import ScreenGuide from '../../components/ScreenGuide';
import { GUIDES } from '../../constants/guides';
import { useFirstVisit } from '../../hooks/useFirstVisit';
import { useGlobalSearchParams, useSegments } from 'expo-router';
import AiSupportModal from '../../components/AiSupportModal';
import HelpCenter from '../../components/HelpCenter';
import { useNotifications } from '../../hooks/useNotifications';
import ChatModal from '../../components/ChatModal';
import TrialBanner from '../../components/TrialBanner';
import SyncWarningBanner from '../../components/SyncWarningBanner';
import DrawerMenu from '../../components/DrawerMenu';
import { DrawerProvider, useDrawer } from '../../contexts/DrawerContext';
import KeyboardAwareModal from '../../components/KeyboardAwareModal';
import AdminMessagesButton from '../../components/AdminMessagesButton';
import AdminMessagePopup from '../../components/AdminMessagePopup';
import GuideProvider, { useGuide } from '../../onboarding/GuideProvider';
import GuideHost from '../../onboarding/GuideHost';
import { useGuideRunState } from '../../onboarding/guideStore';
import { getStarterNavigationRedirect, getStarterRoute, isEcommerceWorkspaceAccount, isStarterShopkeeper as usesStarterNavigation } from '../../utils/accountRouting';
import { hasPlatformModule } from '../../utils/access';
import { publicShopUrl } from '../../utils/ecommerceDomain';

function TabLayoutInner() {
  const { t, i18n } = useTranslation();
  const { colors, isDark, setTheme } = useTheme();
  const { user, hasPermission, isSuperAdmin, hasProduction, isRestaurant, hasOperationalAccess, isBillingAdmin, isOrgAdmin } = useAuth();
  const normalizedSector = (user?.business_type || '').trim().toLowerCase();
  const isFastFood = normalizedSector === 'fast_food' || FAST_FOOD_ALIASES.has(normalizedSector);
  const isTraiteur = normalizedSector === 'traiteur';
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const drawer = useDrawer();
  const [userSettings, setUserSettings] = useState<UserSettings | null>(null);
  const [settingsUserId, setSettingsUserId] = useState<string | null>(null);
  const [unreadAlertCount, setUnreadAlertCount] = useState(0);
  const [openingEcommerceSite, setOpeningEcommerceSite] = useState(false);
  const [ecommerceSite, setEcommerceSite] = useState<{ site_url: string; enabled: boolean } | null>(null);
  const [showEcommerceActions, setShowEcommerceActions] = useState(false);
  const [trialBannerVisible, setTrialBannerVisible] = useState(false);
  const [showEcommerceStats, setShowEcommerceStats] = useState(false);
  const [ecommerceStats, setEcommerceStats] = useState<EcommerceStats | null>(null);
  const [ecommerceStatsLoading, setEcommerceStatsLoading] = useState(false);
  const [academyAvailable, setAcademyAvailable] = useState(false);
  const [restaurantServiceMode, setRestaurantServiceMode] = useState<RestaurantServiceMode>(isFastFood ? 'counter' : 'table');

  const refreshAcademyStatus = useCallback(async () => {
    try {
      const res = await academyApi.status();
      setAcademyAvailable(Boolean(res?.available));
    } catch {
      setAcademyAvailable(false);
    }
  }, []);

  const openStockmanAcademy = useCallback(() => {
    const webAppUrl = (Constants.expoConfig?.extra?.webAppUrl || 'https://app.stockman.pro').replace(/\/$/, '');
    void WebBrowser.openBrowserAsync(`${webAppUrl}/academy`);
  }, []);

  useEffect(() => {
    void refreshAcademyStatus();
    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'active') void refreshAcademyStatus();
    });
    return () => {
      appState.remove();
    };
  }, [refreshAcademyStatus, user?.user_id, user?.plan]);

  const refreshAlertCount = useCallback(async () => {
    if (!user?.user_id || !hasOperationalAccess || (isRestaurant && !isFastFood && !isTraiteur) || !hasPermission('stock', 'read')) {
      setUnreadAlertCount(0);
      return;
    }
    try {
      const result = await alertsApi.list(0, 1);
      setUnreadAlertCount(result?.unread || 0);
    } catch {
      setUnreadAlertCount(0);
    }
  }, [hasOperationalAccess, hasPermission, isFastFood, isRestaurant, isTraiteur, user?.user_id]);

  // Pastille de l'onglet E-com : nombre de commandes qui attendent un geste. Elle se recalcule à l'ouverture,
  // au retour dans l'application, à chaque notification reçue et après chaque chargement des commandes,
  // sans requête périodique ni notification supplémentaire.
  const [ecommerceActionCount, setEcommerceActionCount] = useState(0);
  const refreshEcommerceActionCount = useCallback(async () => {
    if (Platform.OS === 'web' || !user?.user_id || !hasOperationalAccess || !hasPermission('stock', 'read') || !isEcommerceWorkspaceAccount(user)) {
      setEcommerceActionCount(0);
      return;
    }
    try {
      const result = await ecommerceApi.getActionCount();
      setEcommerceActionCount(Math.max(0, Number(result?.count) || 0));
    } catch {
      // En cas d'échec, la dernière valeur connue reste affichée.
    }
  }, [hasOperationalAccess, hasPermission, user]);

  const refreshNotificationCounts = useCallback(() => {
    void refreshAlertCount();
    void refreshEcommerceActionCount();
  }, [refreshAlertCount, refreshEcommerceActionCount]);

  useNotifications(user?.user_id, refreshNotificationCounts);

  useEffect(() => {
    void refreshEcommerceActionCount();
    const ordersChanged = DeviceEventEmitter.addListener('ecommerce:orders-changed', refreshEcommerceActionCount);
    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'active') void refreshEcommerceActionCount();
    });
    return () => { ordersChanged.remove(); appState.remove(); };
  }, [refreshEcommerceActionCount]);

  useEffect(() => {
    let cancelled = false;
    let updatedLocally = false;
    const userId = user?.user_id || null;
    setUserSettings(null);
    setSettingsUserId(null);
    if (!userId) return () => { cancelled = true; };

    settingsApi.get().then((settings) => {
      if (cancelled || updatedLocally) return;
      setUserSettings(settings);
      setSettingsUserId(userId);
    }).catch(() => {
      if (cancelled || updatedLocally) return;
      setUserSettings(null);
      setSettingsUserId(userId);
    });

    const subscription = DeviceEventEmitter.addListener('settings:navigation-changed', (settings: UserSettings) => {
      if (settings.user_id !== userId) return;
      updatedLocally = true;
      setUserSettings(settings);
      setSettingsUserId(userId);
    });
    return () => { cancelled = true; subscription.remove(); };
  }, [user?.user_id]);

  const refreshEcommerceSite = useCallback(async () => {
    // L'état du site ne contrôle que le raccourci vers la vitrine publique.
    if (!user?.user_id || !hasOperationalAccess) {
      setEcommerceSite(null);
      return;
    }
    try {
      const site = await ecommerceApi.getSite();
      setEcommerceSite(site?.enabled ? { site_url: site.site_url, enabled: true } : null);
    } catch {
      setEcommerceSite(null);
    }
  }, [hasOperationalAccess, user?.user_id, user?.active_store_id, user?.subscribed_plan, user?.subscription_plan, user?.plan, user?.role, user?.is_demo]);

  useEffect(() => {
    refreshEcommerceSite();
  }, [refreshEcommerceSite]);

  useEffect(() => {
    refreshAlertCount();
  }, [refreshAlertCount]);

  useEffect(() => {
    Notifications.setBadgeCountAsync(unreadAlertCount).catch(() => null);
  }, [unreadAlertCount]);

  useEffect(() => {
    if (!isRestaurant || !user?.user_id) return;
    let cancelled = false;
    userFeaturesApi.get().then((f) => {
      if (cancelled) return;
      const mode = f?.restaurant_service_mode;
      if (mode === 'table' || mode === 'counter' || mode === 'hybrid') {
        setRestaurantServiceMode(mode);
      } else {
        setRestaurantServiceMode(isFastFood ? 'counter' : 'table');
      }
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [isRestaurant, isFastFood, user?.user_id, user?.active_store_id]);

  useEffect(() => {
    const sub1 = DeviceEventEmitter.addListener('alerts:changed', refreshAlertCount);
    const sub2 = DeviceEventEmitter.addListener('open:chat', () => setShowChat(true));
    const sub3 = DeviceEventEmitter.addListener('ecommerce:changed', refreshEcommerceSite);
    const sub4 = DeviceEventEmitter.addListener('restaurant:service-mode-changed', (mode: RestaurantServiceMode) => {
      if (mode === 'table' || mode === 'counter' || mode === 'hybrid') {
        setRestaurantServiceMode(mode);
      }
    });
    return () => { sub1.remove(); sub2.remove(); sub3.remove(); sub4.remove(); };
  }, [refreshAlertCount, refreshEcommerceSite]);

  const settingsReady = settingsUserId === user?.user_id;
  const modules = useMemo(() => settingsReady ? userSettings?.modules ?? {} : {}, [settingsReady, userSettings]);
  const billingOnly = isBillingAdmin && !hasOperationalAccess;

  const hideAlerts = modules.alerts === false || !hasPermission('stock', 'read');
  const hideStock = (isRestaurant && !isTraiteur) || modules.stock_management === false || !hasPermission('stock', 'read');
  const hideProductsTab = billingOnly || !hasPermission('stock', 'read') || (!isRestaurant && modules.stock_management === false);
  const hideAccounting = modules.accounting === false || !hasPermission('accounting', 'read');
  // Fournisseurs : module activé par l'admin Stockman (coupé par défaut), puis préférences et permissions du compte.
  const suppliersModuleOn = hasPlatformModule(user, 'suppliers');
  const hideSuppliers = isRestaurant || !suppliersModuleOn || modules.suppliers === false || !hasPermission('suppliers', 'read');
  const hideOrders = (isRestaurant && !isFastFood && !isTraiteur) || modules.orders === false || !hasPermission('stock', 'read');
  const hidePos = !hasPermission('pos', 'read');
  const hideCrm = modules.crm === false || !hasPermission('crm', 'read');
  const hideDashboard = !hasPermission('dashboard', 'read');
  const hasEnterprisePlan = (user?.effective_plan || user?.plan) === 'enterprise';
  const isStarterShopkeeper = usesStarterNavigation(user);
  const showRestaurantTab = isRestaurant && hasOperationalAccess && (isOrgAdmin || hasPermission('pos', 'read') || hasPermission('kitchen', 'read'));
  // Navigation restaurant pilotée par le mode de service (Zelty / L'Addition / Toast) :
  // - table    : [ Salle ] [ Résas ] [ Cuisine ] [ Caisse ] [ Gestion ]
  // - counter  : [ Comptoir ] [ Cuisine ] [ Carte ] [ Compta ] [ Gestion ]
  // - hybrid   : [ Salle ] [ Caisse ] [ Cuisine ] [ Carte ] [ Gestion ]
  const showRestoTablesTab = isRestaurant && hasOperationalAccess && !hidePos && restaurantServiceMode !== 'counter';
  const showRestoReservationsTab = isRestaurant && hasOperationalAccess && !hidePos && !isTraiteur && restaurantServiceMode === 'table';
  const showRestoKitchenTab = isRestaurant && hasOperationalAccess && hasPermission('kitchen', 'read');
  const showRestoCarteTab = isRestaurant && !hideProductsTab && (restaurantServiceMode === 'counter' || restaurantServiceMode === 'hybrid');
  const showRestoAccountingTab = isRestaurant && !hideAccounting && restaurantServiceMode === 'counter';
  const mobileEcommerceAccount = Platform.OS !== 'web' && isEcommerceWorkspaceAccount(user);
  const ecommerceTabBadge = mobileEcommerceAccount && ecommerceActionCount > 0 ? (ecommerceActionCount > 9 ? '9+' : ecommerceActionCount) : undefined;
  const compactHeader = width <= 400;
  const veryCompactHeader = width < 360;
  const compactTabBar = width <= 400;

  const productsTabTitle = isRestaurant
    ? 'Carte'
    : hasProduction
      ? t('tabs.production', 'Production')
      : t('tabs.products');
  const productsTabIcon = isRestaurant
    ? 'book-outline'
    : hasProduction
      ? 'flask-outline'
      : 'cube-outline';
  const renderTabLabel = (label: string) => ({ color }: { color: string }) => (
    <Text
      allowFontScaling={false}
      adjustsFontSizeToFit
      minimumFontScale={0.7}
      numberOfLines={1}
      style={{
        color,
        fontSize: compactTabBar ? 9 : 10,
        fontWeight: '600',
        lineHeight: compactTabBar ? 11 : 12,
        textAlign: 'center',
        includeFontPadding: false,
      }}
    >
      {label}
    </Text>
  );

  const segments = useSegments();
  const routeForDrawer = segments[segments.length - 1] || 'index';
  const drawerRouteRef = useRef<string | null>(null);
  useEffect(() => {
    // Hamburger effacé à chaque onglet : seul l'écran courant peut le remplir.
    if (drawerRouteRef.current !== null && drawerRouteRef.current !== routeForDrawer) {
      drawer.clearDrawer();
    }
    drawerRouteRef.current = routeForDrawer;
  }, [routeForDrawer, drawer]);
  const { openModal } = useGlobalSearchParams<{ openModal?: string }>();
  const lastSegment = segments[segments.length - 1];
  const currentRoute = !lastSegment || lastSegment === '(tabs)' ? 'index' : lastSegment as string;
  const restaurantScreenTitles: Record<string, string> = {
    tables: 'Salle',
    reservations: 'Réservations',
    kitchen: 'Cuisine',
    pos: restaurantServiceMode === 'counter' ? 'Comptoir' : 'Caisse',
    products: 'Carte',
    restaurant: 'Gestion',
    accounting: 'Compta',
    crm: 'Clients & Ardoises',
    alerts: 'Alertes ingrédients',
    settings: 'Paramètres',
    users: 'Équipe',
    subscription: 'Abonnement',
    index: 'Gestion',
  };
  const headerScreenTitle = isRestaurant ? (restaurantScreenTitles[currentRoute] || '') : '';
  // Première configuration du site : proposée une seule fois (état serveur partagé) dans E-com ou Paramètres.
  const canOfferEcommerceSetup = Platform.OS !== 'web' && isOrgAdmin && !user?.is_demo && user?.can_write_data !== false;
  const onEcommerceSetupScreen = currentRoute === 'settings' || currentRoute === 'ecommerce' || currentRoute === 'orders';
  const guideRunState = useGuideRunState();
  // Guide de démarrage : propriétaire d'un commerce (hors restaurant), sur l'application mobile.
  const canRunOnboardingGuide = Platform.OS !== 'web' && user?.role === 'shopkeeper' && !user?.is_demo && !user?.parent_user_id && !isRestaurant;
  // Onglets visibles, dans l'ordre de la barre : le guide met en surbrillance l'onglet à toucher.
  const visibleTabNames = ([
    ['index', !(isStarterShopkeeper || billingOnly || hideDashboard)],
    ['products', !hideProductsTab],
    ['pos', !hidePos],
    ['accounting', !hideAccounting],
    ['suppliers', !hideSuppliers],
    ['crm', !hideCrm],
    ['orders', !(isStarterShopkeeper || hideOrders || (!mobileEcommerceAccount && !ecommerceSite?.enabled))],
    ['restaurant', showRestaurantTab],
    ['ecommerce', isStarterShopkeeper && hasOperationalAccess && !hideOrders],
    ['settings', true],
    ['admin', !isStarterShopkeeper && isSuperAdmin],
  ] as [string, boolean][]).filter(([, visible]) => visible).map(([name]) => name);
  const tabBarHeight = (compactTabBar ? 74 : 72) + insets.bottom;
  const [showGuide, setShowGuide] = useState(false);
  const autoGuideHandledRef = useRef(false);
  const { isFirstVisit, isReady, markSeen } = useFirstVisit('navigation');

  useEffect(() => {
    if (!isReady || !isFirstVisit || autoGuideHandledRef.current) return;

    autoGuideHandledRef.current = true;
    markSeen();
    setShowGuide(true);
  }, [isFirstVisit, isReady, markSeen]);

  useEffect(() => {
    if (user && user.can_access_app === false) {
      const target = user.required_verification === 'email' ? '/(auth)/verify-email' : '/(auth)/verify-phone';
      router.replace(target as any);
      return;
    }
    if (user && billingOnly && currentRoute !== 'settings' && currentRoute !== 'subscription') {
      router.replace('/subscription');
      return;
    }
    // Module Fournisseurs coupé : un lien ou une notification ne doit pas rouvrir ses écrans.
    if (user && !suppliersModuleOn && (currentRoute === 'suppliers' || currentRoute === 'supplier-orders')) {
      router.replace((isStarterShopkeeper ? getStarterRoute(user, { modules, isRestaurant, restaurantServiceMode }) : '/(tabs)') as any);
      return;
    }
    if (user && isStarterShopkeeper) {
      if (!settingsReady) return;
      const target = getStarterNavigationRedirect(user, currentRoute, openModal, { modules, isRestaurant, restaurantServiceMode });
      if (target) router.replace(target as any);
      return;
    }
    if (user && hideDashboard && currentRoute === 'index') {
      const firstTab = !hidePos ? '/pos' : !hideStock ? '/products' : !hideAccounting ? '/accounting' : !hideSuppliers ? '/suppliers' : !hideCrm ? '/crm' : '/settings';
      router.replace(firstTab as any);
    }
  }, [billingOnly, hideDashboard, currentRoute, hidePos, hideStock, hideAccounting, hideSuppliers, hideCrm, isStarterShopkeeper, isRestaurant, modules, openModal, router, settingsReady, suppliersModuleOn, user]);

  useEffect(() => {
    let cancelled = false;
    if (!user?.is_demo || !user?.demo_session_id) {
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
  }, [user?.is_demo, user?.demo_session_id]);

  const [showAiModal, setShowAiModal] = useState(false);
  const [showHelpCenter, setShowHelpCenter] = useState(false);
  useEffect(() => {
    const subs = [
      DeviceEventEmitter.addListener('header:open-ai', () => setShowAiModal(true)),
      DeviceEventEmitter.addListener('header:open-help', () => setShowHelpCenter(true)),
      DeviceEventEmitter.addListener('header:open-guide', () => setShowGuide(true)),
      DeviceEventEmitter.addListener('header:open-academy', () => openStockmanAcademy()),
    ];
    return () => subs.forEach((sub) => sub.remove());
  }, []);
  const [showChat, setShowChat] = useState(false);
  const [guideOverride, setGuideOverride] = useState<{ title: string; steps: any[] } | null>(null);
  const [demoSessionInfo, setDemoSessionInfo] = useState<DemoSessionInfo | null>(null);
  const [showDemoLeadPrompt, setShowDemoLeadPrompt] = useState(false);
  const [demoLeadEmail, setDemoLeadEmail] = useState('');
  const [demoLeadError, setDemoLeadError] = useState<string | null>(null);
  const [demoLeadSaving, setDemoLeadSaving] = useState(false);
  const formatDemoExpiration = (value?: string | null) => {
    if (!value) return t('demo_lead.not_available');
    return new Intl.DateTimeFormat(i18n.resolvedLanguage || i18n.language || undefined, {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date(value));
  };

  const getGuideForRoute = () => {
    const routeName = (segments[segments.length - 1] || 'index') as string;

    switch (routeName) {
      case 'index': return isRestaurant ? GUIDES.restaurantDashboard : GUIDES.dashboard;
      case 'pos': return isRestaurant ? GUIDES.restaurantPos : (GUIDES.pos ?? GUIDES.sales);
      case 'products': return isRestaurant ? GUIDES.restaurantProducts : GUIDES.products;
      case 'locations': return GUIDES.locations;
      case 'accounting': return GUIDES.accounting;
      case 'suppliers': return GUIDES.suppliers;
      case 'crm': return GUIDES.crm;
      case 'orders': return mobileEcommerceAccount ? GUIDES.ecommerce : GUIDES.onlineOrders;
      case 'supplier-orders': return GUIDES.orders;
      case 'ecommerce': return GUIDES.ecommerce;
      case 'alerts': return GUIDES.alerts;
      case 'activity': return GUIDES.activity;
      case 'users': return GUIDES.users;
      case 'settings': return mobileEcommerceAccount ? GUIDES.mobileSettings : GUIDES.settings;
      case 'subscription': return GUIDES.subscription;
      case 'planner': return GUIDES.planner;
      case 'restaurant': return GUIDES.restaurantHub;
      case 'tables': return GUIDES.restaurantTables;
      case 'reservations': return GUIDES.restaurantReservations;
      case 'kitchen': return GUIDES.restaurantKitchen;
      default: return null;
    }
  };

  const activeGuide = guideOverride || getGuideForRoute();
  const currentGuide = getGuideForRoute();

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
    } catch (err: any) {
      setDemoLeadError(err?.message || t('demo_lead.save_error'));
    } finally {
      setDemoLeadSaving(false);
    }
  };

  const openEcommerceSite = async () => {
    if (openingEcommerceSite) return;
    setOpeningEcommerceSite(true);
    try {
      const site = await ecommerceApi.getSite();
      const publicUrl = publicShopUrl(site);
      if (site?.enabled && publicUrl) {
        await Linking.openURL(`${publicUrl}?preview=1`);
      }
    } catch (error: any) {
      Alert.alert(t('common.error'), error?.message || t('tabs_layout.impossible_d_ouvrir_le_site_e'));
    } finally {
      setOpeningEcommerceSite(false);
    }
  };

  const openEcommerceStats = async () => {
    setShowEcommerceActions(false);
    setShowEcommerceStats(true);
    setEcommerceStatsLoading(true);
    try {
      setEcommerceStats(await ecommerceApi.getStats());
    } catch (error: any) {
      setEcommerceStats(null);
      Alert.alert(t('common.error'), error?.message || t('tabs_layout.impossible_de_charger_les_statistiques_e'));
    } finally {
      setEcommerceStatsLoading(false);
    }
  };

  const openEcommerceSettings = (step?: string) => {
    setShowEcommerceActions(false);
    router.push({ pathname: '/(tabs)/settings', params: { section: 'storeEcommerce', ...(step ? { step } : {}) } } as any);
    setTimeout(() => DeviceEventEmitter.emit('settings:open-ecommerce', step), 250);
  };

  const openEcommerceOrders = () => {
    setShowEcommerceActions(false);
    router.push({ pathname: '/(tabs)/orders', params: { tab: 'web', source: 'ecommerce' } } as any);
  };

  const formatEcommerceAmount = (value: number, currency = 'XOF') => {
    try {
      return new Intl.NumberFormat(getActiveLocale(), { style: 'currency', currency, maximumFractionDigits: currency === 'XOF' ? 0 : 2 }).format(value || 0);
    } catch {
      return `${new Intl.NumberFormat(getActiveLocale()).format(value || 0)} ${currency}`;
    }
  };

  if (isStarterShopkeeper && !settingsReady) {
    return <ActivityIndicator size="large" color={colors.primary} style={{ flex: 1, backgroundColor: colors.bgDark }} />;
  }

  return (
    <GuideProvider userId={user?.user_id} canRun={canRunOnboardingGuide} currentRoute={currentRoute}>
    <>
      <TrialBanner onVisibleChange={setTrialBannerVisible} />
      <SyncWarningBanner />
      <KeyboardAwareModal
        visible={showEcommerceActions}
        onClose={() => setShowEcommerceActions(false)}
        backgroundColor={colors.card}
        borderColor={colors.border}
        align="center"
      >
        <View style={{ gap: 12 }}>
          <View>
            <Text style={{ color: colors.text, fontSize: 20, fontWeight: '800' }}>{t('tabs_layout.e_com')}</Text>
            <Text style={{ color: colors.textMuted, marginTop: 4 }}>{t('tabs_layout.gerez_votre_site_vos_statistiques_et')}</Text>
          </View>
          {[
            { label: 'Boutique prête à vendre', icon: 'checkmark-circle-outline', action: () => openEcommerceSettings() },
            { label: t('tabs_layout.commandes_en_ligne'), icon: 'receipt-outline', action: openEcommerceOrders },
            { label: 'Promotions', icon: 'pricetag-outline', action: () => openEcommerceSettings('promotions') },
            { label: 'Marketing', icon: 'megaphone-outline', action: () => openEcommerceSettings('marketing') },
            { label: t('tabs_layout.voir_les_statistiques_e_com'), icon: 'stats-chart-outline', action: openEcommerceStats },
            { label: t('tabs_layout.voir_le_site'), icon: 'globe-outline', action: () => { setShowEcommerceActions(false); openEcommerceSite(); } },
            { label: t('tabs_layout.parametres_e_com'), icon: 'settings-outline', action: () => openEcommerceSettings() },
          ].map((item) => (
            <TouchableOpacity
              key={item.label}
              onPress={item.action}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.glass, borderRadius: 18, padding: 14 }}
            >
              <Ionicons name={item.icon as any} size={22} color={colors.primary} />
              <Text style={{ flex: 1, color: colors.text, fontWeight: '800' }}>{item.label}</Text>
              <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
            </TouchableOpacity>
          ))}
        </View>
      </KeyboardAwareModal>
      <KeyboardAwareModal
        visible={showEcommerceStats}
        onClose={() => setShowEcommerceStats(false)}
        backgroundColor={colors.card}
        borderColor={colors.border}
        align="center"
      >
        <View style={{ gap: 14 }}>
          <View style={{ flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 }}>
            <View style={{ flex: 1 }}>
              <Text style={{ color: colors.text, fontSize: 20, fontWeight: '800' }}>{t('tabs_layout.statistiques_e_com')}</Text>
              <Text style={{ color: colors.textMuted, marginTop: 4 }}>{t('tabs_layout.donnees_des_30_derniers_jours_hors')}</Text>
            </View>
            <TouchableOpacity
              onPress={() => setShowEcommerceStats(false)}
              accessibilityRole="button"
              accessibilityLabel={t('tabs_layout.fermer_les_statistiques_e_com')}
              style={{
                width: 40,
                height: 40,
                borderRadius: 20,
                alignItems: 'center',
                justifyContent: 'center',
                borderWidth: 1,
                borderColor: colors.border,
                backgroundColor: colors.glass,
              }}
            >
              <Ionicons name="close" size={20} color={colors.text} />
            </TouchableOpacity>
          </View>
          {ecommerceStatsLoading ? (
            <Text style={{ color: colors.textMuted, textAlign: 'center', paddingVertical: 24 }}>{t('tabs_layout.chargement_des_statistiques')}</Text>
          ) : ecommerceStats ? (
            <>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
                {[
                  ['Visites', ecommerceStats.visits_30d],
                  ['Visiteurs uniques', ecommerceStats.unique_visitors_30d],
                  ['Ajouts panier', ecommerceStats.add_to_cart_30d],
                  ['Commandes', ecommerceStats.orders_30d],
                  [t('tabs_layout.produits_en_panier'), ecommerceStats.products_in_cart_30d],
                  ['Conversion', ecommerceStats.conversion_rate_30d == null ? '—' : `${ecommerceStats.conversion_rate_30d}%`],
                ].map(([label, value]) => (
                  <View key={label} style={{ width: '48%', borderWidth: 1, borderColor: colors.border, backgroundColor: colors.glass, borderRadius: 16, padding: 12 }}>
                    <Text style={{ color: colors.textMuted, fontSize: 11, fontWeight: '700', textTransform: 'uppercase' }}>{label}</Text>
                    <Text style={{ color: colors.text, fontSize: 20, fontWeight: '800', marginTop: 6 }}>{String(value)}</Text>
                  </View>
                ))}
              </View>
              <View style={{ borderWidth: 1, borderColor: colors.border, backgroundColor: colors.glass, borderRadius: 16, padding: 14 }}>
                <Text style={{ color: colors.textMuted, fontSize: 11, fontWeight: '700', textTransform: 'uppercase' }}>{t('tabs_layout.chiffre_d_affaires_e_com')}</Text>
                <Text style={{ color: colors.text, fontSize: 22, fontWeight: '800', marginTop: 6 }}>{formatEcommerceAmount(ecommerceStats.ordered_amount_30d ?? ecommerceStats.revenue_30d, ecommerceStats.site?.currency || 'XOF')}</Text>
                <Text style={{ color: colors.textMuted, marginTop: 4 }}>{t('tabs_layout.panier_moyen')} {ecommerceStats.average_order_30d == null ? '— (pas encore de commande mesurée)' : formatEcommerceAmount(ecommerceStats.average_order_30d, ecommerceStats.site?.currency || 'XOF')}</Text>
              </View>
              <View style={{ borderWidth: 1, borderColor: colors.border, backgroundColor: colors.glass, borderRadius: 16, padding: 14 }}>
                <Text style={{ color: colors.text, fontWeight: '800', marginBottom: 8 }}>{t('tabs_layout.produits_les_plus_ajoutes_au_panier')}</Text>
                {ecommerceStats.top_cart_products.length ? ecommerceStats.top_cart_products.map((item) => (
                  <View key={item.product_id} style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 10, paddingVertical: 6 }}>
                    <Text style={{ flex: 1, color: colors.textMuted }} numberOfLines={1}>{item.name}</Text>
                    <Text style={{ color: colors.text, fontWeight: '800' }}>{Number(item.quantity).toLocaleString(getActiveLocale())}</Text>
                  </View>
                )) : <Text style={{ color: colors.textMuted }}>{t('tabs_layout.aucun_ajout_au_panier_sur_la')}</Text>}
              </View>
              <View style={{ borderWidth: 1, borderColor: colors.border, backgroundColor: colors.glass, borderRadius: 16, padding: 14 }}>
                <Text style={{ color: colors.text, fontWeight: '800', marginBottom: 8 }}>{t('tabs_layout.produits_les_plus_commandes')}</Text>
                {ecommerceStats.top_ordered_products.length ? ecommerceStats.top_ordered_products.map((item) => (
                  <View key={item.product_id} style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 10, paddingVertical: 6 }}>
                    <Text style={{ flex: 1, color: colors.textMuted }} numberOfLines={1}>{item.name}</Text>
                    <Text style={{ color: colors.text, fontWeight: '800' }}>{Number(item.quantity).toLocaleString(getActiveLocale())}</Text>
                  </View>
                )) : <Text style={{ color: colors.textMuted }}>{t('tabs_layout.aucune_commande_sur_la_periode')}</Text>}
              </View>
            </>
          ) : (
            <Text style={{ color: colors.danger, textAlign: 'center', paddingVertical: 24 }}>{t('tabs_layout.impossible_de_charger_les_statistiques_e')}</Text>
          )}
          <TouchableOpacity
            onPress={() => setShowEcommerceStats(false)}
            accessibilityRole="button"
            style={{
              marginTop: 4,
              minHeight: 48,
              borderRadius: 16,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: colors.primary,
              paddingHorizontal: 16,
            }}
          >
            <Text style={{ color: '#FFFFFF', fontSize: 15, fontWeight: '800' }}>{t('tabs_layout.fermer')}</Text>
          </TouchableOpacity>
        </View>
      </KeyboardAwareModal>
      <Tabs
        initialRouteName={isStarterShopkeeper ? getStarterRoute(user, { modules, isRestaurant, restaurantServiceMode }).split('/').pop() : undefined}
        backBehavior={isStarterShopkeeper ? 'initialRoute' : undefined}
        detachInactiveScreens={false}
        screenOptions={{
          headerShown: true,
          headerStatusBarHeight: trialBannerVisible ? 0 : undefined,
          headerStyle: {
            backgroundColor: colors.bgDark,
            borderBottomWidth: 1,
            borderBottomColor: colors.glassBorder,
            shadowOpacity: 0,
            elevation: 0,
          },
          headerTitle: headerScreenTitle,
          headerTitleAlign: 'left',
          headerTitleStyle: {
            color: colors.text,
            fontWeight: '700',
          },
          headerLeft: () => currentRoute !== 'settings' && drawer.items.length > 0 ? (
            <TouchableOpacity onPress={drawer.open} style={{ marginLeft: compactHeader ? 8 : 16, padding: compactHeader ? 3 : 4 }}>
              <Ionicons name="menu-outline" size={compactHeader ? 24 : 26} color={colors.text} />
            </TouchableOpacity>
          ) : undefined,
          headerRight: () => (
            <View style={{ flexDirection: 'row', alignItems: 'center', marginRight: compactHeader ? 8 : 16, gap: compactHeader ? 6 : 12, maxWidth: width - (compactHeader ? 62 : 88) }}>
              {!isRestaurant && hasOperationalAccess && !(isStarterShopkeeper && Platform.OS !== 'web') && ecommerceSite?.enabled && (
                <TouchableOpacity
                  onPress={() => setShowEcommerceActions(true)}
                  disabled={openingEcommerceSite}
                  style={{
                    padding: compactHeader ? 3 : 4,
                    borderRadius: 999,
                    backgroundColor: isDark ? 'rgba(59, 130, 246, 0.16)' : 'rgba(37, 99, 235, 0.1)',
                    borderWidth: 1,
                    borderColor: isDark ? 'rgba(96, 165, 250, 0.28)' : 'rgba(37, 99, 235, 0.2)',
                    opacity: openingEcommerceSite ? 0.6 : 1,
                  }}
                >
                  <Ionicons name="storefront-outline" size={compactHeader ? 21 : 23} color={colors.primary} />
                </TouchableOpacity>
              )}
              {hasOperationalAccess && (
                <TouchableOpacity onPress={() => router.push('/(tabs)/alerts' as any)} style={{ padding: compactHeader ? 3 : 4, position: 'relative' }}>
                  <Ionicons name="notifications-outline" size={compactHeader ? 22 : 24} color={colors.text} />
                  {unreadAlertCount > 0 && (
                    <View
                      style={{
                        position: 'absolute',
                        top: -2,
                        right: -6,
                        minWidth: 18,
                        height: 18,
                        borderRadius: 9,
                        backgroundColor: colors.danger,
                        alignItems: 'center',
                        justifyContent: 'center',
                        paddingHorizontal: 4,
                        borderWidth: 1.5,
                        borderColor: colors.bgDark,
                      }}
                    >
                      <Text style={{ color: '#FFFFFF', fontSize: 10, fontWeight: '800' }}>
                        {unreadAlertCount > 99 ? '99+' : unreadAlertCount}
                      </Text>
                    </View>
                  )}
                </TouchableOpacity>
              )}
              {currentRoute === 'index' && hasEnterprisePlan && (
                <TouchableOpacity
                  onPress={() => router.push('/(tabs)/planner' as any)}
                  style={{
                    padding: 6,
                    borderRadius: 999,
                    backgroundColor: isDark ? 'rgba(16, 185, 129, 0.16)' : 'rgba(5, 150, 105, 0.12)',
                    borderWidth: 1,
                    borderColor: isDark ? 'rgba(16, 185, 129, 0.28)' : 'rgba(5, 150, 105, 0.22)',
                  }}
                >
                  <Ionicons name="alarm-outline" size={22} color={colors.primary} />
                </TouchableOpacity>
              )}
              {/* Starter n'a pas d'Accueil : ses deux boutons utiles (messages de l'admin, thème) passent dans l'en-tête. */}
              {isStarterShopkeeper && <AdminMessagesButton compact={compactHeader} />}
              {isStarterShopkeeper && !isRestaurant && (
                <TouchableOpacity
                  accessibilityRole="button"
                  accessibilityLabel={t('settings.dark_mode')}
                  onPress={() => void setTheme(isDark ? 'light' : 'dark')}
                  style={{ padding: compactHeader ? 3 : 4 }}
                >
                  <Ionicons name={isDark ? 'sunny-outline' : 'moon-outline'} size={compactHeader ? 22 : 24} color={colors.text} />
                </TouchableOpacity>
              )}
              {!isRestaurant && academyAvailable && (
                <TouchableOpacity
                  accessibilityRole="button"
                  accessibilityLabel="Stockman Academy"
                  onPress={openStockmanAcademy}
                  style={{
                    padding: compactHeader ? 3 : 4,
                    borderRadius: 999,
                    backgroundColor: isDark ? 'rgba(16, 185, 129, 0.16)' : 'rgba(5, 150, 105, 0.12)',
                    borderWidth: 1,
                    borderColor: isDark ? 'rgba(16, 185, 129, 0.28)' : 'rgba(5, 150, 105, 0.24)',
                  }}
                >
                  <Ionicons name="school-outline" size={compactHeader ? 20 : 22} color={colors.success} />
                </TouchableOpacity>
              )}
              {!isRestaurant && (
              <TouchableOpacity onPress={() => setShowAiModal(true)} style={{ padding: compactHeader ? 3 : 4 }}>
                <Ionicons name="sparkles-outline" size={compactHeader ? 22 : 24} color={colors.primary} />
              </TouchableOpacity>
              )}
              {!isRestaurant && (
              <TouchableOpacity onPress={() => setShowHelpCenter(true)} style={{ padding: compactHeader ? 3 : 4 }}>
                <Ionicons name="book-outline" size={compactHeader ? 22 : 24} color={colors.text} />
              </TouchableOpacity>
              )}
              {!isRestaurant && currentGuide && (
                <TouchableOpacity onPress={() => setShowGuide(true)} style={{ padding: compactHeader ? 3 : 4 }}>
                  <Ionicons name="help-circle-outline" size={compactHeader ? 22 : 24} color={colors.text} />
                </TouchableOpacity>
              )}
              {hasOperationalAccess && <StoreSelector compact={compactHeader} />}
            </View>
          ),
          tabBarStyle: {
            backgroundColor: isDark ? 'rgba(15, 12, 41, 0.95)' : '#FFFFFF',
            borderTopColor: colors.glassBorder,
            borderTopWidth: 1,
            height: (compactTabBar ? 74 : 72) + insets.bottom,
            paddingBottom: insets.bottom + (compactTabBar ? 7 : 8),
            paddingTop: compactTabBar ? 6 : 8,
          },
          tabBarActiveTintColor: colors.primary,
          tabBarInactiveTintColor: colors.textMuted,
          tabBarShowLabel: true,
          tabBarLabelStyle: {
            fontSize: compactTabBar ? 9 : 10,
            fontWeight: '600',
            lineHeight: compactTabBar ? 11 : 12,
          },
          tabBarIconStyle: {
            marginBottom: compactTabBar ? -2 : 0,
          },
          tabBarLabelPosition: 'below-icon',
          tabBarItemStyle: {
            paddingHorizontal: compactTabBar ? 0 : 2,
          },
        }}
      >
        {(() => {
          const accountingLabel = isRestaurant ? 'Compta' : t('tabs.accounting');
          const screens: Record<string, React.ReactElement> = {
            index: (
              <Tabs.Screen
                key="index"
                name="index"
                options={{
                  title: t('tabs.home'),
                  tabBarLabel: renderTabLabel(t('tabs.home')),
                  href: (isRestaurant || isStarterShopkeeper || billingOnly || hideDashboard) ? null : '/',
                  tabBarIcon: ({ color, size }) => (
                    <Ionicons name="grid-outline" size={size} color={color} />
                  ),
                }}
              />
            ),
            products: (
              <Tabs.Screen
                key="products"
                name="products"
                options={{
                  title: productsTabTitle,
                  tabBarLabel: renderTabLabel(productsTabTitle),
                  href: (isRestaurant ? (showRestoCarteTab ? '/products' : null) : (hideProductsTab ? null : '/products')),
                  tabBarIcon: ({ color, size }) => (
                    <Ionicons name={productsTabIcon as any} size={size} color={color} />
                  ),
                }}
              />
            ),
            pos: (
              <Tabs.Screen
                key="pos"
                name="pos"
                options={{
                  title: isRestaurant && restaurantServiceMode === 'counter' ? 'Comptoir' : t('tabs.pos'),
                  tabBarLabel: renderTabLabel(isRestaurant && restaurantServiceMode === 'counter' ? 'Comptoir' : t('tabs.pos')),
                  href: hidePos ? null : '/pos',
                  tabBarIcon: ({ color, size }) => (
                    <Ionicons name={isRestaurant ? (restaurantServiceMode === 'counter' ? 'fast-food-outline' : 'receipt-outline') : 'calculator-outline'} size={size} color={color} />
                  ),
                }}
              />
            ),
            accounting: (
              <Tabs.Screen
                key="accounting"
                name="accounting"
                options={{
                  title: accountingLabel,
                  tabBarLabel: renderTabLabel(accountingLabel),
                  href: (isRestaurant ? (showRestoAccountingTab ? '/accounting' : null) : (hideAccounting ? null : '/accounting')),
                  tabBarIcon: ({ color, size }) => (
                    <Ionicons name="bar-chart-outline" size={size} color={color} />
                  ),
                }}
              />
            ),
            suppliers: (
              <Tabs.Screen
                key="suppliers"
                name="suppliers"
                options={{
                  title: t('tabs.suppliers'),
                  tabBarLabel: renderTabLabel(t('tabs.suppliers')),
                  href: hideSuppliers ? null : '/suppliers',
                  tabBarIcon: ({ color, size }) => (
                    <Ionicons name="people-outline" size={size} color={color} />
                  ),
                }}
              />
            ),
            crm: (
              <Tabs.Screen
                key="crm"
                name="crm"
                options={{
                  title: t('tabs.crm'),
                  tabBarLabel: renderTabLabel(t('tabs.crm')),
                  href: (isRestaurant || hideCrm) ? null : '/crm',
                  tabBarIcon: ({ color, size }) => (
                    <Ionicons name="person-add-outline" size={size} color={color} />
                  ),
                }}
              />
            ),
            orders: (
              <Tabs.Screen
                key="orders"
                name="orders"
                options={{
                  title: mobileEcommerceAccount ? 'E-com' : t('tabs.orders'),
                  tabBarLabel: renderTabLabel(mobileEcommerceAccount ? 'E-com' : t('tabs.orders')),
                  href: (isRestaurant || isStarterShopkeeper || hideOrders || (!mobileEcommerceAccount && !ecommerceSite?.enabled)) ? null : '/orders',
                  tabBarBadge: ecommerceTabBadge,
                  tabBarIcon: ({ color, size }) => (
                    <Ionicons name="receipt-outline" size={size} color={color} />
                  ),
                }}
              />
            ),
            restaurant: (
              <Tabs.Screen
                key="restaurant"
                name="restaurant"
                options={{
                  title: 'Gestion',
                  tabBarLabel: renderTabLabel('Gestion'),
                  href: showRestaurantTab ? '/restaurant' : null,
                  tabBarIcon: ({ color, size }) => (
                    <Ionicons name="apps-outline" size={size} color={color} />
                  ),
                }}
              />
            ),
            alerts: (
              <Tabs.Screen key="alerts" name="alerts" options={{ title: t('tabs.alerts'), href: null }} />
            ),
            ecommerce: (
              <Tabs.Screen
                key="ecommerce"
                name="ecommerce"
                options={{
                  title: t('tabs_layout.e_com'),
                  tabBarLabel: renderTabLabel('E-com'),
                  href: (!isRestaurant && isStarterShopkeeper && mobileEcommerceAccount && hasOperationalAccess && !hideOrders) ? '/ecommerce' : null,
                  tabBarBadge: ecommerceTabBadge,
                  tabBarIcon: ({ color, size }) => (
                    <Ionicons name="storefront-outline" size={size} color={color} />
                  ),
                }}
              />
            ),
            settings: (
              <Tabs.Screen
                key="settings"
                name="settings"
                options={{
                  title: t('tabs.settings'),
                  tabBarLabel: renderTabLabel(t('tabs.settings')),
                  href: isRestaurant ? null : '/settings',
                  tabBarIcon: ({ color, size }) => (
                    <Ionicons name="settings-outline" size={size} color={color} />
                  ),
                }}
              />
            ),
            users: <Tabs.Screen key="users" name="users" options={{ title: t('tabs.users'), href: null }} />,
            activity: <Tabs.Screen key="activity" name="activity" options={{ title: t('tabs.activity'), href: null }} />,
            admin: (
              <Tabs.Screen
                key="admin"
                name="admin"
                options={{
                  title: t('tabs.admin'),
                  tabBarLabel: renderTabLabel(t('tabs.admin')),
                  href: (isStarterShopkeeper ? null : (isSuperAdmin ? '/(admin)' : null)) as any,
                  tabBarIcon: ({ color, size }) => (
                    <Ionicons name="shield-checkmark-outline" size={size} color={color} />
                  ),
                }}
              />
            ),
            subscription: <Tabs.Screen key="subscription" name="subscription" options={{ title: t('tabs.subscription'), href: null }} />,
            enterprise: <Tabs.Screen key="enterprise" name="enterprise" options={{ title: t('tabs_layout.enterprise'), href: null }} />,
            planner: <Tabs.Screen key="planner" name="planner" options={{ title: t('planner.title'), href: null }} />,
            'supplier-orders': <Tabs.Screen key="supplier-orders" name="supplier-orders" options={{ title: t('orders.supplier_title', 'Commandes fournisseurs'), href: null }} />,
            locations: <Tabs.Screen key="locations" name="locations" options={{ title: t('tabs.locations', 'Emplacements'), href: null }} />,
            tables: (
              <Tabs.Screen
                key="tables"
                name="tables"
                options={{
                  title: 'Salle',
                  tabBarLabel: renderTabLabel('Salle'),
                  href: showRestoTablesTab ? '/tables' : null,
                  tabBarIcon: ({ color, size }) => (
                    <Ionicons name="restaurant-outline" size={size} color={color} />
                  ),
                }}
              />
            ),
            reservations: (
              <Tabs.Screen
                key="reservations"
                name="reservations"
                options={{
                  title: 'Résas',
                  tabBarLabel: renderTabLabel('Résas'),
                  href: showRestoReservationsTab ? '/reservations' : null,
                  tabBarIcon: ({ color, size }) => (
                    <Ionicons name="calendar-outline" size={size} color={color} />
                  ),
                }}
              />
            ),
            kitchen: (
              <Tabs.Screen
                key="kitchen"
                name="kitchen"
                options={{
                  title: 'Cuisine',
                  tabBarLabel: renderTabLabel('Cuisine'),
                  href: showRestoKitchenTab ? '/kitchen' : null,
                  tabBarIcon: ({ color, size }) => (
                    <Ionicons name="flame-outline" size={size} color={color} />
                  ),
                }}
              />
            ),
          };

          const allKeys = Object.keys(screens);
          const primaryOrder = isRestaurant
            ? restaurantServiceMode === 'counter'
              ? ['pos', 'kitchen', 'products', 'accounting', 'restaurant']
              : restaurantServiceMode === 'hybrid'
                ? ['tables', 'pos', 'kitchen', 'products', 'restaurant']
                : ['tables', 'reservations', 'kitchen', 'pos', 'restaurant']
            : allKeys;
          const orderedKeys = [...primaryOrder, ...allKeys.filter((k) => !primaryOrder.includes(k))];
          return orderedKeys.map((k) => screens[k]);
        })()}
      </Tabs>

      {/* Les messages de l'administrateur s'affichent d'abord en fenêtre, jamais pendant le guide de démarrage.
          La clé recrée la fenêtre à chaque changement de compte : rien ne reste du compte précédent. */}
      <AdminMessagePopup key={user?.user_id || 'signed-out'} enabled={Boolean(user?.user_id) && guideRunState === 'idle'} />

      <EcommerceSetupInvitation
        key={`${user?.user_id}:${user?.active_store_id || ''}`}
        active={canOfferEcommerceSetup && onEcommerceSetupScreen && guideRunState === 'idle'}
        bottomOffset={(compactTabBar ? 74 : 72) + insets.bottom + 12}
        onConfigure={() => {
          // Le paramètre couvre un écran Paramètres pas encore monté, l'événement un écran déjà ouvert.
          router.push({ pathname: '/(tabs)/settings', params: { section: 'storeEcommerce' } } as any);
          setTimeout(() => DeviceEventEmitter.emit('settings:open-ecommerce'), 250);
        }}
      />

      {
        activeGuide && (
          <ScreenGuide
            visible={showGuide}
            onClose={() => { setShowGuide(false); markSeen(); setGuideOverride(null); }}
            title={activeGuide.title}
            steps={activeGuide.steps}
          />
        )
      }

      {showAiModal && (
        <AiSupportModal
          visible={showAiModal}
          onClose={() => setShowAiModal(false)}
          onOpenHelpCenter={() => setShowHelpCenter(true)}
          onOpenScreenGuide={() => { setGuideOverride(null); setShowGuide(true); }}
        />
      )}

      <ChatModal
        visible={showChat}
        onClose={() => setShowChat(false)}
      />

      <HelpCenter
        visible={showHelpCenter}
        onClose={() => setShowHelpCenter(false)}
        userRole="shopkeeper"
        isRestaurant={isRestaurant}
        hasEnterprisePlan={hasEnterprisePlan}
        onLaunchGuide={(guideKey) => {
          const guide = GUIDES[mobileEcommerceAccount && guideKey === 'settings' ? 'mobileSettings' : guideKey];
          if (guide) {
            setGuideOverride(guide);
            setShowGuide(true);
          }
        }}
      />
      {showDemoLeadPrompt && <KeyboardAwareModal
        visible={showDemoLeadPrompt}
        onClose={() => setShowDemoLeadPrompt(false)}
        backgroundColor={colors.card}
        borderColor={colors.glassBorder}
        maxHeightRatio={0.82}
        align="center"
      >
          <View style={{
            overflow: 'hidden',
            marginHorizontal: -20,
            marginVertical: -18,
          }}>
            <View style={{
              paddingHorizontal: 20,
              paddingVertical: 18,
              borderBottomWidth: 1,
              borderBottomColor: colors.glassBorder,
              backgroundColor: colors.glass,
            }}>
              <Text style={{ color: colors.primary, fontSize: 11, fontWeight: '900', textTransform: 'uppercase', letterSpacing: 2 }}>
                {t('demo_lead.badge')}
              </Text>
              <Text style={{ color: colors.text, fontSize: 24, fontWeight: '900', marginTop: 8 }}>
                {t('demo_lead.title')}
              </Text>
            </View>
            <View style={{ padding: 20, gap: 16 }}>
              <Text style={{ color: colors.textSecondary, fontSize: 14, lineHeight: 22 }}>
                {t('demo_lead.description_mobile')}
              </Text>
              <View style={{
                borderRadius: 20,
                borderWidth: 1,
                borderColor: colors.glassBorder,
                backgroundColor: colors.glass,
                paddingHorizontal: 16,
                paddingVertical: 14,
              }}>
                <Text style={{ color: colors.text, fontWeight: '700' }}>
                  {demoSessionInfo?.label || t('demo_lead.default_label')}
                </Text>
                <Text style={{ color: colors.textSecondary, marginTop: 4 }}>
                  {t('demo_lead.expires_at', { value: formatDemoExpiration(demoSessionInfo?.expires_at) })}
                </Text>
              </View>
              <View style={{ gap: 8 }}>
                <Text style={{ color: colors.textMuted, fontSize: 11, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 1.2 }}>
                  {t('demo_lead.contact_label')}
                </Text>
                <TextInput
                  value={demoLeadEmail}
                  onChangeText={setDemoLeadEmail}
                  placeholder={t('demo_lead.contact_placeholder')}
                  placeholderTextColor={colors.textMuted}
                  autoCapitalize="none"
                  keyboardType="email-address"
                  autoComplete="email"
                  style={{
                    borderRadius: 18,
                    borderWidth: 1,
                    borderColor: colors.glassBorder,
                    backgroundColor: colors.bgDark,
                    color: colors.text,
                    paddingHorizontal: 16,
                    paddingVertical: 14,
                    fontSize: 15,
                  }}
                />
              </View>
              {demoLeadError ? (
                <Text style={{ color: colors.danger, fontSize: 13 }}>{demoLeadError}</Text>
              ) : null}
              <View style={{ flexDirection: 'row', gap: 12 }}>
                <TouchableOpacity
                  onPress={() => setShowDemoLeadPrompt(false)}
                  style={{
                    flex: 1,
                    borderRadius: 18,
                    borderWidth: 1,
                    borderColor: colors.glassBorder,
                    backgroundColor: colors.glass,
                    paddingVertical: 14,
                    alignItems: 'center',
                  }}
                >
                  <Text style={{ color: colors.text, fontWeight: '800' }}>{t('demo_lead.later')}</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={handleSaveDemoLead}
                  disabled={demoLeadSaving}
                  style={{
                    flex: 1,
                    borderRadius: 18,
                    backgroundColor: colors.primary,
                    paddingVertical: 14,
                    alignItems: 'center',
                    opacity: demoLeadSaving ? 0.65 : 1,
                  }}
                >
                  <Text style={{ color: '#fff', fontWeight: '800' }}>
                    {demoLeadSaving ? t('demo_lead.saving') : t('demo_lead.save')}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
      </KeyboardAwareModal>}

      <DrawerMenu
        visible={drawer.isOpen}
        onClose={drawer.close}
        items={drawer.items}
        title={drawer.title}
      />
      <GuideTabTargets names={visibleTabNames} height={tabBarHeight} bottomInset={insets.bottom} />
      <GuideHost id="root" />
    </>
    </GuideProvider>
  );
}

// Position des onglets de la barre du bas, calculée à partir des onglets visibles (ils se partagent la largeur).
function GuideTabTargets({ names, height, bottomInset }: { names: string[]; height: number; bottomInset: number }) {
  const guide = useGuide();
  const { width } = useWindowDimensions();
  const running = Boolean(guide?.running);
  const setStaticTarget = guide?.setStaticTarget;
  const key = names.join(',');

  useEffect(() => {
    if (!running || !setStaticTarget) return;
    const itemWidth = width / Math.max(1, names.length);
    // y négatif : position mesurée depuis le bas de l'écran, là où se trouve la barre d'onglets.
    names.forEach((name, index) => setStaticTarget(`tab.${name}`, {
      x: index * itemWidth, y: -height, width: itemWidth, height: height - bottomInset,
    }));
    // Barre entière, présentée au début du guide.
    setStaticTarget('tab.bar', { x: 0, y: -height, width, height: height - bottomInset });
    return () => {
      names.forEach((name) => setStaticTarget(`tab.${name}`, null));
      setStaticTarget('tab.bar', null);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bottomInset, height, key, running, setStaticTarget, width]);

  return null;
}

export default function TabLayout() {
  return (
    <DrawerProvider>
      <TabLayoutInner />
    </DrawerProvider>
  );
}
