import { getActiveLocale } from '../../utils/activeLocale';
﻿import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  RefreshControl,
  ActivityIndicator,
  TouchableOpacity,
  TextInput,
  Modal,
  Alert,
  Share,
  Image,
  Linking,
  Platform,
  useWindowDimensions,
  LayoutAnimation,
  UIManager,
  DeviceEventEmitter,
  InteractionManager,
} from 'react-native';
import SharedKpiCard from '../../components/ui/KpiCard';
import Skeleton from '../../components/Skeleton';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import React, { useState, useCallback, useRef, useEffect } from 'react';
import { useTabReselect } from '../../hooks/useTabReselect';
import * as Print from 'expo-print';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { LineChart, PieChart, BarChart } from 'react-native-chart-kit';
import DashboardSettingsModal from '../../components/DashboardSettingsModal';
import AnimatedCounter from '../../components/AnimatedCounter';
import PeriodSelector, { Period } from '../../components/PeriodSelector'; // Assuming this component exists or reusing logic
import { useAuth } from '../../contexts/AuthContext';
import { useNetwork } from '../../hooks/useNetwork';
import { cache, KEYS } from '../../services/cache';
import { createScreenRefresh } from '../../utils/screenRefresh';
import {
  dashboard as dashboardApi,
  statistics as statisticsApi,
  stock as stockApi,
  settings as settingsApi,
  inventory,
  ai as aiApi,
  DashboardData,
  Sale,
  StatisticsData,
  StockMovement,
  InventoryTask,
  UserSettings,
  UserNotification,
  API_URL,
  getToken,
  userNotifications,
} from '../../services/api';
import { Spacing, BorderRadius, FontSize } from '../../constants/theme';
import { useTheme } from '../../contexts/ThemeContext';
import ScreenGuide from '../../components/ScreenGuide';
import { GUIDES } from '../../constants/guides';
import { useFirstVisit } from '../../hooks/useFirstVisit';
import { useDailyTip } from '../../hooks/useDailyTip';
import TipCard from '../../components/TipCard';
import WebsiteImportBanner from '../../components/WebsiteImportBanner';
import ForecastCard from '../../components/ForecastCard';
import SmartRemindersCard from '../../components/SmartRemindersCard';
import AiDailySummary from '../../components/AiDailySummary';
import { formatCurrency as globalFormatCurrency, getCurrencySymbol } from '../../utils/format';
import KpiInfoButton from '../../components/KpiInfoButton';
import { useDrawer } from '../../contexts/DrawerContext';
import AccountSwitcherModal from '../../components/AccountSwitcherModal';
import SaleDetailModal from '../../components/SaleDetailModal';
import type { DrawerItem } from '../../components/DrawerMenu';
import KeyboardAwareModal from '../../components/KeyboardAwareModal';
import { isStarterShopkeeper } from '../../utils/accountRouting';
import { ADMIN_MESSAGES_CHANGED_EVENT } from '../../components/AdminMessagesButton';
import AdminMessageLinkButton from '../../components/AdminMessageLinkButton';

import { hasPlatformModule } from '../../utils/access';
import KeyboardOverlay from '../../components/KeyboardOverlay';

// screenWidth is now read via useWindowDimensions() inside the component

if (Platform.OS === 'android' && UIManager.setLayoutAnimationEnabledExperimental) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

type KpiCardProps = {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  value: string | number;
  color: string;
  isCurrency?: boolean;
  info?: string;
};

function KpiCard({ icon, label, value, color, isCurrency = false, info, user, styles }: KpiCardProps & { user: any, colors: any, styles: any }) {
  const { width } = useWindowDimensions();
  return (
    <SharedKpiCard
      icon={icon}
      label={label}
      value={value}
      color={color}
      info={info}
      animate
      suffix={isCurrency ? ` ${getCurrencySymbol(user?.currency)}` : ''}
      compact={width <= 400}
      style={styles.kpiCard}
    />
  );
}

function StatusBadge({ label, count, color, styles, onPress }: { label: string; count: number; color: string; styles: any; onPress: () => void }) {
  return (
    <TouchableOpacity
      style={[styles.statusBadge, { borderColor: color + '40' }]}
      onPress={onPress}
      activeOpacity={0.82}
      accessibilityRole="button"
    >
      <Text style={[styles.statusCount, { color }]}>{count}</Text>
      <View style={styles.statusLabelRow}>
        <Text style={styles.statusLabel} numberOfLines={2}>{label}</Text>
        <Ionicons name="chevron-forward" size={12} color={color} />
      </View>
    </TouchableOpacity>
  );
}

export default function DashboardScreen() {
  const { user } = useAuth();
  const dashboardScope = JSON.stringify([user?.user_id, user?.active_store_id]);
  return <DashboardWorkspace key={dashboardScope} dashboardScope={dashboardScope} />;
}

function DashboardWorkspace({ dashboardScope }: { dashboardScope: string }) {
  const MOBILE_DASHBOARD_FOCUS_TTL_MS = 60_000;
  const MOBILE_NOTIFICATIONS_TTL_MS = 30_000;
  const DEFERRED_DASHBOARD_LOAD_DELAY_MS = 350;
  const DEFERRED_DASHBOARD_STEP_DELAY_MS = 200;
  const MOBILE_PERF_ENABLED = process.env.EXPO_PUBLIC_STOCKMAN_PERF === '1';
  const { t, i18n } = useTranslation();
  const { openModal } = useLocalSearchParams<{ openModal?: string }>();
  const { user, hasPermission, isRestaurant } = useAuth();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { setDrawerContent } = useDrawer();
  const { isConnected } = useNetwork();
  const { width: screenWidth } = useWindowDimensions();
  const [data, setData] = useState<DashboardData | null>(null);
  const [userSettings, setUserSettings] = useState<UserSettings | null>(null);
  const [stats, setStats] = useState<StatisticsData | null>(null);
  const [inventoryTasks, setInventoryTasks] = useState<InventoryTask[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [showGuide, setShowGuide] = useState(false);
  const { isFirstVisit, markSeen } = useFirstVisit('dashboard');
  const { tip, dismissTip, isDismissed } = useDailyTip(
    (user as any)?.role === 'supplier' ? 'supplier' : 'shopkeeper'
  );

  useEffect(() => {
    if (isFirstVisit) setShowGuide(true);
  }, [isFirstVisit]);

  // History modal
  const [showHistoryModal, setShowHistoryModal] = useState(false);
  const [movements, setMovements] = useState<StockMovement[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyFilter, setHistoryFilter] = useState<'all' | 'in' | 'out'>('all');
  const [historyPeriod, setHistoryPeriod] = useState<Period>(7);
  const [historyStartDate, setHistoryStartDate] = useState<Date | undefined>(undefined);
  const [historyEndDate, setHistoryEndDate] = useState<Date | undefined>(undefined);

  // Statistics modal
  const [showStatsModal, setShowStatsModal] = useState(false);
  const [statsData, setStatsData] = useState<StatisticsData | null>(null);
  const [statsLoading, setStatsLoading] = useState(false);
  const [statsError, setStatsError] = useState<string | null>(null);
  const [showAllCritical, setShowAllCritical] = useState(false);
  const [showInventoryCountModal, setShowInventoryCountModal] = useState(false);
  const [inventoryTaskToCount, setInventoryTaskToCount] = useState<InventoryTask | null>(null);
  const [inventoryActualQty, setInventoryActualQty] = useState('');
  const [inventoryCountSubmitting, setInventoryCountSubmitting] = useState(false);

  // Notifications
  const [notifications, setNotifications] = useState<UserNotification[]>([]);
  const [notifCount, setNotifCount] = useState(0);
  const [notifLoading, setNotifLoading] = useState(false);
  const [showNotifModal, setShowNotifModal] = useState(false);
  const [showDashboardSettings, setShowDashboardSettings] = useState(false);
  const [showAccountSwitcher, setShowAccountSwitcher] = useState(false);
  const [showDeferredEnterpriseCards, setShowDeferredEnterpriseCards] = useState(false);

  // Vague 1: Health Score + Prediction
  const [healthScore, setHealthScore] = useState<any>(null);
  const [prediction, setPrediction] = useState<any>(null);
  const [insightInfoModal, setInsightInfoModal] = useState<'health' | 'prediction' | null>(null);
  // Vague 6: Contextual tips
  const [contextualTips, setContextualTips] = useState<any[]>([]);
  // Vague 4: Multi-store
  const [rebalance, setRebalance] = useState<any>(null);
  const [storeBenchmark, setStoreBenchmark] = useState<any>(null);
  // Vague 7: Natural language search
  const [nlQuery, setNlQuery] = useState('');
  const [nlResult, setNlResult] = useState<any>(null);
  const [nlLoading, setNlLoading] = useState(false);
  const [selectedSale, setSelectedSale] = useState<Sale | null>(null);
  const effectivePlan = user?.effective_plan || user?.plan;
  const isStarterOrProPlan = effectivePlan === 'starter' || effectivePlan === 'pro';
  const showAdvancedDashboardSections = !isStarterOrProPlan;
  const showDashboardAiSections = effectivePlan === 'enterprise';
  const hiddenDashboardWidgetKeys = showAdvancedDashboardSections
    ? []
    : [
        'show_profitability',
        'show_smart_reminders',
        'show_forecast',
        'show_recent_alerts',
        'show_stock_chart',
        'show_abc_analysis',
        'show_inventory_tasks',
      ];

  // Scroll refs for drawer navigation
  const scrollViewRef = useRef<ScrollView>(null);
  // Réappuyer sur l'onglet actif remonte en haut, ou recharge si l'écran est déjà en haut.
  const trackTabScroll = useTabReselect(scrollViewRef, () => onRefresh());
  const sectionOffsets = useRef<Record<string, number>>({});
  const scrollToSection = useCallback((key: string) => {
    const y = sectionOffsets.current[key];
    if (y != null && scrollViewRef.current) {
      scrollViewRef.current.scrollTo({ y, animated: true });
    }
  }, []);

  // Register drawer menu items
  useFocusEffect(
    useCallback(() => {
      const dashboardItems: DrawerItem[] = [
        // -- Sections du dashboard (scroll) --
        { label: t('dashboard.daily_report', 'Rapport du jour'), icon: 'today-outline', onPress: () => scrollToSection('dailyReport') },
        { label: t('dashboard.stock_status', 'État du stock'), icon: 'cube-outline', onPress: () => scrollToSection('stockStatus') },
        { label: t('dashboard.recent_sales', 'Ventes récentes'), icon: 'receipt-outline', onPress: () => scrollToSection('recentSales') },
        { label: t('dashboard.category_distribution', 'Répartition catégories'), icon: 'pie-chart-outline', onPress: () => scrollToSection('categoryDist') },
        { label: t('dashboard.smart_replenishment', 'Réapprovisionnement'), icon: 'reload-outline', onPress: () => scrollToSection('replenishment') },
        { label: t('dashboard.expiry_alerts', 'Alertes péremption'), icon: 'warning-outline', onPress: () => scrollToSection('expiryAlerts') },
        { label: '', icon: '', onPress: () => {}, separator: true },
        // -- Actions --
        { label: t('dashboard.notifications', 'Notifications'), icon: 'megaphone-outline', onPress: () => setShowNotifModal(true), badge: notifCount || undefined },
        { label: t('chat.title', 'Messagerie'), icon: 'chatbubbles-outline', onPress: () => DeviceEventEmitter.emit('open:chat') },
        { label: '', icon: '', onPress: () => {}, separator: true },
        // -- Navigation --
        { label: t('tabs.alerts'), icon: 'alert-circle-outline', onPress: () => router.push('/(tabs)/alerts' as any) },
        { label: t('tabs.users'), icon: 'people-outline', onPress: () => router.push('/(tabs)/users' as any) },
        { label: t('planner.title'), icon: 'calendar-outline', onPress: () => router.push('/(tabs)/planner' as any), plan: 'enterprise' },
        { label: t('sidebar.multi_stores', 'Multi-boutiques'), icon: 'storefront-outline', onPress: () => router.push('/(tabs)/enterprise' as any), plan: 'enterprise' },
        { label: t('tabs.subscription'), icon: 'card-outline', onPress: () => router.push('/(tabs)/subscription' as any) },
      ];

      if (isStarterOrProPlan) {
        // L'accueil Starter/Pro s'arrête au Statut des stocks : pas d'entrées vers des sections masquées.
        for (let i = dashboardItems.length - 1; i >= 0; i--) {
          const item = dashboardItems[i];
          if (item.separator) continue;
          const sectionLabels = [
            t('dashboard.daily_report', 'Rapport du jour'),
            t('dashboard.recent_sales', 'Ventes récentes'),
            t('dashboard.category_distribution', 'Répartition catégories'),
            t('dashboard.smart_replenishment', 'Réapprovisionnement'),
            t('dashboard.expiry_alerts', 'Alertes péremption'),
          ];
          if (sectionLabels.includes(item.label)) dashboardItems.splice(i, 1);
        }
      }

      if (showAdvancedDashboardSections) {
        dashboardItems.splice(1, 0, { label: t('dashboard.profitability_analysis', 'Analyse de rentabilité'), icon: 'analytics-outline', onPress: () => scrollToSection('profitability') });
        dashboardItems.splice(3, 0, { label: t('dashboard.recent_alerts', 'Alertes récentes'), icon: 'alert-circle-outline', onPress: () => scrollToSection('recentAlerts') });
        dashboardItems.splice(5, 0, { label: t('dashboard.stock_evolution', 'Évolution du stock'), icon: 'trending-up-outline', onPress: () => scrollToSection('stockEvolution') });
        dashboardItems.splice(7, 0, { label: t('dashboard.abc_analysis', 'Analyse ABC'), icon: 'podium-outline', onPress: () => scrollToSection('abcAnalysis') });
        dashboardItems.splice(9, 0, { label: t('dashboard.rotating_inventory', 'Inventaire tournant'), icon: 'clipboard-outline', onPress: () => scrollToSection('rotatingInventory') });
      }

      setDrawerContent(t('tabs.home'), dashboardItems);
    }, [t, notifCount, scrollToSection, showAdvancedDashboardSections, isStarterOrProPlan])
  );

  // Listen for cross-tab events to open modals
  useEffect(() => {
    const sub = DeviceEventEmitter.addListener('open:statistics', () => setShowStatsModal(true));
    return () => sub.remove();
  }, []);

  // Use refs to avoid re-triggering useFocusEffect when isConnected changes
  const isConnectedRef = useRef(isConnected);
  const dashboardRefresh = useRef(createScreenRefresh<'core'>(MOBILE_DASHBOARD_FOCUS_TTL_MS));
  const hasDashboardDataRef = useRef(false);
  const deferredLoadingRef = useRef(false);
  const lastNotificationsLoadedAtRef = useRef(0);
  const deferredLoadVersionRef = useRef(0);
  const deferredLoadTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const deferredInteractionHandleRef = useRef<{ cancel?: () => void } | null>(null);

  useEffect(() => {
    isConnectedRef.current = isConnected;
  }, [isConnected]);

  const loadNotifications = useCallback(async (force = false) => {
    if (
      !force &&
      lastNotificationsLoadedAtRef.current > 0 &&
      Date.now() - lastNotificationsLoadedAtRef.current < MOBILE_NOTIFICATIONS_TTL_MS
    ) {
      return;
    }

    try {
      setNotifLoading(true);
      const result = await userNotifications.list(0, 5);
      setNotifications(result.items || []);
      setNotifCount(result.unread || 0);
      lastNotificationsLoadedAtRef.current = Date.now();
    } catch { /* ignore */ }
    finally {
      setNotifLoading(false);
    }
  }, [MOBILE_NOTIFICATIONS_TTL_MS]);

  useEffect(() => {
    if (!showNotifModal) {
      return;
    }
    void loadNotifications(true);
  }, [showNotifModal, loadNotifications]);

  // Un message lu dans la fenêtre d'arrivée met à jour le compteur de l'Accueil.
  useEffect(() => {
    const sub = DeviceEventEmitter.addListener(ADMIN_MESSAGES_CHANGED_EVENT, () => { void loadNotifications(true); });
    return () => sub.remove();
  }, [loadNotifications]);

  const handleMarkNotificationRead = useCallback(async (messageId: string) => {
    try {
      const result = await userNotifications.markRead(messageId);
      if (!result?.marked) {
        return;
      }
      setNotifications((current) => current.map((item) => (
        item.message_id === messageId
          ? { ...item, is_read: true }
          : item
      )));
      setNotifCount((current) => Math.max(0, current - 1));
    } catch { /* ignore */ }
  }, []);

  const handleMarkAllNotificationsRead = useCallback(async () => {
    try {
      const result = await userNotifications.markAllRead();
      if (!result?.marked) {
        return;
      }
      setNotifications((current) => current.map((item) => ({ ...item, is_read: true })));
      setNotifCount(0);
    } catch { /* ignore */ }
  }, []);

  const openNotificationDestination = useCallback((deeplink?: Record<string, string>) => {
    const deeplinkUrl = String(deeplink?.url || '');
    if (deeplinkUrl) {
      setShowNotifModal(false);
      Linking.openURL(deeplinkUrl).catch(() => null);
      return;
    }
    const screen = String(deeplink?.screen || '');
    if (!screen) return;
    const params: Record<string, string> = { source: 'in_app_message' };
    Object.entries(deeplink || {}).forEach(([key, value]) => {
      if (key !== 'screen' && value) params[key] = String(value);
    });
    const routes: Record<string, any> = {
      home: '/(tabs)',
      products: '/(tabs)/products',
      alerts: '/(tabs)/alerts',
      settings: '/(tabs)/settings',
      orders: '/(tabs)/orders',
      pos: '/(tabs)/pos',
      crm: '/(tabs)/crm',
      accounting: '/(tabs)/accounting',
      subscription: '/(tabs)/subscription',
    };
    const pathname = routes[screen];
    if (!pathname) return;
    setShowNotifModal(false);
    router.push({ pathname, params } as any);
  }, [router]);

  const cancelDeferredLoads = useCallback(() => {
    deferredLoadVersionRef.current += 1;

    if (deferredLoadTimerRef.current) {
      clearTimeout(deferredLoadTimerRef.current);
      deferredLoadTimerRef.current = null;
    }

    deferredInteractionHandleRef.current?.cancel?.();
    deferredInteractionHandleRef.current = null;
    deferredLoadingRef.current = false;
  }, []);

  useEffect(() => {
    const refresh = dashboardRefresh.current;
    refresh.activate();
    return () => {
      refresh.dispose();
      cancelDeferredLoads();
    };
  }, [cancelDeferredLoads]);

  const waitForDeferredStep = useCallback((ms: number) => new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  }), []);

  const loadCoreData = useCallback(async (isCurrent: () => boolean) => {
    const startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
    let networkFinished = false;
    const cachedData = !hasDashboardDataRef.current
      ? cache.get<{ scope: string; data: DashboardData }>(KEYS.DASHBOARD_SNAPSHOT).then((snapshot) => {
        if (isCurrent() && !networkFinished && snapshot?.scope === dashboardScope && snapshot.data) {
          hasDashboardDataRef.current = true;
          setData(snapshot.data);
          setLoading(false);
        }
      })
      : undefined;

    try {
      if (!isConnected) {
        await cachedData;
        return false;
      }
      void settingsApi.get().then((result) => {
        if (isCurrent()) setUserSettings(result);
      }).catch(() => {});

      const result = await dashboardApi.get();
      networkFinished = true;
      if (!isCurrent()) return false;
      hasDashboardDataRef.current = true;
      setData(result);
      void cache.set(KEYS.DASHBOARD_SNAPSHOT, { scope: dashboardScope, data: result });
      return true;
    } catch {
      await cachedData;
      return false;
    } finally {
      if (isCurrent()) {
        if (Platform.OS !== 'web') {
          LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
        }
        if (MOBILE_PERF_ENABLED) {
          const elapsed = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - startedAt;
          console.log(`[SCREEN PERF][MOBILE][dashboard] duration=${elapsed.toFixed(1)}ms store=${user?.active_store_id || 'n/a'}`);
          const host = globalThis as unknown as { __stockmanScreenPerf?: any[] };
          (host.__stockmanScreenPerf ??= []).push({
            screen: 'dashboard',
            store_id: user?.active_store_id || null,
            duration_ms: elapsed,
            ts: new Date().toISOString(),
          });
        }
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [MOBILE_PERF_ENABLED, dashboardScope, isConnected, user?.active_store_id]);

  const loadDeferredDashboardData = useCallback(async (version: number) => {
    if (deferredLoadingRef.current || !isConnectedRef.current) {
      return;
    }

    deferredLoadingRef.current = true;

    try {
      const statsResult = await statisticsApi.get().catch(() => null);
      if (version !== deferredLoadVersionRef.current) return;
      if (statsResult) {
        setStats(statsResult);
        setStatsData(statsResult);
      }

      if (showAdvancedDashboardSections) {
        await waitForDeferredStep(DEFERRED_DASHBOARD_STEP_DELAY_MS);
        if (version !== deferredLoadVersionRef.current) return;

        const tasksResult = await inventory.getTasks('pending').catch(() => null);
        if (version !== deferredLoadVersionRef.current) return;
        if (tasksResult) {
          setInventoryTasks(tasksResult);
        }
      } else {
        setInventoryTasks([]);
      }

      await waitForDeferredStep(DEFERRED_DASHBOARD_STEP_DELAY_MS);
      if (version !== deferredLoadVersionRef.current) return;
      await loadNotifications();

      if (!showDashboardAiSections) {
        setShowDeferredEnterpriseCards(false);
        return;
      }

      setShowDeferredEnterpriseCards(true);

      await waitForDeferredStep(DEFERRED_DASHBOARD_STEP_DELAY_MS);
      if (version !== deferredLoadVersionRef.current) return;

      const [healthRes, predRes] = await Promise.allSettled([
        aiApi.businessHealthScore(),
        aiApi.dashboardPrediction(),
      ]);
      if (version !== deferredLoadVersionRef.current) return;

      setHealthScore(healthRes.status === 'fulfilled' ? healthRes.value : null);
      setPrediction(predRes.status === 'fulfilled' ? predRes.value : null);

      await waitForDeferredStep(DEFERRED_DASHBOARD_STEP_DELAY_MS);
      if (version !== deferredLoadVersionRef.current) return;

      const [tipsRes, rebalRes, benchRes] = await Promise.allSettled([
        aiApi.contextualTips(),
        aiApi.rebalanceSuggestions(),
        aiApi.storeBenchmark(),
      ]);
      if (version !== deferredLoadVersionRef.current) return;

      setContextualTips(tipsRes.status === 'fulfilled' ? (tipsRes.value?.tips || []) : []);
      setRebalance(
        rebalRes.status === 'fulfilled' && (rebalRes.value?.suggestions?.length ?? 0) > 0
          ? rebalRes.value
          : null
      );
      setStoreBenchmark(
        benchRes.status === 'fulfilled' && (benchRes.value?.stores?.length ?? 0) >= 2
          ? benchRes.value
          : null
      );
    } finally {
      if (version === deferredLoadVersionRef.current) {
        deferredLoadingRef.current = false;
        deferredLoadTimerRef.current = null;
        deferredInteractionHandleRef.current = null;
      }
    }
  }, [
    DEFERRED_DASHBOARD_STEP_DELAY_MS,
    loadNotifications,
    showAdvancedDashboardSections,
    showDashboardAiSections,
    waitForDeferredStep,
  ]);

  const scheduleDeferredDashboardDataLoad = useCallback(() => {
    cancelDeferredLoads();

    if (!isConnectedRef.current) {
      setShowDeferredEnterpriseCards(false);
      return;
    }

    const version = deferredLoadVersionRef.current;

    deferredInteractionHandleRef.current = InteractionManager.runAfterInteractions(() => {
      deferredLoadTimerRef.current = setTimeout(() => {
        void loadDeferredDashboardData(version);
      }, DEFERRED_DASHBOARD_LOAD_DELAY_MS);
    }) as unknown as { cancel?: () => void };
  }, [DEFERRED_DASHBOARD_LOAD_DELAY_MS, cancelDeferredLoads, loadDeferredDashboardData]);

  const loadData = useCallback((force = true) => dashboardRefresh.current.run('core', async (isCurrent) => {
    const loaded = await loadCoreData(isCurrent);
    if (isCurrent() && isConnected) scheduleDeferredDashboardDataLoad();
    return loaded;
  }, { requestKey: isConnected ? 'online' : 'offline', force }),
  [isConnected, loadCoreData, scheduleDeferredDashboardDataLoad]);

  useFocusEffect(
    useCallback(() => {
      void loadData(false);
    }, [loadData])
  );

  function onRefresh() {
    setRefreshing(true);
    void loadData();
  }

  const handleSmartReminderNavigate = useCallback(
    (route: string, data?: Record<string, any>, reminderType?: string) => {
      const params: Record<string, string> = {};
      if (data?.product_id) params.product_id = String(data.product_id);
      if (data?.order_id) params.order_id = String(data.order_id);
      if (data?.customer_id) params.customer_id = String(data.customer_id);
      if (reminderType) params.reminder_type = String(reminderType);

      if (Object.keys(params).length === 0) {
        router.push(route as any);
        return;
      }

      router.push({
        pathname: route as any,
        params,
      } as any);
    },
    [router]
  );

  const navigateToStockFilter = useCallback(
    (filter: 'out_of_stock' | 'low_stock' | 'overstock', productId?: string) => {
      router.push({
        pathname: '/(tabs)/products',
        params: {
          filter,
          ...(productId ? { product_id: productId } : {}),
          source: 'dashboard_stock_status',
        },
      } as any);
    },
    [router]
  );

  const navigateToAlertTarget = useCallback(
    (alert: any) => {
      if (alert?.product_id) {
        const params: Record<string, string> = {
          product_id: String(alert.product_id),
          source: 'dashboard_alert',
          alert_id: String(alert.alert_id || ''),
        };
        if (['low_stock', 'out_of_stock', 'overstock'].includes(alert.type)) {
          params.filter = String(alert.type);
        }
        router.push({ pathname: '/(tabs)/products', params } as any);
        return;
      }
      router.push('/(tabs)/alerts' as any);
    },
    [router]
  );

  const renderStockStatusSection = () => {
    if (userSettings?.dashboard_layout && !userSettings.dashboard_layout.show_stock_status) return null;
    const variantSummary = data?.variant_summary;

    return (
      <View style={styles.statusSection} onLayout={e => { sectionOffsets.current.stockStatus = e.nativeEvent.layout.y; }}>
        <Text style={styles.sectionTitle}>{t('dashboard.stock_status')}</Text>
        <View style={styles.statusRow}>
          <StatusBadge
            label={t('dashboard.out_of_stock')}
            count={data?.out_of_stock_count ?? 0}
            color={colors.danger}
            styles={styles}
            onPress={() => navigateToStockFilter('out_of_stock')}
          />
          <StatusBadge
            label={t('dashboard.low_stock')}
            count={data?.low_stock_count ?? 0}
            color={colors.warning}
            styles={styles}
            onPress={() => navigateToStockFilter('low_stock')}
          />
          <StatusBadge
            label={t('dashboard.overstock')}
            count={data?.overstock_count ?? 0}
            color={colors.info}
            styles={styles}
            onPress={() => navigateToStockFilter('overstock')}
          />
        </View>
        {(variantSummary?.variants_total || 0) > 0 && (
          <View style={{ marginTop: Spacing.md }}>
            <Text style={styles.sectionTitle}>{t('dashboard.variants_title', 'Variantes')}</Text>
            <Text style={{ color: colors.textMuted, fontSize: 12, marginBottom: Spacing.sm }}>
              {t('dashboard.variants_summary', '{{products}} produit(s) à variantes · {{total}} variante(s) · {{out}} en rupture', {
                products: variantSummary?.products_with_variants || 0,
                total: variantSummary?.variants_total || 0,
                out: variantSummary?.variants_out_of_stock || 0,
              })}
            </Text>
            {(variantSummary?.low_stock_variants || []).map((variant: any) => (
              <TouchableOpacity
                key={`${variant.product_id}-${variant.variant_id}`}
                style={styles.criticalItem}
                onPress={() => navigateToStockFilter(variant.quantity <= 0 ? 'out_of_stock' : 'low_stock', variant.product_id)}
                activeOpacity={0.82}
                accessibilityRole="button"
              >
                <View style={styles.criticalInfo}>
                  <Text style={styles.criticalName}>{variant.product_name} — {variant.variant_name}</Text>
                  <Text style={styles.criticalQty}>
                    {variant.quantity}{variant.sku ? ` · ${variant.sku}` : ''}
                  </Text>
                </View>
                <View style={[styles.criticalBadge, { backgroundColor: (variant.quantity <= 0 ? colors.danger : colors.warning) + '20' }]}>
                  <Text style={[styles.criticalBadgeText, { color: variant.quantity <= 0 ? colors.danger : colors.warning }]}>
                    {variant.quantity <= 0 ? t('dashboard.out_of_stock') : t('dashboard.low_stock')}
                  </Text>
                </View>
              </TouchableOpacity>
            ))}
            {(variantSummary?.top_variants_30d || []).length > 0 && (
              <View style={{ marginTop: Spacing.sm }}>
                <Text style={{ color: colors.textMuted, fontSize: 11, fontWeight: '700', textTransform: 'uppercase', marginBottom: 6 }}>
                  {t('dashboard.top_variants_30d', 'Variantes les plus vendues (30 jours)')}
                </Text>
                {(variantSummary?.top_variants_30d || []).map((variant: any) => (
                  <View key={`${variant.product_id}-${variant.variant_id}`} style={styles.criticalItem}>
                    <View style={styles.criticalInfo}>
                      <Text style={styles.criticalName}>{variant.product_name} — {variant.variant_name}</Text>
                      <Text style={styles.criticalQty}>{variant.quantity} · {formatCurrency(variant.revenue || 0)}</Text>
                    </View>
                  </View>
                ))}
              </View>
            )}
          </View>
        )}
        {data?.critical_products && data.critical_products.length > 0 && (
          <View style={{ marginTop: Spacing.md }}>
            {(showAllCritical ? data.critical_products : data.critical_products.slice(0, 5)).map((product) => {
              const targetFilter = product.quantity === 0 ? 'out_of_stock' : 'low_stock';
              return (
                <TouchableOpacity
                  key={product.product_id}
                  style={styles.criticalItem}
                  onPress={() => navigateToStockFilter(targetFilter, product.product_id)}
                  activeOpacity={0.82}
                  accessibilityRole="button"
                >
                  <View style={styles.criticalInfo}>
                    <Text style={styles.criticalName}>{product.name}</Text>
                    <Text style={styles.criticalQty}>
                      {product.quantity} {product.unit}(s)
                    </Text>
                  </View>
                  <View
                    style={[
                      styles.criticalBadge,
                      { backgroundColor: product.quantity === 0 ? colors.danger + '20' : colors.warning + '20' },
                    ]}
                  >
                    <Text
                      style={[
                        styles.criticalBadgeText,
                        { color: product.quantity === 0 ? colors.danger : colors.warning },
                      ]}
                    >
                      {product.quantity === 0 ? t('dashboard.out_of_stock') : t('dashboard.low_stock')}
                    </Text>
                  </View>
                </TouchableOpacity>
              );
            })}

            {data.critical_products.length > 5 && (
              <TouchableOpacity
                style={styles.seeMoreBtn}
                onPress={() => setShowAllCritical(!showAllCritical)}
              >
                <Text style={styles.seeMoreText}>
                  {showAllCritical ? t('dashboard.see_less') : t('dashboard.see_more_count', { count: data.critical_products.length - 5 })}
                </Text>
                <Ionicons name={showAllCritical ? "chevron-up" : "chevron-down"} size={16} color={colors.primary} />
              </TouchableOpacity>
            )}
          </View>
        )}
      </View>
    );
  };

  async function updateDashboardLayout(layout: NonNullable<UserSettings['dashboard_layout']>) {
    if (!userSettings) return;
    const newSettings = { ...userSettings, dashboard_layout: layout };
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setUserSettings(newSettings);
    try {
      await settingsApi.update({ dashboard_layout: layout });
    } catch {
      // Revert if API fails
      Alert.alert(t('common.error'), t('common.preferences_error'));
    }
  }

  const renderKPIs = () => {
    if (userSettings?.dashboard_layout && !userSettings.dashboard_layout.show_kpi) return null;
    return (
      <View style={styles.kpiGrid}>
        <KpiCard
          icon="cash-outline"
          label={t('dashboard.today_revenue')}
          value={data?.today_revenue ?? 0}
          color={colors.success}
          isCurrency
          info={t('dashboard.info_today_revenue')}
          user={user}
          colors={colors}
          styles={styles}
        />
        <KpiCard
          icon="receipt-outline"
          label={t('dashboard.today_sales')}
          value={data?.today_sales_count ?? 0}
          color={colors.info}
          info={t('dashboard.info_today_sales')}
          user={user}
          colors={colors}
          styles={styles}
        />
        <KpiCard
          icon="cube-outline"
          label={t('dashboard.stock_value')}
          value={data?.total_stock_value ?? 0}
          color={colors.warning}
          isCurrency
          info={t('dashboard.info_stock_value')}
          user={user}
          colors={colors}
          styles={styles}
        />
        <KpiCard
          icon="card-outline"
          label={t('dashboard.month_revenue')}
          value={data?.month_revenue ?? 0}
          color={colors.primary}
          isCurrency
          info={t('dashboard.info_month_revenue')}
          user={user}
          colors={colors}
          styles={styles}
        />
      </View>
    );
  };


  const handleShareReport = async () => {
    if (!data) return;
    const date = new Date().toLocaleDateString(getActiveLocale(), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    const deltaRevPct = data.yesterday_revenue > 0
      ? ((data.today_revenue - data.yesterday_revenue) / data.yesterday_revenue * 100).toFixed(0)
      : null;
    const topProds = (data.top_selling_today ?? []).map((p, i) =>
      `<tr><td style="padding:6px 12px;border-bottom:1px solid #eee;">#${i + 1}</td><td style="padding:6px 12px;border-bottom:1px solid #eee;">${p.name}</td><td style="padding:6px 12px;border-bottom:1px solid #eee;text-align:right;font-weight:600;">${p.qty}</td></tr>`
    ).join('') || `<tr><td colspan="3" style="padding:12px;text-align:center;color:#999;">${t('dashboard_screen.no_sales_today')}</td></tr>`;

    const storeName = user?.store_name || user?.name || 'Stockman';
    const html = `
      <html><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/>
      <style>
        body { font-family: -apple-system, Arial, sans-serif; padding: 32px; color: #1a1a2e; }
        .header { text-align: center; margin-bottom: 24px; padding-bottom: 16px; border-bottom: 2px solid #6366f1; }
        .header h1 { font-size: 22px; color: #6366f1; margin: 0 0 4px; }
        .header p { font-size: 13px; color: #888; margin: 0; }
        .metrics { display: flex; gap: 16px; margin-bottom: 24px; }
        .metric { flex: 1; background: #f8f9fa; border-radius: 12px; padding: 16px; text-align: center; border: 1px solid #e9ecef; }
        .metric .value { font-size: 26px; font-weight: 800; }
        .metric .label { font-size: 11px; color: #888; text-transform: uppercase; letter-spacing: 1px; margin-top: 4px; }
        .metric .delta { font-size: 12px; font-weight: 600; margin-top: 6px; }
        .green { color: #22c55e; }
        .red { color: #ef4444; }
        table { width: 100%; border-collapse: collapse; }
        th { text-align: left; padding: 8px 12px; background: #f1f5f9; font-size: 11px; text-transform: uppercase; letter-spacing: 1px; color: #64748b; }
        .footer { text-align: center; margin-top: 32px; font-size: 11px; color: #aaa; }
      </style></head><body>
        <div class="header">
          <h1>${storeName}</h1>
          <p>${t('dashboard.daily_report')} — ${date}</p>
        </div>
        <div class="metrics">
          <div class="metric">
            <div class="value green">${formatCurrency(data.today_revenue)}</div>
            <div class="label">${t('dashboard.today_revenue')}</div>
            ${deltaRevPct ? `<div class="delta ${Number(deltaRevPct) >= 0 ? 'green' : 'red'}">${Number(deltaRevPct) >= 0 ? '+' : ''}${deltaRevPct}% vs ${t('dashboard.yesterday')}</div>` : ''}
          </div>
          <div class="metric">
            <div class="value" style="color:#6366f1;">${data.today_sales_count}</div>
            <div class="label">${t('dashboard.today_sales')}</div>
            <div class="delta ${data.today_sales_count >= data.yesterday_sales_count ? 'green' : 'red'}">${data.today_sales_count >= data.yesterday_sales_count ? '+' : ''}${data.today_sales_count - data.yesterday_sales_count} vs ${t('dashboard.yesterday')}</div>
          </div>
        </div>
        <h3 style="font-size:14px;margin-bottom:8px;">${t('dashboard.top_products_today')}</h3>
        <table>
          <thead><tr><th>#</th><th>${t('common.name') || 'Produit'}</th><th style="text-align:right;">${t('dashboard.units') || t('dashboard_screen.qte')}</th></tr></thead>
          <tbody>${topProds}</tbody>
        </table>
        <div class="footer">${t('common.generated_by_stockman', { date: new Date().toLocaleString(i18n.language) })}</div>
      </body></html>`;

    try {
      if (Platform.OS === 'web') {
        const iframe = document.createElement('iframe');
        iframe.style.display = 'none';
        document.body.appendChild(iframe);
        iframe.contentWindow?.document.open();
        iframe.contentWindow?.document.write(html);
        iframe.contentWindow?.document.close();
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
        setTimeout(() => document.body.removeChild(iframe), 1000);
      } else {
        const { uri } = await Print.printToFileAsync({ html });
        await Sharing.shareAsync(uri, { UTI: '.pdf', mimeType: 'application/pdf' });
      }
    } catch { /* ignore */ }
  };

  async function loadHistory(period: Period, start?: Date, end?: Date) {
    setHistoryLoading(true);
    try {
      const days = period === 'custom' ? undefined : period;
      const sDate = start ? start.toISOString().split('T')[0] : undefined;
      const eDate = end ? end.toISOString().split('T')[0] : undefined;

      const result = await stockApi.getMovements(undefined, days, sDate, eDate, 0, 500);
      setMovements(result.items ?? result as any);
    } catch {
      // silently fail
    } finally {
      setHistoryLoading(false);
    }
  }

  async function openHistoryModal() {
    setShowHistoryModal(true);
    setHistoryFilter('all');
    setHistoryPeriod(7); // Default to 7 days
    setHistoryStartDate(undefined);
    setHistoryEndDate(undefined);
    loadHistory(7);
  }

  // Effect to reload history when period changes (only if modal is open)
  useEffect(() => {
    if (showHistoryModal && historyPeriod !== 'custom') {
      loadHistory(historyPeriod);
    } else if (showHistoryModal && historyPeriod === 'custom' && historyStartDate && historyEndDate) {
      loadHistory(historyPeriod, historyStartDate, historyEndDate);
    }
  }, [historyPeriod, historyStartDate, historyEndDate, showHistoryModal]);

  async function exportHistory() {
    const token = await getToken();
    if (!token) return;
    try {
      const response = await fetch(`${API_URL}/api/export/movements/csv`, {
        method: 'GET',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!response.ok) throw new Error('export history failed');
      const csv = await response.text();
      if (Platform.OS === 'web' && typeof window !== 'undefined') {
        const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
        const url = window.URL.createObjectURL(blob);
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = 'mouvements.csv';
        anchor.click();
        window.URL.revokeObjectURL(url);
        return;
      }
      const baseDir = FileSystem.cacheDirectory || FileSystem.documentDirectory;
      if (!baseDir) throw new Error('filesystem unavailable');
      const fileUri = `${baseDir}mouvements.csv`;
      await FileSystem.writeAsStringAsync(fileUri, csv, { encoding: FileSystem.EncodingType.UTF8 });
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(fileUri, { mimeType: 'text/csv', UTI: 'public.comma-separated-values-text' });
      } else {
        await Share.share({ url: fileUri, message: fileUri });
      }
    } catch {
      Alert.alert(t('common.error'), t('dashboard.export_error', { defaultValue: "Impossible d'exporter l'historique." }));
    }
  }

  async function openStatsModal() {
    setShowStatsModal(true);
    setStatsLoading(true);
    setStatsError(null);
    if (stats && !statsData) {
      setStatsData(stats);
    }
    if (!isConnectedRef.current) {
      setStatsLoading(false);
      if (!stats && !statsData) {
        setStatsError(t('common.offline'));
      }
      return;
    }
    try {
      const result = await statisticsApi.get();
      setStatsData(result);
    } catch {
      setStatsError(t('common.generic_error'));
    } finally {
      setStatsLoading(false);
    }
  }

  useEffect(() => {
    if (openModal !== 'statistics' && openModal !== 'history') return;

    if (openModal === 'statistics') {
      void openStatsModal();
    } else {
      void openHistoryModal();
    }

    if (!isStarterShopkeeper(user)) router.replace('/(tabs)' as any);
  }, [openModal, router, user?.user_id]);

  function closeDashboardModal(modal: 'history' | 'statistics') {
    if (modal === 'history') setShowHistoryModal(false);
    else setShowStatsModal(false);
    if (isStarterShopkeeper(user) && openModal === modal) {
      router.setParams({ openModal: undefined });
    }
  }

  function openInventoryCountModal(task: InventoryTask) {
    setInventoryTaskToCount(task);
    setInventoryActualQty(String(task.expected_quantity ?? 0));
    setShowInventoryCountModal(true);
  }

  async function submitInventoryCount() {
    if (!inventoryTaskToCount) return;
    const parsedQuantity = Number.parseInt(inventoryActualQty, 10);
    if (Number.isNaN(parsedQuantity) || parsedQuantity < 0) {
      Alert.alert(t('common.error'), t('dashboard.invalid_quantity', { defaultValue: 'Saisissez une quantité valide.' }));
      return;
    }

    setInventoryCountSubmitting(true);
    try {
      await inventory.submitResult(inventoryTaskToCount.task_id, parsedQuantity);
      setShowInventoryCountModal(false);
      setInventoryTaskToCount(null);
      setInventoryActualQty('');
      await loadData();
    } catch {
      Alert.alert(t('common.error'), t('dashboard.count_error', { defaultValue: "Impossible d'enregistrer ce comptage." }));
    } finally {
      setInventoryCountSubmitting(false);
    }
  }

  async function exportStats() {
    const token = await getToken();
    if (!token) return;
    try {
      const response = await fetch(`${API_URL}/api/export/products/csv`, {
        method: 'GET',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!response.ok) throw new Error('export stats failed');
      const csv = await response.text();
      if (Platform.OS === 'web' && typeof window !== 'undefined') {
        const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
        const url = window.URL.createObjectURL(blob);
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = 'produits.csv';
        anchor.click();
        window.URL.revokeObjectURL(url);
        return;
      }
      const baseDir = FileSystem.cacheDirectory || FileSystem.documentDirectory;
      if (!baseDir) throw new Error('filesystem unavailable');
      const fileUri = `${baseDir}produits.csv`;
      await FileSystem.writeAsStringAsync(fileUri, csv, { encoding: FileSystem.EncodingType.UTF8 });
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(fileUri, { mimeType: 'text/csv', UTI: 'public.comma-separated-values-text' });
      } else {
        await Share.share({ url: fileUri, message: fileUri });
      }
    } catch {
      Alert.alert(t('common.error'), t('dashboard.export_error', { defaultValue: "Impossible d'exporter les statistiques." }));
    }
  }

  function formatCurrency(val: number) {
    return globalFormatCurrency(val, user?.currency);
  }

  function formatDate(dateStr: string) {
    return new Date(dateStr).toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  }

  const filteredMovements = movements.filter((m) => historyFilter === 'all' || m.type === historyFilter);

  // Module checks
  const showAlerts = userSettings?.modules?.alerts ?? true;
  const showStats = userSettings?.modules?.statistics ?? true;
  const dashboardGuide = (isRestaurant ? GUIDES.restaurantDashboard : GUIDES.dashboard) || GUIDES.dashboard;
  const dashboardGuideSteps = dashboardGuide?.steps ?? [];
  const dashboardGuideTitle = dashboardGuide?.title ?? '';

  const { colors, glassStyle, isDark, setTheme } = useTheme();
  const styles = getStyles(colors, glassStyle, screenWidth);

  const toggleThemeQuick = useCallback(() => {
    void setTheme(isDark ? 'light' : 'dark');
  }, [isDark, setTheme]);

  if (loading) {
    return (
      <LinearGradient colors={[colors.bgDark, colors.bgMid, colors.bgLight]} style={styles.gradient}>
        <ScrollView style={styles.container} contentContainerStyle={styles.content}>
          <View style={[styles.headerSection, { paddingTop: insets.top, marginBottom: 20 }]}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <View>
                <Skeleton width={150} height={28} style={{ marginBottom: 8 }} />
                <Skeleton width={200} height={16} />
              </View>
              <Skeleton circle width={40} height={40} />
            </View>
          </View>

          <View style={styles.kpiGrid}>
            {[1, 2, 3, 4].map((i) => (
              <Skeleton
                key={i}
                width={(screenWidth - Spacing.md * 3) / 2}
                height={130}
                style={{ marginBottom: Spacing.xs, borderRadius: BorderRadius.lg }}
              />
            ))}
          </View>

          <Skeleton width="100%" height={200} style={{ marginBottom: Spacing.md, borderRadius: BorderRadius.lg }} />
          <Skeleton width="100%" height={150} style={{ marginBottom: Spacing.md, borderRadius: BorderRadius.lg }} />
          <Skeleton width="100%" height={150} style={{ borderRadius: BorderRadius.lg }} />
        </ScrollView>
      </LinearGradient>
    );
  }

  // Removed nested defined components

  return (
    <LinearGradient colors={[colors.bgDark, colors.bgMid, colors.bgLight]} style={styles.gradient}>
      <ScrollView
        ref={scrollViewRef}
        style={styles.container}
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + Spacing.xl }]}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />}
        onScroll={trackTabScroll}
        scrollEventThrottle={100}
      >
        <View style={[styles.headerSection, { paddingTop: insets.top }]}>
          <View style={styles.dashboardHeaderRow}>
            <View style={styles.dashboardHeaderCopy}>
              <Text style={styles.greeting} numberOfLines={2}>
                {t('dashboard.greeting', { name: user?.name })}
              </Text>
              <Text style={styles.subGreeting} numberOfLines={1}>{t('dashboard.sub_greeting')}</Text>
            </View>
            <View style={styles.dashboardHeaderActions}>
              <TouchableOpacity
                onPress={toggleThemeQuick}
                style={{
                  padding: 8,
                  backgroundColor: colors.glass,
                  borderRadius: 12,
                  borderWidth: 1,
                  borderColor: colors.glassBorder,
                }}
              >
                <Ionicons name={isDark ? 'sunny-outline' : 'moon-outline'} size={22} color={colors.text} />
              </TouchableOpacity>
              {notifications.length > 0 && (
                <TouchableOpacity
                  onPress={() => setShowNotifModal(true)}
                  style={{ position: 'relative', padding: 8 }}
                >
                  <Ionicons name="megaphone-outline" size={26} color={colors.primary} />
                  <View style={{
                    position: 'absolute',
                    right: 4,
                    top: 4,
                    backgroundColor: colors.danger,
                    borderRadius: 10,
                    minWidth: 18,
                    height: 18,
                    justifyContent: 'center',
                    alignItems: 'center',
                    paddingHorizontal: 4,
                    borderWidth: 2,
                    borderColor: colors.bgDark
                  }}>
                    <Text style={{ color: '#fff', fontSize: 10, fontWeight: '800' }}>{notifCount}</Text>
                  </View>
                </TouchableOpacity>
              )}
              <TouchableOpacity
                onPress={() => setShowDashboardSettings(true)}
                style={{
                  padding: 8,
                  backgroundColor: colors.glass,
                  borderRadius: 12,
                  borderWidth: 1,
                  borderColor: colors.glassBorder
                }}
              >
                <Ionicons name="options-outline" size={24} color={colors.text} />
              </TouchableOpacity>
            </View>
          </View>
          <TouchableOpacity
            style={styles.accountSwitcherIconButton}
            onPress={() => setShowAccountSwitcher(true)}
            accessibilityRole="button"
            accessibilityLabel={t('dashboard_screen.ouvrir_le_changement_de_compte')}
          >
            <Ionicons name="swap-horizontal-outline" size={20} color={colors.primary} />
          </TouchableOpacity>
        </View>

        {user?.role === 'shopkeeper' && !user?.parent_user_id && !isRestaurant && !user?.is_demo && (
          <WebsiteImportBanner />
        )}

        {/* Daily Tip */}
        {tip && !isDismissed && (
          <TipCard
            tip={tip}
            onDismiss={dismissTip}
            onNavigate={(link) => router.push(link as any)}
          />
        )}

        {renderKPIs()}

        {renderStockStatusSection()}

        {/* Starter/Pro : l'accueil s'arrête au Statut des stocks. */}
        {!isStarterOrProPlan && (<>
        {/* Vague 1: Health Score + Monthly Prediction */}
        {showDashboardAiSections && (healthScore || prediction) && (
          <View style={{ flexDirection: 'row', gap: 12, marginBottom: 16 }}>
            {healthScore && (() => {
              const healthReady =
                typeof healthScore.has_sufficient_data === 'boolean'
                  ? healthScore.has_sufficient_data
                  : Number(healthScore.revenue_30d ?? 0) > 0 || Number(healthScore.previous_revenue ?? 0) > 0;
              const accentColor = !healthReady
                ? colors.textMuted
                : healthScore.color === 'green'
                  ? colors.success
                  : healthScore.color === 'orange'
                    ? colors.warning
                    : colors.danger;
              return (
                <View style={{
                  flex: 1,
                  backgroundColor: colors.glass,
                  borderRadius: 16,
                  borderWidth: 1,
                  borderColor: healthReady ? accentColor + '30' : colors.border,
                  padding: 16,
                  alignItems: 'center',
                }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', width: '100%', marginBottom: 12 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}>
                      <Ionicons name="pulse-outline" size={16} color={accentColor} />
                      <Text style={{ fontSize: 10, fontWeight: '800', color: colors.textMuted, textTransform: 'uppercase', letterSpacing: 1.2 }} numberOfLines={1}>
                        {t('dashboard.health_score', 'Santé business')}
                      </Text>
                    </View>
                    <TouchableOpacity
                      onPress={() => setInsightInfoModal('health')}
                      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                      accessibilityRole="button"
                      accessibilityLabel="Comprendre le score Santé Business"
                    >
                      <Ionicons name="information-circle-outline" size={18} color={colors.textMuted} />
                    </TouchableOpacity>
                  </View>
                  <Text style={{
                    fontSize: 32,
                    fontWeight: '900',
                    color: accentColor,
                  }}>
                    {healthReady ? healthScore.score : '—'}
                  </Text>
                  <Text style={{ fontSize: 10, color: colors.textMuted, fontWeight: '700', textAlign: 'center', marginTop: 2 }}>
                    {healthReady ? '/100' : 'En attente de ventes'}
                  </Text>
                </View>
              );
            })()}
            {prediction && (() => {
              const predictionReady =
                typeof prediction.has_sufficient_data === 'boolean'
                  ? prediction.has_sufficient_data
                  : Number(prediction.current_revenue ?? 0) > 0 || Number(prediction.prev_month_revenue ?? 0) > 0;
              const hasPrevMonth =
                prediction.has_prev_month === true ||
                (prediction.has_prev_month === undefined && Number(prediction.prev_month_revenue ?? 0) > 0);
              return (
                <View style={{
                  flex: 1,
                  backgroundColor: colors.glass,
                  borderRadius: 16,
                  borderWidth: 1,
                  borderColor: predictionReady ? colors.primary + '30' : colors.border,
                  padding: 16,
                  alignItems: 'center',
                }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', width: '100%', marginBottom: 12 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}>
                      <Ionicons name="analytics-outline" size={16} color={colors.primary} />
                      <Text style={{ fontSize: 10, fontWeight: '800', color: colors.textMuted, textTransform: 'uppercase', letterSpacing: 1.2 }} numberOfLines={1}>
                        {t('dashboard.monthly_prediction', 'Projection')}
                      </Text>
                    </View>
                    <TouchableOpacity
                      onPress={() => setInsightInfoModal('prediction')}
                      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                      accessibilityRole="button"
                      accessibilityLabel="Comprendre la Projection fin de mois"
                    >
                      <Ionicons name="information-circle-outline" size={18} color={colors.textMuted} />
                    </TouchableOpacity>
                  </View>
                  <Text style={{ fontSize: 18, fontWeight: '900', color: predictionReady ? colors.text : colors.textMuted }} numberOfLines={1}>
                    {predictionReady ? globalFormatCurrency(prediction.projected_revenue, user?.currency) : '—'}
                  </Text>
                  <Text style={{ fontSize: 9, color: colors.textMuted, fontWeight: '700', marginTop: 2, textAlign: 'center' }}>
                    {predictionReady ? t('dashboard.estimated_end_month', 'Estimé fin de mois') : 'En attente de ventes'}
                  </Text>
                  {predictionReady && (
                    hasPrevMonth ? (
                      <View style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 4,
                        marginTop: 8,
                        backgroundColor: (prediction.delta_vs_last_month >= 0 ? colors.success : colors.danger) + '15',
                        paddingHorizontal: 8,
                        paddingVertical: 3,
                        borderRadius: 12,
                      }}>
                        <Ionicons
                          name={prediction.delta_vs_last_month >= 0 ? 'trending-up' : 'trending-down'}
                          size={12}
                          color={prediction.delta_vs_last_month >= 0 ? colors.success : colors.danger}
                        />
                        <Text style={{
                          fontSize: 11,
                          fontWeight: '700',
                          color: prediction.delta_vs_last_month >= 0 ? colors.success : colors.danger,
                        }}>
                          {prediction.delta_vs_last_month >= 0 ? '+' : ''}{prediction.delta_vs_last_month?.toFixed(1)}%
                        </Text>
                      </View>
                    ) : (
                      <View style={{
                        marginTop: 8,
                        backgroundColor: colors.border,
                        paddingHorizontal: 8,
                        paddingVertical: 3,
                        borderRadius: 12,
                      }}>
                        <Text style={{ fontSize: 10, fontWeight: '700', color: colors.textMuted }}>
                          1er mois suivi
                        </Text>
                      </View>
                    )
                  )}
                </View>
              );
            })()}
          </View>
        )}

        {/* Vague 7: Natural Language Search */}
        {showDashboardAiSections && (
          <View style={{ paddingHorizontal: 20, marginBottom: 16 }}>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', backgroundColor: colors.glass, borderRadius: 12, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 12 }}>
                <Ionicons name="search-outline" size={16} color={colors.textMuted} />
                <TextInput
                  value={nlQuery}
                  onChangeText={t => { setNlQuery(t); setNlResult(null); }}
                  placeholder={t('dashboard_screen.posez_une_question_ex_top_produits')}
                  placeholderTextColor={colors.textMuted}
                  style={{ flex: 1, fontSize: 13, color: colors.text, paddingVertical: 10, marginLeft: 8 }}
                  onSubmitEditing={async () => {
                    if (!nlQuery.trim()) return;
                    setNlLoading(true);
                    setNlResult(null);
                    try {
                      const res = await aiApi.naturalQuery(nlQuery.trim());
                      setNlResult(res);
                    } catch {
                      setNlResult({ answer: t('dashboard_screen.erreur_lors_de_la_recherche'), data: [] });
                    } finally {
                      setNlLoading(false);
                    }
                  }}
                  returnKeyType="search"
                />
                {nlLoading && <ActivityIndicator size="small" color={colors.primary} />}
              </View>
            </View>
            {nlResult && (
              <View style={{ marginTop: 10, backgroundColor: colors.glass, borderRadius: 12, borderWidth: 1, borderColor: colors.border, padding: 12 }}>
                <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text, marginBottom: 8 }}>{nlResult.answer}</Text>
                {nlResult.data && nlResult.data.length > 0 && (
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                    {nlResult.data.slice(0, 8).map((item: any, i: number) => (
                      <View key={i} style={{ backgroundColor: colors.background, borderRadius: 8, padding: 8, minWidth: 100, borderWidth: 1, borderColor: colors.border }}>
                        <Text style={{ fontSize: 10, color: colors.textMuted, fontWeight: '700', textTransform: 'uppercase' }} numberOfLines={1}>{item.label}</Text>
                        <Text style={{ fontSize: 14, fontWeight: '900', color: colors.text, marginTop: 2 }}>{typeof item.value === 'number' ? item.value.toLocaleString() : item.value}</Text>
                      </View>
                    ))}
                  </View>
                )}
              </View>
            )}
          </View>
        )}

        {/* Vague 6: Contextual Tips */}
        {showDashboardAiSections && showAdvancedDashboardSections && contextualTips.length > 0 && (
          <View style={[styles.section, { paddingHorizontal: 0 }]}>
            <Text style={[styles.sectionTitle, { paddingHorizontal: 20, marginBottom: 8 }]}>
              {t('dashboard.tips_title', 'Conseils du moment')}
            </Text>
            {contextualTips.slice(0, 3).map((tip: any) => (
              <View
                key={tip.id}
                style={{
                  flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingHorizontal: 20,
                  paddingVertical: 10, borderLeftWidth: 3, borderLeftColor: tip.color || colors.warning,
                  marginBottom: 8, backgroundColor: (tip.color || colors.warning) + '0A',
                }}
              >
                <View style={{
                  width: 32, height: 32, borderRadius: 8, backgroundColor: (tip.color || colors.warning) + '20',
                  alignItems: 'center', justifyContent: 'center',
                }}>
                  <Ionicons name="alert-circle-outline" size={16} color={tip.color || colors.warning} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: colors.text, fontWeight: '700', fontSize: 13 }}>{tip.title}</Text>
                  <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 2 }}>{tip.message}</Text>
                </View>
              </View>
            ))}
          </View>
        )}

        {/* Vague 4: Multi-store Rebalance */}
        {rebalance && rebalance.suggestions?.length > 0 && (
          <View style={styles.section}>
            <Text style={[styles.sectionTitle, { marginBottom: 10 }]}>{t('dashboard_screen.reequilibrage_suggere')}</Text>
            {rebalance.suggestions.slice(0, 3).map((s: any, i: number) => (
              <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: colors.border }}>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: colors.text, fontWeight: '700', fontSize: 13 }} numberOfLines={1}>{s.product_name}</Text>
                  <Text style={{ color: colors.textMuted, fontSize: 11, marginTop: 2 }}>
                    <Text style={{ color: colors.warning }}>{s.from_store_name}</Text>
                    {' → '}
                    <Text style={{ color: colors.primary }}>{s.to_store_name}</Text>
                  </Text>
                </View>
                <Text style={{ color: colors.text, fontWeight: '800', fontSize: 14 }}>×{s.transfer_quantity}</Text>
              </View>
            ))}
          </View>
        )}

        {/* Vague 4: Store Benchmark */}
        {showDashboardAiSections && showAdvancedDashboardSections && storeBenchmark && storeBenchmark.stores?.length >= 2 && (
          <View style={styles.section}>
            <Text style={[styles.sectionTitle, { marginBottom: 10 }]}>{t('dashboard_screen.performance_boutiques')}</Text>
            {storeBenchmark.stores.map((s: any) => (
              <View key={s.store_id} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: colors.border }}>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: colors.text, fontWeight: '700', fontSize: 13 }}>{s.store_name}</Text>
                  <Text style={{ color: colors.textMuted, fontSize: 11, marginTop: 1 }}>
                    {t('dashboard_screen.marge')} <Text style={{ color: s.gross_margin_pct >= 30 ? colors.primary : s.gross_margin_pct >= 15 ? colors.warning : colors.danger, fontWeight: '700' }}>{s.gross_margin_pct}%</Text>
                    {'  •  '}{t('dashboard_screen.rotation')} {s.stock_rotation}
                  </Text>
                </View>
                <Text style={{ color: colors.primary, fontWeight: '800', fontSize: 13 }}>{s.performance_score}</Text>
              </View>
            ))}
          </View>
        )}

        {/* Rapport du Jour • Enterprise */}
        {(user?.plan === 'enterprise' || hasPermission('accounting', 'read')) && data && (
          <View style={styles.section} onLayout={e => { sectionOffsets.current.dailyReport = e.nativeEvent.layout.y; }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <Text style={styles.sectionTitle}>{t('dashboard.daily_report')}</Text>
              <TouchableOpacity onPress={handleShareReport} style={{ padding: 6 }}>
                <Ionicons name="share-social-outline" size={20} color={colors.primary} />
              </TouchableOpacity>
            </View>

            {/* CA + Ventes row */}
            <View style={{ flexDirection: 'row', gap: 10, marginBottom: 12 }}>
              {/* CA du jour */}
              <View style={[styles.reportMetricCard, { flex: 1, borderColor: colors.success + '40' }]}>
                <Ionicons name="cash-outline" size={16} color={colors.success} style={{ marginBottom: 4 }} />
                <Text style={[styles.reportMetricValue, { color: colors.success }]}>{formatCurrency(data.today_revenue)}</Text>
                <Text style={styles.reportMetricLabel}>{t('dashboard.today_revenue')}</Text>
                {data.yesterday_revenue > 0 && (() => {
                  const pct = ((data.today_revenue - data.yesterday_revenue) / data.yesterday_revenue * 100);
                  return (
                    <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 4, gap: 3 }}>
                      <Ionicons name={pct >= 0 ? 'trending-up' : 'trending-down'} size={12} color={pct >= 0 ? colors.success : colors.danger} />
                      <Text style={{ fontSize: 11, fontWeight: '700', color: pct >= 0 ? colors.success : colors.danger }}>
                        {pct >= 0 ? '+' : ''}{pct.toFixed(0)}{t('dashboard_screen.vs_hier')}
                      </Text>
                    </View>
                  );
                })()}
              </View>

              {/* Ventes du jour */}
              <View style={[styles.reportMetricCard, { flex: 1, borderColor: colors.primary + '40' }]}>
                <Ionicons name="receipt-outline" size={16} color={colors.primary} style={{ marginBottom: 4 }} />
                <Text style={[styles.reportMetricValue, { color: colors.primary }]}>{data.today_sales_count}</Text>
                <Text style={styles.reportMetricLabel}>{t('dashboard.today_sales')}</Text>
                {data.yesterday_sales_count > 0 && (() => {
                  const diff = data.today_sales_count - data.yesterday_sales_count;
                  return (
                    <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 4, gap: 3 }}>
                      <Ionicons name={diff >= 0 ? 'trending-up' : 'trending-down'} size={12} color={diff >= 0 ? colors.success : colors.danger} />
                      <Text style={{ fontSize: 11, fontWeight: '700', color: diff >= 0 ? colors.success : colors.danger }}>
                        {diff >= 0 ? '+' : ''}{diff} {t('dashboard_screen.vs_hier_2')}
                      </Text>
                    </View>
                  );
                })()}
              </View>
            </View>

            {/* Top 3 produits */}
            {(data.top_selling_today ?? []).length > 0 && (
              <View style={{ backgroundColor: colors.glass, borderRadius: 12, padding: 12, borderWidth: 1, borderColor: colors.glassBorder }}>
                <Text style={{ fontSize: 11, fontWeight: '700', color: colors.textMuted, textTransform: 'uppercase', letterSpacing: 1, marginBottom: 8 }}>
                  {t('dashboard.top_products_today')}
                </Text>
                {data.top_selling_today.map((p, i) => (
                  <View key={i} style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 4, gap: 10 }}>
                    <View style={{ width: 22, height: 22, borderRadius: 11, backgroundColor: colors.primary + '20', justifyContent: 'center', alignItems: 'center' }}>
                      <Text style={{ fontSize: 11, fontWeight: '800', color: colors.primary }}>#{i + 1}</Text>
                    </View>
                    <Text style={{ flex: 1, fontSize: 13, fontWeight: '600', color: colors.text }} numberOfLines={1}>{p.name}</Text>
                    <Text style={{ fontSize: 12, fontWeight: '700', color: colors.textMuted }}>{p.qty} {t('dashboard.units')}</Text>
                  </View>
                ))}
              </View>
            )}
          </View>
        )}

        {/* Profitability Analysis — NEW */}
        {showAdvancedDashboardSections && userSettings?.dashboard_layout?.show_profitability && stats?.profit_by_category && stats.profit_by_category.length > 0 && (
          <View style={styles.section} onLayout={e => { sectionOffsets.current.profitability = e.nativeEvent.layout.y; }}>
            <Text style={styles.sectionTitle}>{t('dashboard.profitability_analysis')}</Text>
            <BarChart
              data={{
                labels: stats.profit_by_category.map(c => c.name),
                datasets: [{ data: stats.profit_by_category.map(c => c.value) }]
              }}
              width={screenWidth - Spacing.md * 2}
              height={220}
              yAxisLabel=""
              yAxisSuffix={" " + getCurrencySymbol(user?.currency)}
              chartConfig={{
                backgroundColor: colors.bgMid,
                backgroundGradientFrom: colors.bgMid,
                backgroundGradientTo: colors.bgMid,
                decimalPlaces: 0,
                color: (opacity = 1) => colors.success,
                labelColor: (opacity = 1) => colors.textSecondary,
                style: { borderRadius: 16 },
              }}
              style={{ marginVertical: 8, borderRadius: 16 }}
              showValuesOnTopOfBars
              fromZero
            />
          </View>
        )}

        {/* AI Daily Summary */}
        {showDashboardAiSections && showDeferredEnterpriseCards && <AiDailySummary />}

        {/* Smart Reminders */}
        {showDashboardAiSections && showDeferredEnterpriseCards && (!userSettings?.dashboard_layout || userSettings.dashboard_layout.show_smart_reminders) && (
          <SmartRemindersCard onNavigate={handleSmartReminderNavigate} />
        )}

        {/* Sales Forecast */}
        {showDashboardAiSections && showDeferredEnterpriseCards && (!userSettings?.dashboard_layout || userSettings.dashboard_layout.show_forecast) && (
          <ForecastCard />
        )}

        {/* Alertes récentes */}
        {showAdvancedDashboardSections && (!userSettings?.dashboard_layout || userSettings.dashboard_layout.show_recent_alerts) && data?.recent_alerts && data.recent_alerts.length > 0 && (
          <View style={styles.section} onLayout={e => { sectionOffsets.current.recentAlerts = e.nativeEvent.layout.y; }}>
            <Text style={styles.sectionTitle}>{t('dashboard.recent_alerts')}</Text>
            {data.recent_alerts
              .filter((alert) => Boolean(alert && (alert.title || alert.message)))
              .slice(0, 3)
              .map((alert) => (
              <TouchableOpacity
                key={alert.alert_id}
                style={styles.alertItem}
                onPress={() => navigateToAlertTarget(alert)}
                activeOpacity={0.84}
                accessibilityRole="button"
              >
                <Ionicons
                  name={
                    alert.severity === 'critical'
                      ? 'warning'
                      : alert.severity === 'warning'
                        ? 'alert-circle'
                        : 'information-circle'
                  }
                  size={20}
                  color={
                    alert.severity === 'critical'
                      ? colors.danger
                      : alert.severity === 'warning'
                        ? colors.warning
                        : colors.info
                  }
                />
                <View style={styles.alertInfo}>
                  <Text style={styles.alertTitle}>{alert.title ? t(alert.title) : ''}</Text>
                  <Text style={styles.alertMessage}>{alert.message || ''}</Text>
                </View>
              </TouchableOpacity>
            ))}
          </View>
        )}

        {/* Ventes Récentes */}
        {(!userSettings?.dashboard_layout || userSettings.dashboard_layout.show_recent_sales) && data?.recent_sales && data.recent_sales.length > 0 && (
          <View style={styles.sectionContainer} onLayout={e => { sectionOffsets.current.recentSales = e.nativeEvent.layout.y; }}>
            <View style={styles.sectionHeader}>
              <Ionicons name="receipt-outline" size={20} color={colors.primary} />
              <Text style={styles.sectionTitle}>{t('dashboard.recent_sales')}</Text>
            </View>
            <View style={styles.recentSalesList}>
              {data.recent_sales.map(sale => {
                const itemNames = (sale.items || []).map((i) => i.product_name).filter(Boolean).join(', ');
                return (
                  <TouchableOpacity
                    key={sale.sale_id}
                    activeOpacity={0.75}
                    onPress={() => setSelectedSale(sale)}
                    style={styles.recentSaleItem}
                  >
                    <View style={[styles.saleInfo, { flex: 1, marginRight: Spacing.sm }]}>
                      <Text style={styles.saleDate}>{formatDate(sale.created_at)}</Text>
                      <Text style={styles.saleItemsCount} numberOfLines={1}>
                        {itemNames ? `${itemNames} (${t('common.items_count', { count: sale.items.length })})` : t('common.items_count', { count: sale.items.length })}
                      </Text>
                    </View>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <Text style={styles.saleAmount}>{globalFormatCurrency(sale.total_amount, user?.currency)}</Text>
                      <Ionicons name="chevron-forward" size={16} color={colors.textMuted} />
                    </View>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>
        )}

        {/* Evolution Valeur Stock */}
        {showAdvancedDashboardSections && (!userSettings?.dashboard_layout || userSettings.dashboard_layout.show_stock_chart) && stats?.stock_value_history && stats.stock_value_history.length > 0 && (
          <View style={styles.section} onLayout={e => { sectionOffsets.current.stockEvolution = e.nativeEvent.layout.y; }}>
            <Text style={styles.sectionTitle}>{t('dashboard.stock_evolution')}</Text>
            <LineChart
              data={{
                labels: stats.stock_value_history.map(d => {
                  const parts = d.date.split('-');
                  return `${parts[2]}/${parts[1]}`;
                }),
                datasets: [
                  {
                    data: stats.stock_value_history.map(d => d.value),
                    color: (opacity = 1) => colors.primary,
                    strokeWidth: 2
                  }
                ]
              }}
              width={screenWidth - Spacing.md * 2}
              height={220}
              yAxisLabel=""
              yAxisSuffix={" " + getCurrencySymbol(user?.currency)}
              yAxisInterval={1}
              chartConfig={{
                backgroundColor: colors.bgMid,
                backgroundGradientFrom: colors.bgMid,
                backgroundGradientTo: colors.bgMid,
                decimalPlaces: 0,
                color: (opacity = 1) => isDark
                  ? `rgba(255, 255, 255, ${opacity})`
                  : `rgba(0, 0, 0, ${opacity * 0.5})`,
                labelColor: (opacity = 1) => colors.textSecondary,
                style: {
                  borderRadius: 16
                },
                propsForDots: {
                  r: "6",
                  strokeWidth: "2",
                  stroke: colors.primary
                }
              }}
              bezier
              style={{
                marginVertical: 8,
                borderRadius: 16
              }}
            />
          </View>
        )}

        {/* Répartition par Catégorie */}
        {(!userSettings?.dashboard_layout || userSettings.dashboard_layout.show_category_chart) && stats?.stock_by_category && stats.stock_by_category.length > 0 && (
          <View style={styles.section} onLayout={e => { sectionOffsets.current.categoryDist = e.nativeEvent.layout.y; }}>
            <Text style={styles.sectionTitle}>{t('dashboard.category_distribution')}</Text>
            <PieChart
              data={stats.stock_by_category.map((c, i) => ({
                name: c.name,
                population: c.value,
                color: [colors.primary, colors.secondary, colors.success, colors.warning, colors.danger, colors.info][i % 6] || colors.primary,
                legendFontColor: colors.text,
                legendFontSize: 12
              }))}
              width={screenWidth - Spacing.md * 2}
              height={220}
              chartConfig={{
                color: (opacity = 1) => isDark
                  ? `rgba(255, 255, 255, ${opacity})`
                  : `rgba(0, 0, 0, ${opacity * 0.6})`,
              }}
              accessor={"population"}
              backgroundColor={"transparent"}
              paddingLeft={"15"}
              center={[10, 0]}
              absolute
            />
          </View>
        )}

        {/* Analyse ABC */}
        {showAdvancedDashboardSections && (!userSettings?.dashboard_layout || userSettings.dashboard_layout.show_abc_analysis) && stats?.abc_analysis && (
          <View style={styles.section} onLayout={e => { sectionOffsets.current.abcAnalysis = e.nativeEvent.layout.y; }}>
            <Text style={styles.sectionTitle}>{t('dashboard.abc_analysis')}</Text>
            <View style={styles.abcContainer}>
              <View style={[styles.abcCard, { borderLeftColor: colors.success, borderLeftWidth: 4 }]}>
                <Text style={[styles.abcClass, { color: colors.success }]}>{t('dashboard.class_a')}</Text>
                <Text style={styles.abcCount}>{t('dashboard.products_count', { count: stats.abc_analysis.A.length })}</Text>
                <Text style={styles.abcDesc}>{t('dashboard.class_a_desc')}</Text>
              </View>
              <View style={[styles.abcCard, { borderLeftColor: colors.primary, borderLeftWidth: 4 }]}>
                <Text style={[styles.abcClass, { color: colors.primary }]}>{t('dashboard.class_b')}</Text>
                <Text style={styles.abcCount}>{t('dashboard.products_count', { count: stats.abc_analysis.B.length })}</Text>
                <Text style={styles.abcDesc}>{t('dashboard.class_b_desc')}</Text>
              </View>
              <View style={[styles.abcCard, { borderLeftColor: colors.textMuted, borderLeftWidth: 4 }]}>
                <Text style={[styles.abcClass, { color: colors.textMuted }]}>{t('dashboard.class_c')}</Text>
                <Text style={styles.abcCount}>{t('dashboard.products_count', { count: stats.abc_analysis.C.length })}</Text>
                <Text style={styles.abcDesc}>{t('dashboard.class_c_desc')}</Text>
              </View>
            </View>
            <TouchableOpacity
              style={styles.abcFooter}
              onPress={openStatsModal}
            >
              <Text style={styles.abcFooterText}>{t('dashboard.see_detail_product')}</Text>
              <Ionicons name="arrow-forward" size={16} color={colors.primaryLight} />
            </TouchableOpacity>
          </View>
        )}

        {/* Réapprovisionnement Intelligent */}
        {(!userSettings?.dashboard_layout || userSettings.dashboard_layout.show_reorder) && stats?.reorder_recommendations && stats.reorder_recommendations.length > 0 && (
          <View style={styles.section} onLayout={e => { sectionOffsets.current.replenishment = e.nativeEvent.layout.y; }}>
            <View style={styles.sectionHeader}>
              <Text style={styles.sectionTitle}>{t('dashboard.smart_replenishment')}</Text>
              <View style={styles.badge}>
                <Text style={styles.badgeText}>{stats.reorder_recommendations.length}</Text>
              </View>
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.reorderScroll}>
              {stats.reorder_recommendations.map((item) => (
                <View key={item.product_id} style={styles.reorderCard}>
                  <View style={[styles.reorderStatus, { backgroundColor: item.priority === 'critical' ? colors.danger : colors.warning }]} />
                  <Text style={styles.reorderName} numberOfLines={1}>{item.name}</Text>
                  <Text style={styles.reorderMeta}>{t('dashboard.reorder_stock_meta', { current: item.current_quantity, threshold: item.reorder_point })}</Text>
                  <Text style={styles.reorderSuggest}>{t('dashboard.reorder_suggested', { qty: item.suggested_quantity })}</Text>
                  {/* Commander passe par les Fournisseurs : bouton absent si l'admin a coupé ce module. */}
                  {hasPlatformModule(user, 'suppliers') && (
                  <TouchableOpacity
                    style={styles.orderButton}
                    onPress={() => router.push({
                      pathname: '/(tabs)/supplier-orders' as any,
                      params: {
                        product_id: item.product_id,
                        reminder_type: 'replenishment',
                      },
                    } as any)}
                  >
                    <Ionicons name="cart-outline" size={16} color="#FFF" />
                    <Text style={styles.orderButtonText}>{t('dashboard.order_btn')}</Text>
                  </TouchableOpacity>
                  )}
                </View>
              ))}
            </ScrollView>
          </View>
        )}

        {/* Inventaire Tournant */}
        {showAdvancedDashboardSections && (!userSettings?.dashboard_layout || userSettings.dashboard_layout.show_inventory_tasks) && inventoryTasks.length > 0 && (
          <View style={[styles.section, { marginTop: Spacing.md }]} onLayout={e => { sectionOffsets.current.rotatingInventory = e.nativeEvent.layout.y; }}>
            <View style={styles.sectionHeader}>
              <Text style={styles.sectionTitle}>{t('dashboard.rotating_inventory')}</Text>
              <View style={[styles.badge, { backgroundColor: colors.info }]}>
                <Text style={styles.badgeText}>{inventoryTasks.length}</Text>
              </View>
            </View>
            <View style={styles.inventoryContainer}>
              {inventoryTasks.slice(0, 3).map((task) => (
                <View key={task.task_id} style={styles.inventoryItem}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.inventoryProductName}>{task.product_name}</Text>
                    <Text style={styles.inventoryMeta}>{t('dashboard.expected_qty', { qty: task.expected_quantity })}</Text>
                  </View>
                  <TouchableOpacity
                    style={styles.countButton}
                    onPress={() => openInventoryCountModal(task)}
                  >
                    <Text style={styles.countButtonText}>{t('dashboard.count_btn')}</Text>
                  </TouchableOpacity>
                </View>
              ))}
              <TouchableOpacity
                style={styles.generateBtn}
                onPress={async () => {
                  await inventory.generateTasks();
                  loadData();
                }}
              >
                <Ionicons name="refresh-outline" size={16} color={colors.primary} />
                <Text style={styles.generateBtnText}>{t('dashboard.generate_tasks')}</Text>
              </TouchableOpacity>
            </View>
          </View>
        )}

        {/* Alertes Péremption */}
        {(!userSettings?.dashboard_layout || userSettings.dashboard_layout.show_expiry_alerts) && stats?.expiry_alerts && stats.expiry_alerts.length > 0 && (
          <View style={[styles.section, { marginTop: Spacing.md }]} onLayout={e => { sectionOffsets.current.expiryAlerts = e.nativeEvent.layout.y; }}>
            <View style={styles.sectionHeader}>
              <Text style={styles.sectionTitle}>{t('dashboard.expiry_alerts')}</Text>
              <View style={[styles.badge, { backgroundColor: colors.warning }]}>
                <Text style={styles.badgeText}>{stats.expiry_alerts.length}</Text>
              </View>
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.reorderScroll}>
              {stats.expiry_alerts.map((item, i) => {
                const expiryDate = new Date(item.expiry_date);
                const daysRemaining = Math.ceil((expiryDate.getTime() - new Date().getTime()) / (1000 * 60 * 60 * 24));

                return (
                  <View key={`${item.product_id}-${i}`} style={styles.reorderCard}>
                    <View style={[styles.reorderStatus, { backgroundColor: item.priority === 'critical' ? colors.danger : colors.warning }]} />
                    <Text style={styles.reorderName} numberOfLines={1}>{item.name}</Text>
                    <Text style={styles.reorderMeta}>{t('common.batch') || 'Lot'}: {item.batch_number}</Text>
                    <Text style={[styles.reorderSuggest, { color: item.priority === 'critical' ? colors.danger : colors.warning }]}>
                      {daysRemaining <= 0 ? t('dashboard.expired') : t('dashboard.days_remaining', { count: daysRemaining })}
                    </Text>
                  </View>
                );
              })}
            </ScrollView>
          </View>
        )}

        {/* Action buttons */}
        <View style={styles.actionRow}>
          <TouchableOpacity style={styles.actionButton} onPress={openStatsModal}>
            <Ionicons name="bar-chart-outline" size={20} color={colors.primary} />
            <Text style={styles.actionButtonText}>{t('dashboard.stats')}</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.actionButton} onPress={openHistoryModal}>
            <Ionicons name="time-outline" size={20} color={colors.secondary} />
            <Text style={styles.actionButtonText}>{t('dashboard.history')}</Text>
          </TouchableOpacity>
        </View>

        </>)}
        <View style={{ height: Spacing.xl }} />
      </ScrollView>

      <KeyboardAwareModal
        visible={showInventoryCountModal}
        onClose={() => {
          if (inventoryCountSubmitting) return;
          setShowInventoryCountModal(false);
          setInventoryTaskToCount(null);
          setInventoryActualQty('');
        }}
        backgroundColor={colors.bgMid}
        borderColor={colors.glassBorder}
        maxHeightRatio={0.72}
        align="center"
      >
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>{t('dashboard.count_stock')}</Text>
              <TouchableOpacity
                onPress={() => {
                  if (inventoryCountSubmitting) return;
                  setShowInventoryCountModal(false);
                  setInventoryTaskToCount(null);
                  setInventoryActualQty('');
                }}
              >
                <Ionicons name="close" size={24} color={colors.text} />
              </TouchableOpacity>
            </View>
            <Text style={styles.modalSubtitle}>
              {t('dashboard.enter_actual_qty', { name: inventoryTaskToCount?.product_name || '' })}
            </Text>
            <TextInput
              style={styles.countInput}
              value={inventoryActualQty}
              onChangeText={setInventoryActualQty}
              keyboardType="numeric"
              placeholder={String(inventoryTaskToCount?.expected_quantity ?? 0)}
              placeholderTextColor={colors.textMuted}
            />
            <View style={styles.countModalActions}>
              <TouchableOpacity
                style={styles.countModalCancelButton}
                onPress={() => {
                  if (inventoryCountSubmitting) return;
                  setShowInventoryCountModal(false);
                  setInventoryTaskToCount(null);
                  setInventoryActualQty('');
                }}
              >
                <Text style={styles.countModalCancelText}>{t('common.cancel')}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.countModalValidateButton, inventoryCountSubmitting && { opacity: 0.7 }]}
                onPress={submitInventoryCount}
                disabled={inventoryCountSubmitting}
              >
                {inventoryCountSubmitting ? (
                  <ActivityIndicator color="#fff" size="small" />
                ) : (
                  <Text style={styles.countModalValidateText}>{t('common.validate')}</Text>
                )}
              </TouchableOpacity>
            </View>
      </KeyboardAwareModal>

      {/* History Modal */}
      {showHistoryModal && <Modal visible={showHistoryModal} animationType="slide" transparent onRequestClose={() => closeDashboardModal('history')}>
        <KeyboardOverlay style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>{t('dashboard.movement_history')}</Text>
              <View style={{ flexDirection: 'row', gap: Spacing.md }}>
                <TouchableOpacity onPress={exportHistory}>
                  <Ionicons name="download-outline" size={24} color={colors.primary} />
                </TouchableOpacity>
                <TouchableOpacity onPress={() => closeDashboardModal('history')}>
                  <Ionicons name="close" size={24} color={colors.text} />
                </TouchableOpacity>
              </View>
            </View>

            {/* Date Selector */}
            <View style={{ marginBottom: Spacing.sm }}>
              <PeriodSelector
                selectedPeriod={historyPeriod}
                onSelectPeriod={setHistoryPeriod}
                startDate={historyStartDate}
                endDate={historyEndDate}
                onApplyCustomDate={(start: string, end: string) => {
                  setHistoryStartDate(new Date(start));
                  setHistoryEndDate(new Date(end));
                }}
              />
            </View>

            {/* Filter chips */}
            <View style={styles.filterRow}>
              {(['all', 'in', 'out'] as const).map((f) => (
                <TouchableOpacity
                  key={f}
                  style={[styles.filterChip, historyFilter === f && styles.filterChipActive]}
                  onPress={() => setHistoryFilter(f)}
                >
                  <Text style={[styles.filterChipText, historyFilter === f && styles.filterChipTextActive]}>
                    {f === 'all' ? t('common.all') : f === 'in' ? t('dashboard.entries') : t('dashboard.exits')}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            {historyLoading ? (
              <ActivityIndicator size="large" color={colors.primary} style={{ marginVertical: Spacing.xl }} />
            ) : (
              <ScrollView style={styles.modalScroll}>
                {filteredMovements.length === 0 ? (
                  <Text style={styles.emptyText}>{t('dashboard.no_movements')}</Text>
                ) : (
                  filteredMovements.map((mov) => (
                    <View key={mov.movement_id} style={styles.movementItem}>
                      <View style={[styles.movementIcon, { backgroundColor: (mov.type === 'in' ? colors.success : colors.warning) + '20' }]}>
                        <Ionicons
                          name={mov.type === 'in' ? 'arrow-down-outline' : 'arrow-up-outline'}
                          size={18}
                          color={mov.type === 'in' ? colors.success : colors.warning}
                        />
                      </View>
                      <View style={styles.movementInfo}>
                        <View style={{ flex: 1 }}>
                          <Text style={[styles.movementQty, { fontWeight: 'bold', marginBottom: 2 }]}>
                            {mov.product_name || t('common.unknown_product')}
                          </Text>
                          <Text style={styles.movementQty}>
                            {mov.type === 'in' ? '+' : '-'}{mov.quantity} ({mov.previous_quantity} → {mov.new_quantity})
                          </Text>
                          {mov.reason ? <Text style={styles.movementReason}>{t(mov.reason)}</Text> : null}
                          <Text style={styles.movementDate}>{formatDate(mov.created_at)}</Text>
                        </View>
                      </View>
                    </View>
                  ))
                )}
              </ScrollView>
            )}
          </View>
        </KeyboardOverlay>
      </Modal>}

      {/* Statistics Modal */}
      {showStatsModal && <Modal visible={showStatsModal} animationType="slide" transparent onRequestClose={() => closeDashboardModal('statistics')}>
        <KeyboardOverlay style={styles.modalOverlay}>
          <View style={[styles.modalContent, { maxHeight: '90%' }]}>
            <View style={styles.header}>
              <View>
                <Text style={styles.greeting}>{t('dashboard.greeting', { name: '' })}</Text>
                <Text style={styles.username}>{user?.name || t('common.merchant')}</Text>
              </View>
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <TouchableOpacity style={styles.iconBtn} onPress={() => setShowGuide(true)}>
                  <Ionicons name="help-circle-outline" size={24} color={colors.text} />
                </TouchableOpacity>
                <TouchableOpacity onPress={() => router.push('/(tabs)/settings')}>
                  <Image
                    source={{ uri: user?.picture || 'https://ui-avatars.com/api/?name=' + (user?.name || 'User') }}
                    style={styles.avatar}
                  />
                </TouchableOpacity>
              </View>
            </View>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>{t('dashboard.stats')}</Text>
              <View style={{ flexDirection: 'row', gap: Spacing.md }}>
                <TouchableOpacity onPress={exportStats}>
                  <Ionicons name="download-outline" size={24} color={colors.primary} />
                </TouchableOpacity>
                <TouchableOpacity onPress={() => closeDashboardModal('statistics')}>
                  <Ionicons name="close" size={24} color={colors.text} />
                </TouchableOpacity>
              </View>
            </View>


            {statsLoading ? (
              <ActivityIndicator size="large" color={colors.primary} style={{ marginVertical: Spacing.xl }} />
            ) : statsData ? (
              <ScrollView style={styles.modalScroll}>
                {/* Movements summary */}
                <View style={styles.statsSection}>
                  <Text style={styles.statsSectionTitle}>{t('dashboard.movements_30d')}</Text>
                  <View style={styles.statsRow}>
                    <View style={styles.statsCard}>
                      <Ionicons name="arrow-down-outline" size={20} color={colors.success} />
                      <Text style={[styles.statsCardValue, { color: colors.success }]}>{statsData.movements_summary.in}</Text>
                      <Text style={styles.statsCardLabel}>{t('dashboard.entries')}</Text>
                    </View>
                    <View style={styles.statsCard}>
                      <Ionicons name="arrow-up-outline" size={20} color={colors.warning} />
                      <Text style={[styles.statsCardValue, { color: colors.warning }]}>{statsData.movements_summary.out}</Text>
                      <Text style={styles.statsCardLabel}>{t('dashboard.exits')}</Text>
                    </View>
                    <View style={styles.statsCard}>
                      <Ionicons name="swap-vertical-outline" size={20} color={colors.info} />
                      <Text style={[styles.statsCardValue, { color: colors.info }]}>{statsData.movements_summary.net}</Text>
                      <Text style={styles.statsCardLabel}>{t('dashboard.net')}</Text>
                    </View>
                  </View>
                </View>

                {/* Stock by category */}
                {statsData.stock_by_category.length > 0 && (
                  <View style={styles.statsSection}>
                    <Text style={styles.statsSectionTitle}>{t('dashboard.stock_by_category')}</Text>
                    {(() => {
                      const maxVal = Math.max(...statsData.stock_by_category.map((c) => c.count), 1);
                      return statsData.stock_by_category.map((cat, i) => (
                        <View key={i} style={styles.barRow}>
                          <Text style={styles.barLabel} numberOfLines={1}>{cat.name}</Text>
                          <View style={styles.barTrack}>
                            <View style={[styles.barFill, { width: `${(cat.count / maxVal) * 100}%`, backgroundColor: colors.primary }]} />
                          </View>
                          <Text style={styles.barValue}>{cat.count}</Text>
                        </View>
                      ));
                    })()}
                  </View>
                )}

                {/* Status distribution */}
                <View style={styles.statsSection}>
                  <Text style={styles.statsSectionTitle}>{t('dashboard.status_distribution')}</Text>
                  {(() => {
                    const entries = Object.entries(statsData.status_distribution);
                    const maxVal = Math.max(...entries.map(([, v]) => v), 1);
                    const statusColors: Record<string, string> = {
                      normal: colors.success, low_stock: colors.warning, out_of_stock: colors.danger, overstock: colors.info,
                    };
                    const statusLabels: Record<string, string> = {
                      normal: t('products.status_normal'), low_stock: t('products.status_low'), out_of_stock: t('products.status_out'), overstock: t('products.status_over'),
                    };
                    return entries.map(([key, val]) => (
                      <View key={key} style={styles.barRow}>
                        <Text style={styles.barLabel}>{statusLabels[key] || key}</Text>
                        <View style={styles.barTrack}>
                          <View style={[styles.barFill, { width: `${(val / maxVal) * 100}%`, backgroundColor: statusColors[key] || colors.primary }]} />
                        </View>
                        <Text style={styles.barValue}>{val}</Text>
                      </View>
                    ));
                  })()}
                </View>

                {/* Top products by value */}
                {statsData.top_products_by_value.length > 0 && (
                  <View style={styles.statsSection}>
                    <Text style={styles.statsSectionTitle}>{t('dashboard.top_products_value')}</Text>
                    {statsData.top_products_by_value.map((prod, i) => (
                      <View key={i} style={styles.topProductRow}>
                        <Text style={styles.topProductRank}>#{i + 1}</Text>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.topProductName}>{prod.name}</Text>
                          <Text style={styles.topProductSub}>{t('products.product_count', { count: prod.quantity })}</Text>
                        </View>
                        <Text style={styles.topProductValue}>{formatCurrency(prod.value)}</Text>
                      </View>
                    ))}
                  </View>
                )}

                {/* ABC Analysis Details */}
                {statsData.abc_analysis && (
                  <View style={styles.statsSection}>
                    <Text style={styles.statsSectionTitle}>{t('dashboard.abc_analysis')}</Text>

                    {/* Class A */}
                    {statsData.abc_analysis.A.length > 0 && (
                      <View style={{ marginBottom: Spacing.md }}>
                        <Text style={[styles.abcClassTitle, { color: colors.success }]}>{t('dashboard.class_a')}</Text>
                        {statsData.abc_analysis.A.slice(0, 5).map((item, i) => (
                          <View key={i} style={styles.abcDetailRow}>
                            <Text style={styles.abcDetailName}>{item.name}</Text>
                            <Text style={styles.abcDetailValue}>{item.percentage.toFixed(1)}{t('dashboard_screen.du_ca')}</Text>
                          </View>
                        ))}
                      </View>
                    )}

                    {/* Class B */}
                    {statsData.abc_analysis.B.length > 0 && (
                      <View style={{ marginBottom: Spacing.md }}>
                        <Text style={[styles.abcClassTitle, { color: colors.primary }]}>{t('dashboard.class_b')}</Text>
                        {statsData.abc_analysis.B.slice(0, 5).map((item, i) => (
                          <View key={i} style={styles.abcDetailRow}>
                            <Text style={styles.abcDetailName}>{item.name}</Text>
                            <Text style={styles.abcDetailValue}>{item.percentage.toFixed(1)}%</Text>
                          </View>
                        ))}
                      </View>
                    )}

                    {/* Class C */}
                    {statsData.abc_analysis.C.length > 0 && (
                      <View>
                        <Text style={[styles.abcClassTitle, { color: colors.textMuted }]}>{t('dashboard.class_c')}</Text>
                        <Text style={styles.abcDetailName}>{t('dashboard.other_products_count', { count: statsData.abc_analysis.C.length })}</Text>
                      </View>
                    )}
                  </View>
                )}

                {/* Orders stats */}
                <View style={styles.statsSection}>
                  <Text style={styles.statsSectionTitle}>{t('tabs.orders')}</Text>
                  <View style={styles.statsRow}>
                    <View style={styles.statsCard}>
                      <Text style={[styles.statsCardValue, { color: colors.warning }]}>{statsData.orders_stats.pending}</Text>
                      <Text style={styles.statsCardLabel}>{t('orders.status_pending')}</Text>
                    </View>
                    <View style={styles.statsCard}>
                      <Text style={[styles.statsCardValue, { color: colors.success }]}>{statsData.orders_stats.completed}</Text>
                      <Text style={styles.statsCardLabel}>{t('orders.status_completed')}</Text>
                    </View>
                    <View style={styles.statsCard}>
                      <Text style={[styles.statsCardValue, { color: colors.primary }]}>{formatCurrency(statsData.orders_stats.total_value)}</Text>
                      <Text style={styles.statsCardLabel}>{t('common.total_value')}</Text>
                    </View>
                  </View>
                </View>
              </ScrollView>
            ) : (
              <Text style={styles.emptyText}>{statsError || t('common.generic_error')}</Text>
            )}
          </View>
        </KeyboardOverlay>
      </Modal>}
      {dashboardGuideSteps.length > 0 && (
        <ScreenGuide
          visible={showGuide}
          onClose={() => { setShowGuide(false); markSeen(); }}
          title={dashboardGuideTitle}
          steps={dashboardGuideSteps}
        />
      )}

      {/* Notifications Modal */}
      {showNotifModal && <Modal visible={showNotifModal} animationType="fade" transparent>
          <KeyboardOverlay style={styles.modalOverlay}>
            <View style={[styles.modalContent, { height: '60%', marginTop: 'auto' }]}>
              <View style={styles.modalHeader}>
                <View style={{ flex: 1, paddingRight: Spacing.sm }}>
                  <Text style={styles.modalTitle}>{t('dashboard.admin_messages')}</Text>
                  {notifCount > 0 && (
                    <Text style={{ color: colors.primary, fontSize: FontSize.xs, marginTop: 4 }}>
                      {notifCount} {t('notifications.unread', 'non lues')}
                    </Text>
                  )}
                </View>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.sm }}>
                  {notifCount > 0 && (
                    <TouchableOpacity onPress={() => void handleMarkAllNotificationsRead()}>
                      <Text style={{ color: colors.primary, fontSize: FontSize.xs, fontWeight: '700' }}>
                        {t('notifications.markAllRead', 'Tout marquer comme lu')}
                      </Text>
                    </TouchableOpacity>
                  )}
                  <TouchableOpacity onPress={() => setShowNotifModal(false)}>
                    <Ionicons name="close" size={24} color={colors.text} />
                  </TouchableOpacity>
                </View>
              </View>
              <ScrollView style={{ padding: Spacing.md }}>
                {notifLoading && notifications.length === 0 ? (
                  <View style={{ paddingVertical: Spacing.xl * 2, alignItems: 'center' }}>
                    <ActivityIndicator color={colors.primary} />
                  </View>
                ) : notifications.filter((n) => Boolean(n && (n.title || n.content))).length === 0 ? (
                  <View style={{ paddingVertical: Spacing.xl * 2, alignItems: 'center' }}>
                    <Ionicons name="notifications-off-outline" size={28} color={colors.textMuted} />
                    <Text style={{ color: colors.textMuted, fontSize: FontSize.sm, marginTop: Spacing.sm }}>
                      {t('notifications.empty', 'Aucune notification pour le moment')}
                    </Text>
                  </View>
                ) : notifications.filter((n) => Boolean(n && (n.title || n.content))).map((n, i) => (
                  <TouchableOpacity
                    key={n.message_id || i}
                    activeOpacity={0.85}
                    onPress={() => {
                      if (!n.is_read && n.message_id) {
                        void handleMarkNotificationRead(n.message_id);
                      }
                    }}
                    style={{
                      paddingVertical: 12,
                      borderBottomWidth: i < notifications.length - 1 ? 1 : 0,
                      borderBottomColor: colors.divider,
                      opacity: n.is_read ? 0.7 : 1,
                    }}
                  >
                    <View style={{ flexDirection: 'row', gap: Spacing.sm }}>
                      {!n.is_read && (
                        <View style={{
                          width: 10,
                          height: 10,
                          borderRadius: 999,
                          marginTop: 6,
                          backgroundColor: colors.primary,
                        }} />
                      )}
                      <View style={{ flex: 1 }}>
                        <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4, gap: Spacing.sm }}>
                          <Text style={{ color: colors.text, fontWeight: '700', fontSize: 15, flex: 1 }}>
                            {n.title || ''}
                          </Text>
                          <Text style={{ color: colors.textMuted, fontSize: 11 }}>
                            {n.sent_at ? new Date(n.sent_at).toLocaleDateString(getActiveLocale()) : ''}
                          </Text>
                        </View>
                        <Text style={{ color: colors.textSecondary, fontSize: 14, lineHeight: 20 }}>
                          {n.content || ''}
                        </Text>
                        {!!n.sent_by && (
                          <Text style={{ color: colors.textMuted, fontSize: 11, marginTop: 6 }}>
                            {n.sent_by}
                          </Text>
                        )}
                        <AdminMessageLinkButton link={n.action_link} onOpened={() => {
                          if (!n.is_read && n.message_id) void handleMarkNotificationRead(n.message_id);
                        }} />
                        {!!n.deeplink?.screen && (
                          <TouchableOpacity
                            onPress={() => {
                              if (!n.is_read && n.message_id) {
                                void handleMarkNotificationRead(n.message_id);
                              }
                              openNotificationDestination(n.deeplink);
                            }}
                            style={{
                              alignSelf: 'flex-start',
                              marginTop: 10,
                              backgroundColor: colors.primary,
                              borderRadius: 999,
                              paddingVertical: 7,
                              paddingHorizontal: 12,
                            }}
                          >
                            <Text style={{ color: '#fff', fontSize: FontSize.xs, fontWeight: '700' }}>
                              {t('dashboard_screen.ouvrir')}
                            </Text>
                          </TouchableOpacity>
                        )}
                      </View>
                    </View>
                  </TouchableOpacity>
                ))}
                <View style={{ height: 40 }} />
              </ScrollView>
            </View>
          </KeyboardOverlay>
        </Modal>}

      <DashboardSettingsModal
        visible={showDashboardSettings}
        onClose={() => setShowDashboardSettings(false)}
        settings={userSettings}
        onUpdate={updateDashboardLayout}
        hiddenWidgetKeys={hiddenDashboardWidgetKeys}
      />
      <AccountSwitcherModal visible={showAccountSwitcher} onClose={() => setShowAccountSwitcher(false)} />
      {insightInfoModal !== null && (
        <Modal
          visible
          transparent
          animationType="fade"
          onRequestClose={() => setInsightInfoModal(null)}
        >
          <TouchableOpacity
            activeOpacity={1}
            onPress={() => setInsightInfoModal(null)}
            style={{
              flex: 1,
              backgroundColor: 'rgba(0,0,0,0.6)',
              justifyContent: 'center',
              alignItems: 'center',
              padding: 20,
            }}
          >
            <TouchableOpacity
              activeOpacity={1}
              onPress={() => {}}
              style={{
                width: '100%',
                maxWidth: 420,
                backgroundColor: colors.bgMid,
                borderRadius: 20,
                borderWidth: 1,
                borderColor: colors.border,
                padding: 20,
              }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
                  <Ionicons
                    name={insightInfoModal === 'health' ? 'pulse-outline' : 'analytics-outline'}
                    size={20}
                    color={insightInfoModal === 'health' ? colors.success : colors.primary}
                  />
                  <Text style={{ fontSize: 15, fontWeight: '800', color: colors.text, flex: 1 }}>
                    {insightInfoModal === 'health'
                      ? 'Comprendre le score Santé Business'
                      : 'Comprendre la Projection fin de mois'}
                  </Text>
                </View>
                <TouchableOpacity onPress={() => setInsightInfoModal(null)} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                  <Ionicons name="close" size={20} color={colors.textMuted} />
                </TouchableOpacity>
              </View>

              {insightInfoModal === 'health' ? (
                <View style={{ gap: 10 }}>
                  <Text style={{ fontSize: 12, color: colors.textSecondary, lineHeight: 18 }}>
                    Note globale sur 100 calculée sur les 30 derniers jours dès vos premières ventes enregistrées :
                  </Text>
                  <View style={{ padding: 10, borderRadius: 12, borderWidth: 1, borderColor: colors.border }}>
                    <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text }}>1. Marge brute (sur 30 pts)</Text>
                    <Text style={{ fontSize: 12, color: colors.textMuted, marginTop: 2, lineHeight: 17 }}>
                      Rentabilité sur les produits vendus dont le prix d’achat est renseigné (maximum à 50 % de marge).
                    </Text>
                  </View>
                  <View style={{ padding: 10, borderRadius: 12, borderWidth: 1, borderColor: colors.border }}>
                    <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text }}>2. Rotation du stock (sur 20 pts)</Text>
                    <Text style={{ fontSize: 12, color: colors.textMuted, marginTop: 2, lineHeight: 17 }}>
                      Vitesse d’écoulement des marchandises par rapport à la valeur d’achat du stock disponible (maximum à 2 rotations).
                    </Text>
                  </View>
                  <View style={{ padding: 10, borderRadius: 12, borderWidth: 1, borderColor: colors.border }}>
                    <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text }}>3. Recouvrement clients (sur 20 pts)</Text>
                    <Text style={{ fontSize: 12, color: colors.textMuted, marginTop: 2, lineHeight: 17 }}>
                      Poids des crédits clients impayés face au chiffre d’affaires (20/20 sans impayé).
                    </Text>
                  </View>
                  <View style={{ padding: 10, borderRadius: 12, borderWidth: 1, borderColor: colors.border }}>
                    <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text }}>4. Tendance du CA (sur 30 pts)</Text>
                    <Text style={{ fontSize: 12, color: colors.textMuted, marginTop: 2, lineHeight: 17 }}>
                      Évolution du chiffre d’affaires face aux 30 jours précédents (15/30 à activité stable, jusqu’à 30/30 en forte hausse).
                    </Text>
                  </View>
                </View>
              ) : (
                <View style={{ gap: 10 }}>
                  <Text style={{ fontSize: 12, color: colors.textSecondary, lineHeight: 18 }}>
                    Estimation du chiffre d’affaires total que votre boutique peut atteindre d’ici la fin du mois en cours :
                  </Text>
                  <View style={{ padding: 10, borderRadius: 12, borderWidth: 1, borderColor: colors.border }}>
                    <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text }}>1. Rythme quotidien réel</Text>
                    <Text style={{ fontSize: 12, color: colors.textMuted, marginTop: 2, lineHeight: 17 }}>
                      Moyenne de ventes par jour actif depuis le début du mois (ou depuis l’ouverture de votre boutique), projetée sur les jours restants.
                    </Text>
                  </View>
                  <View style={{ padding: 10, borderRadius: 12, borderWidth: 1, borderColor: colors.border }}>
                    <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text }}>2. Historique mensuel</Text>
                    <Text style={{ fontSize: 12, color: colors.textMuted, marginTop: 2, lineHeight: 17 }}>
                      Lorsqu’un historique existe sur les 1 ou 2 mois précédents, il lisse la projection en début de mois.
                    </Text>
                  </View>
                  <View style={{ padding: 10, borderRadius: 12, borderWidth: 1, borderColor: colors.border }}>
                    <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text }}>3. Indice de confiance</Text>
                    <Text style={{ fontSize: 12, color: colors.textMuted, marginTop: 2, lineHeight: 17 }}>
                      Basé sur le nombre réel de jours ayant enregistré des ventes ce mois-ci et sur votre recul historique.
                    </Text>
                  </View>
                </View>
              )}

              <TouchableOpacity
                onPress={() => setInsightInfoModal(null)}
                style={{
                  marginTop: 16,
                  backgroundColor: colors.primary,
                  borderRadius: 12,
                  paddingVertical: 10,
                  alignItems: 'center',
                }}
              >
                <Text style={{ color: '#fff', fontWeight: '700', fontSize: 13 }}>Compris</Text>
              </TouchableOpacity>
            </TouchableOpacity>
          </TouchableOpacity>
        </Modal>
      )}
      <SaleDetailModal
        sale={selectedSale}
        onClose={() => setSelectedSale(null)}
        formatDate={formatDate}
        onSaleUpdated={(updatedSale) => {
          setSelectedSale(updatedSale);
          void loadData();
        }}
      />
    </LinearGradient>
  );
}


const getStyles = (colors: any, glassStyle: any, screenWidth: number = 375) => {
  const isCompact = screenWidth <= 400;
  const isVeryCompact = screenWidth < 360;
  const horizontalPadding = isCompact ? Spacing.sm : Spacing.md;
  const kpiGap = isCompact ? Spacing.sm : Spacing.md;
  const kpiCardWidth = (screenWidth - horizontalPadding * 2 - kpiGap) / 2;

  return StyleSheet.create({
  gradient: { flex: 1 },
  container: { flex: 1 },
  content: {
    padding: horizontalPadding,
    paddingTop: (isCompact ? Spacing.md : Spacing.xl) + (Platform.OS === 'ios' ? 28 : 14),
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: Spacing.lg,
  },
  iconBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(255,255,255,0.1)',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.15)',
  },
  loadingContainer: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  headerSection: { marginBottom: isCompact ? Spacing.md : Spacing.lg, paddingHorizontal: isCompact ? 0 : Spacing.xs },
  dashboardHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  dashboardHeaderCopy: {
    flex: 1,
    minWidth: 0,
    paddingRight: Spacing.xs,
  },
  dashboardHeaderActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flexShrink: 0,
  },
  accountSwitcherIconButton: {
    marginTop: Spacing.md,
    width: 44,
    height: 44,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.glassBorder,
    backgroundColor: colors.glass,
    justifyContent: 'center',
    alignItems: 'center',
    alignSelf: 'flex-start',
  },
  greeting: { fontSize: isVeryCompact ? FontSize.lg : FontSize.xl, fontWeight: '700', color: colors.text },
  username: { fontSize: FontSize.md, color: colors.textSecondary },
  avatar: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.glass },
  subGreeting: { fontSize: isCompact ? FontSize.xs : FontSize.sm, color: colors.textSecondary, marginTop: 4 },
  kpiGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: kpiGap, marginBottom: isCompact ? Spacing.md : Spacing.lg },
  kpiCard: {
    width: kpiCardWidth,
    marginBottom: Spacing.xs,
  },
  sectionTitle: { fontSize: isCompact ? FontSize.md : FontSize.lg, fontWeight: '700', color: colors.text, marginBottom: Spacing.md },
  reportMetricCard: { padding: 12, borderRadius: 12, borderWidth: 1, backgroundColor: colors.glass },
  reportMetricValue: { fontSize: 22, fontWeight: '800' },
  reportMetricLabel: { fontSize: 11, color: colors.textMuted, fontWeight: '600', marginTop: 2 },
  statusSection: { backgroundColor: colors.bgMid, borderRadius: BorderRadius.lg, padding: Spacing.md, marginBottom: Spacing.md },
  statusRow: { flexDirection: 'row', gap: Spacing.sm },
  abcContainer: { flexDirection: 'row', justifyContent: 'space-between', gap: Spacing.sm, marginBottom: Spacing.sm },
  abcCard: { ...glassStyle, flex: 1, padding: Spacing.sm, backgroundColor: colors.glass },
  abcClass: { fontSize: FontSize.sm, fontWeight: 'bold', marginBottom: 2 },
  abcCount: { fontSize: FontSize.md, fontWeight: '700', color: colors.text },
  abcDesc: { fontSize: 10, color: colors.textMuted, marginTop: 2 },
  abcFooter: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', paddingVertical: Spacing.sm, gap: Spacing.xs },
  abcFooterText: { color: colors.primaryLight, fontSize: FontSize.sm, fontWeight: '600' },
  abcHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: Spacing.md },
  abcTitle: { fontSize: FontSize.lg, fontWeight: '700', color: colors.text },
  abcBadge: { backgroundColor: colors.primary + '20', paddingHorizontal: Spacing.md, paddingVertical: Spacing.xs, borderRadius: BorderRadius.full },
  abcBadgeText: { color: colors.primaryLight, fontSize: FontSize.xs, fontWeight: '700' },
  seeMoreBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
    paddingVertical: Spacing.md, marginTop: Spacing.xs,
  },
  seeMoreText: { color: colors.primary, fontSize: FontSize.sm, fontWeight: '600' },
  abcChartPlaceholder: { height: 180, justifyContent: 'center', alignItems: 'center', backgroundColor: colors.glass, borderRadius: BorderRadius.md, borderStyle: 'dashed', borderWidth: 1, borderColor: colors.divider },
  abcDetailRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: Spacing.md, paddingTop: Spacing.md, borderTopWidth: 1, borderTopColor: colors.divider },
  abcDetailItem: { alignItems: 'center' },
  abcDetailLabel: { fontSize: FontSize.xs, color: colors.textSecondary, marginBottom: 4 },
  abcDetailValue: { fontSize: FontSize.sm, color: colors.text, fontWeight: '700' },
  abcDetailName: { fontSize: FontSize.sm, color: colors.text, flex: 1 },
  abcClassTitle: { fontSize: FontSize.md, fontWeight: '700', color: colors.text, marginBottom: Spacing.xs },
  statusBadge: { flex: 1, alignItems: 'center', padding: Spacing.sm, borderRadius: BorderRadius.sm, borderWidth: 1, borderColor: colors.glassBorder, backgroundColor: colors.glass },
  statusCount: { fontSize: FontSize.lg, fontWeight: '700', color: colors.text },
  statusLabelRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 2, marginTop: 4 },
  statusLabel: { flexShrink: 1, fontSize: FontSize.xs, color: colors.textSecondary, textAlign: 'center' },
  section: { ...glassStyle, padding: Spacing.md, marginBottom: Spacing.md },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, marginBottom: Spacing.md },
  criticalItem: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: Spacing.sm, borderBottomWidth: 1, borderBottomColor: colors.divider },
  criticalInfo: { flex: 1 },
  criticalName: { fontSize: FontSize.md, fontWeight: '600', color: colors.text },
  criticalQty: { fontSize: FontSize.sm, color: colors.textSecondary, marginTop: 2 },
  criticalBadge: { paddingHorizontal: Spacing.sm, paddingVertical: Spacing.xs, borderRadius: BorderRadius.sm },
  criticalBadgeText: { fontSize: FontSize.xs, fontWeight: '700' },
  alertItem: { flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.sm, paddingVertical: Spacing.sm, borderBottomWidth: 1, borderBottomColor: colors.divider },
  alertInfo: { flex: 1 },
  alertTitle: { fontSize: FontSize.sm, fontWeight: '600', color: colors.text },
  alertMessage: { fontSize: FontSize.xs, color: colors.textSecondary, marginTop: 2 },
  badge: { backgroundColor: colors.danger, borderRadius: BorderRadius.full, paddingHorizontal: 8, paddingVertical: 2 },
  badgeText: { color: '#FFF', fontSize: 10, fontWeight: 'bold' },
  actionRow: { flexDirection: 'row', gap: Spacing.sm, marginTop: Spacing.sm },
  actionButton: { flex: 1, ...glassStyle, padding: Spacing.md, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: Spacing.sm },
  actionButtonText: { fontSize: FontSize.sm, fontWeight: '600', color: colors.text },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.7)', justifyContent: 'flex-end' },
  modalContent: { backgroundColor: colors.bgMid, borderTopLeftRadius: BorderRadius.xl, borderTopRightRadius: BorderRadius.xl, padding: Spacing.lg, maxHeight: '85%' },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: Spacing.md },
  modalTitle: { fontSize: FontSize.lg, fontWeight: '700', color: colors.text },
  modalSubtitle: { fontSize: FontSize.sm, color: colors.textSecondary, marginBottom: Spacing.md },
  countInput: {
    borderWidth: 1,
    borderColor: colors.glassBorder,
    backgroundColor: colors.inputBg,
    color: colors.text,
    borderRadius: BorderRadius.md,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.md,
    fontSize: FontSize.md,
    marginBottom: Spacing.md,
  },
  countModalActions: {
    flexDirection: 'row',
    gap: Spacing.sm,
  },
  countModalCancelButton: {
    flex: 1,
    borderWidth: 1,
    borderColor: colors.glassBorder,
    borderRadius: BorderRadius.md,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: Spacing.md,
    backgroundColor: colors.glass,
  },
  countModalCancelText: {
    color: colors.textSecondary,
    fontSize: FontSize.sm,
    fontWeight: '700',
  },
  countModalValidateButton: {
    flex: 1,
    borderRadius: BorderRadius.md,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: Spacing.md,
    backgroundColor: colors.primary,
  },
  countModalValidateText: {
    color: '#fff',
    fontSize: FontSize.sm,
    fontWeight: '800',
  },
  modalScroll: { maxHeight: 600 },
  emptyText: { fontSize: FontSize.sm, color: colors.textMuted, textAlign: 'center', paddingVertical: Spacing.xl },
  filterRow: { flexDirection: 'row', gap: Spacing.sm, marginBottom: Spacing.md },
  filterChip: { paddingHorizontal: Spacing.md, paddingVertical: Spacing.sm, borderRadius: BorderRadius.full, backgroundColor: colors.glass, borderWidth: 1, borderColor: colors.glassBorder },
  filterChipActive: { backgroundColor: colors.primary + '30', borderColor: colors.primary },
  filterChipText: { fontSize: FontSize.sm, color: colors.textSecondary },
  filterChipTextActive: { color: colors.primaryLight, fontWeight: '600' },
  movementItem: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, paddingVertical: Spacing.sm, borderBottomWidth: 1, borderBottomColor: colors.divider },
  movementIcon: { width: 36, height: 36, borderRadius: 18, justifyContent: 'center', alignItems: 'center' },
  movementInfo: { flex: 1 },
  movementQty: { fontSize: FontSize.md, fontWeight: '600', color: colors.text },
  movementReason: { fontSize: FontSize.sm, color: colors.textSecondary, marginTop: 2 },
  movementDate: { fontSize: FontSize.xs, color: colors.textMuted, marginTop: 2 },
  statsSection: { marginBottom: Spacing.lg },
  statsSectionTitle: { fontSize: FontSize.sm, fontWeight: '700', color: colors.primaryLight, marginBottom: Spacing.sm, textTransform: 'uppercase', letterSpacing: 1 },
  statsRow: { flexDirection: 'row', gap: Spacing.sm },
  statsCard: { flex: 1, ...glassStyle, padding: Spacing.md, alignItems: 'center' },
  statsCardValue: { fontSize: FontSize.lg, fontWeight: '700', color: colors.text },
  statsCardLabel: { fontSize: FontSize.xs, color: colors.textSecondary, marginTop: Spacing.xs, textAlign: 'center' },
  barRow: { flexDirection: 'row', alignItems: 'center', marginBottom: Spacing.sm },
  barLabel: { width: 80, fontSize: FontSize.xs, color: colors.textSecondary, marginRight: Spacing.sm },
  barTrack: { flex: 1, height: 16, backgroundColor: colors.glass, borderRadius: 8, overflow: 'hidden' },
  barFill: { height: '100%', borderRadius: 8 },
  barValue: { width: 36, fontSize: FontSize.xs, color: colors.text, textAlign: 'right', marginLeft: Spacing.sm, fontWeight: '600' },
  topProductRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, paddingVertical: Spacing.sm, borderBottomWidth: 1, borderBottomColor: colors.divider },
  topProductRank: { fontSize: FontSize.md, fontWeight: '700', color: colors.primary, width: 28 },
  topProductName: { fontSize: FontSize.md, fontWeight: '600', color: colors.text },
  topProductSub: { fontSize: FontSize.xs, color: colors.textSecondary, marginTop: 2 },
  topProductValue: { fontSize: FontSize.md, fontWeight: '700', color: colors.success },
  inventoryContainer: { backgroundColor: colors.glass, borderRadius: BorderRadius.lg, padding: Spacing.md, marginTop: Spacing.xs },
  inventoryItem: { flexDirection: 'row', alignItems: 'center', paddingVertical: Spacing.md, borderBottomWidth: 1, borderBottomColor: colors.divider },
  inventoryProductName: { color: colors.text, fontSize: FontSize.md, fontWeight: '600' },
  inventoryMeta: { color: colors.textSecondary, fontSize: FontSize.xs, marginTop: 2 },
  countButton: { backgroundColor: colors.primary, paddingHorizontal: Spacing.md, paddingVertical: Spacing.sm, borderRadius: BorderRadius.md },
  countButtonText: { color: colors.text, fontSize: FontSize.sm, fontWeight: '700' },
  generateBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', paddingVertical: Spacing.md, marginTop: Spacing.xs },
  generateBtnText: { color: colors.primary, fontSize: FontSize.sm, fontWeight: '600', marginLeft: Spacing.xs },
  sectionContainer: { marginTop: Spacing.lg, marginBottom: Spacing.xs },
  horizontalScroll: { paddingRight: Spacing.lg },
  stockUrgencyCard: { ...glassStyle, padding: Spacing.md, marginRight: Spacing.sm, width: 160, borderLeftWidth: 4, borderLeftColor: colors.danger },
  urgencyName: { fontSize: FontSize.sm, fontWeight: '700', color: colors.text, marginBottom: 4 },
  urgencyQty: { fontSize: FontSize.xs, fontWeight: '600' },
  recentSalesList: { gap: Spacing.sm },
  recentSaleItem: { ...glassStyle, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: Spacing.md },
  saleInfo: { flex: 1 },
  saleDate: { fontSize: FontSize.sm, fontWeight: '600', color: colors.text },
  saleItemsCount: { fontSize: FontSize.xs, color: colors.textSecondary, marginTop: 2 },
  saleAmount: { fontSize: FontSize.md, fontWeight: '700', color: colors.primaryLight },
  orderButton: { backgroundColor: colors.primary, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: Spacing.xs, paddingVertical: 8, borderRadius: BorderRadius.md },
  orderButtonText: { color: '#FFF', fontSize: 12, fontWeight: 'bold' },
  reorderScroll: { gap: Spacing.md, paddingBottom: Spacing.sm },
  reorderCard: { ...glassStyle, width: 200, padding: Spacing.md, backgroundColor: colors.glass },
  reorderStatus: { position: 'absolute', top: 0, left: 0, bottom: 0, width: 4, borderTopLeftRadius: BorderRadius.lg, borderBottomLeftRadius: BorderRadius.lg },
  reorderName: { fontSize: FontSize.md, fontWeight: 'bold', color: colors.text, marginBottom: 4 },
  reorderMeta: { fontSize: 12, color: colors.textSecondary, marginBottom: 2 },
  reorderSuggest: { fontSize: 14, color: colors.primaryLight, fontWeight: '600', marginBottom: Spacing.md },
});
};

