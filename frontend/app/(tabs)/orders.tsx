import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTabReselect } from '../../hooks/useTabReselect';
import { useTranslation } from 'react-i18next';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  RefreshControl,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  Modal,
  Alert,
  Platform,
  Share,
  DeviceEventEmitter,
  Linking,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import {
  orders as ordersApi,
  ecommerce as ecommerceApi,
  accounting as accountingApi,
  ratings as ratingsApi,
  suppliers as suppliersApi,
  products as productsApi,
  returns as returnsApi,
  creditNotes as creditNotesApi,
  stores as storesApi,
  ai as aiApi,
  OrderWithDetails,
  OrderFull,
  Supplier,
  Product,
  ReturnData,
  ReturnItem,
  CreditNote,
  Store,
  InvoiceScanResult,
  ApiError,
} from '../../services/api';
import { Spacing, BorderRadius, FontSize } from '../../constants/theme';
import { useTheme } from '../../contexts/ThemeContext';
import ScreenGuide from '../../components/ScreenGuide';
import KeyboardAwareModal from '../../components/KeyboardAwareModal';
import { GUIDES } from '../../constants/guides';
import { useFirstVisit } from '../../hooks/useFirstVisit';
import OrderCreationModal from '../../components/OrderCreationModal';
import OrderStatusProgressBar from '../../components/OrderStatusProgressBar';
import DeliveryConfirmationModal from '../../components/DeliveryConfirmationModal';
import PeriodSelector, { Period } from '../../components/PeriodSelector';
import { generateAndSharePdf, generatePurchaseOrderPdf } from '../../utils/pdfReports';
import { formatCurrency, formatCurrencyDecimal, formatMinorCurrency, formatUserCurrency, formatNumber, getCurrencySymbol } from '../../utils/format';
import DenkmaShipModal from '../../components/DenkmaShipModal';
import BoxtalOrderCard from '../../components/BoxtalOrderCard';
import SupplierDebtCard from '../../components/SupplierDebtCard';
import { boxtalDelivery } from '../../utils/boxtalShipping';
import { canConfirmPayment, canRefundStripe, canUndoPayment, deliveryPaymentQuestion, minorToEuroInput, nextStep, orderStatusLabel, parseEuroToMinor, paymentState, reservationState, stripeCancelBlocked, stripePaidMinor, stripeRefundRemainingMinor, stripeRefundedMinor, unpaidReadyWarning } from '../../utils/orderPayment';
import { ActionGlow, OrderActionButton } from '../../components/EcommerceOrderUi';
import { amountDue, canShipWithDenkma, collectionCode, denkmaCustomerWhatsappUrl, denkmaDelivery, denkmaDestination, denkmaState } from '../../utils/denkmaShipping';
import { useAuth } from '../../contexts/AuthContext';
import PremiumGate from '../../components/PremiumGate';
import AccessDenied from '../../components/AccessDenied';
import { useDrawer } from '../../contexts/DrawerContext';
import EcommerceOverview from '../../components/EcommerceOverview';
import { isEcommerceWorkspaceAccount } from '../../utils/accountRouting';
import KeyboardOverlay from '../../components/KeyboardOverlay';
import { getActiveLocale } from '../../utils/activeLocale';

// Sans option, l'écran montre les commandes clients en ligne ; `supplierOrders` affiche les commandes et retours fournisseurs.
export default function OrdersScreen({ ecommerceWorkspace: requestedEcommerceWorkspace = false, supplierOrders = false }: { ecommerceWorkspace?: boolean; supplierOrders?: boolean } = {}) {
  const { colors, glassStyle } = useTheme();
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const { user, isSuperAdmin } = useAuth();
  const { setDrawerContent } = useDrawer();
  const insets = useSafeAreaInsets();
  // Réappuyer sur l'onglet actif remonte en haut, ou recharge si l'écran est déjà en haut.
  const scrollRef = useRef<ScrollView>(null);
  const trackTabScroll = useTabReselect(scrollRef, () => onRefresh());
  const ecommerceWorkspace = requestedEcommerceWorkspace || (
    Platform.OS !== 'web' && !supplierOrders && isEcommerceWorkspaceAccount(user)
  );
  const styles = getStyles(colors, glassStyle, ecommerceWorkspace);

  const STATUS_CONFIG: Record<string, { label: string; color: string; icon: keyof typeof Ionicons.glyphMap }> = {
    pending: { label: t('orders.pending'), color: colors.warning, icon: 'time-outline' },
    confirmed: { label: t('orders.confirmed'), color: colors.info, icon: 'checkmark-circle-outline' },
    shipped: { label: t('orders.shipped'), color: colors.info, icon: 'airplane-outline' },
    partially_delivered: { label: t('orders.partially_delivered'), color: '#FF9800', icon: 'layers-outline' },
    delivered: { label: t('orders.delivered'), color: colors.success, icon: 'checkmark-done-outline' },
    cancelled: { label: t('orders.cancelled'), color: colors.danger, icon: 'close-circle-outline' },
  };

  const NEXT_STATUS: Record<string, string> = {
    pending: 'confirmed',
    confirmed: 'shipped',
    shipped: 'delivered',
    partially_delivered: 'delivered',
  };

  const [orderList, setOrderList] = useState<OrderWithDetails[]>([]);
  // Commandes fournisseurs chargées par pages (les plus récentes d'abord) : total côté serveur et page suivante.
  const [orderTotal, setOrderTotal] = useState(0);
  const [loadingMoreOrders, setLoadingMoreOrders] = useState(false);
  const [currentStore, setCurrentStore] = useState<Store | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const lastLoadedAtRef = useRef(0);
  const FOCUS_TTL_MS = 60_000;
  const [showGuide, setShowGuide] = useState(false);
  const [accessDenied, setAccessDenied] = useState(false);
  const { isFirstVisit, markSeen } = useFirstVisit('orders');

  useEffect(() => {
    if (isFirstVisit) setShowGuide(true);
  }, [isFirstVisit]);

  const [statusFilter, setStatusFilter] = useState<string | null>(null);
  const [supplierFilter, setSupplierFilter] = useState<string | null>(null);
  const [orderSearch, setOrderSearch] = useState('');
  const [returnStatusFilter, setReturnStatusFilter] = useState<string | null>(null);
  const [showControlsPanel, setShowControlsPanel] = useState(false);
  const [selectedPeriod, setSelectedPeriod] = useState<Period>(30);
  const [startDate, setStartDate] = useState<string>('');
  const [endDate, setEndDate] = useState<string>('');
  const [appliedStart, setAppliedStart] = useState<string>('');
  const [appliedEnd, setAppliedEnd] = useState<string>('');
  const [filterSuppliers, setFilterSuppliers] = useState<any[]>([]);
  const [suppliersLoading, setSuppliersLoading] = useState(false);

  // Detail modal
  const [showDetailModal, setShowDetailModal] = useState(false);
  const [detailOrder, setDetailOrder] = useState<OrderFull | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [showAllDetailItems, setShowAllDetailItems] = useState(false);

  // Create order modal
  const [showCreateModal, setShowCreateModal] = useState(false);

  // AI Invoice Scanner
  const [scanLoading, setScanLoading] = useState(false);
  const [scanResult, setScanResult] = useState<InvoiceScanResult | null>(null);
  const [showScanResult, setShowScanResult] = useState(false);

  // Delivery confirmation modal (marketplace)
  const [deliveryOrderId, setDeliveryOrderId] = useState<string | null>(null);
  const [deliveryAutoLinkRequest, setDeliveryAutoLinkRequest] = useState<{
    token: string;
    catalogId: string;
    productId: string;
    stockAlreadyRecorded?: boolean;
  } | null>(null);

  // Rating modal
  const [showRatingModal, setShowRatingModal] = useState(false);
  const [ratingOrderId, setRatingOrderId] = useState('');
  const [ratingSupplierUserId, setRatingSupplierUserId] = useState('');
  const [ratingScore, setRatingScore] = useState(0);
  const [ratingComment, setRatingComment] = useState('');
  const [ratingSaving, setRatingSaving] = useState(false);
  const [showHistoryModal, setShowHistoryModal] = useState(false);

  // Partial delivery modal
  const [showPartialModal, setShowPartialModal] = useState(false);
  const [partialOrder, setPartialOrder] = useState<OrderFull | null>(null);
  const [partialQuantities, setPartialQuantities] = useState<Record<string, string>>({});
  const [partialActualUnitPrices, setPartialActualUnitPrices] = useState<Record<string, string>>({});
  const [partialNotes, setPartialNotes] = useState('');
  const [partialSaving, setPartialSaving] = useState(false);

  // Main tab: 'orders' | 'returns'
  const [selectedTab, setActiveTab] = useState<'orders' | 'returns' | 'web'>('orders');

  // Returns
  const [returnsList, setReturnsList] = useState<ReturnData[]>([]);
  const [returnsLoading, setReturnsLoading] = useState(false);
  const [creditNotesList, setCreditNotesList] = useState<CreditNote[]>([]);
  const [webOrderRows, setWebOrders] = useState<any[]>([]);
  const [webOrdersLoading, setWebOrdersLoading] = useState(false);
  const [webOrdersError, setWebOrdersError] = useState(false);
  const [webStatus, setWebStatus] = useState('all');
  const [webOrderCount, setWebOrdersTotal] = useState(0);
  const [ecommerceRefreshKey, setEcommerceRefreshKey] = useState(0);
  const [ecommerceView, setEcommerceView] = useState<'orders' | 'stats'>('orders');
  const webOrdersRequestRef = useRef(0);
  const webOrdersOffsetRef = useRef(0);
  const webOrdersStatusRef = useRef<string | null>(null);
  const webOrdersMatchFilter = !ecommerceWorkspace || webOrdersStatusRef.current === webStatus;
  const webOrders = webOrdersMatchFilter ? webOrderRows : [];
  const webOrdersTotal = webOrdersMatchFilter ? webOrderCount : 0;
  const webOrderDetailRequestRef = useRef(0);
  const [selectedWebOrder, setSelectedWebOrder] = useState<any | null>(null);
  const [showWebOrderDetailModal, setShowWebOrderDetailModal] = useState(false);
  // Commande en cours d'expédition avec Denkma (fenêtre ouverte depuis le détail).
  const [denkmaShipOrder, setDenkmaShipOrder] = useState<any | null>(null);
  // Remboursement Stripe : commande visée, montant saisi en euros, étape de confirmation.
  // La clé d'idempotence identifie une tentative (commande + montant) : un réessai après échec
  // réutilise la même clé, donc le même remboursement, jamais un second.
  const [refundOrder, setRefundOrder] = useState<any | null>(null);
  const [refundAmountInput, setRefundAmountInput] = useState('');
  const [refundConfirming, setRefundConfirming] = useState(false);
  const [refundBusy, setRefundBusy] = useState(false);
  const [refundError, setRefundError] = useState<string | null>(null);
  const refundAttemptRef = useRef<{ orderId: string; amountMinor: number; key: string } | null>(null);

  // Create return modal
  const [showReturnModal, setShowReturnModal] = useState(false);
  const [returnType, setReturnType] = useState<'supplier' | 'customer'>('supplier');
  const [returnOrderId, setReturnOrderId] = useState('');
  const [returnSupplierId, setReturnSupplierId] = useState('');
  const [returnItems, setReturnItems] = useState<ReturnItem[]>([]);
  const [returnNotes, setReturnNotes] = useState('');
  const [returnSaving, setReturnSaving] = useState(false);
  const [returnProducts, setReturnProducts] = useState<Product[]>([]);
  const [returnProductSearch, setReturnProductSearch] = useState('');

  // Return detail
  const [showReturnDetailModal, setShowReturnDetailModal] = useState(false);
  const [returnDetail, setReturnDetail] = useState<ReturnData | null>(null);
  const [completingReturn, setCompletingReturn] = useState(false);
  const [sharingPdf, setSharingPdf] = useState(false);
  const [preSelectedProductId, setPreSelectedProductId] = useState<string | null>(null);
  const handledReminderRef = useRef<string | null>(null);
  const handledDeliveryProductRef = useRef<string | null>(null);
  const {
    order_id: orderIdParam,
    tab: tabParam,
    source: sourceParam,
    product_id: productIdParam,
    reminder_type: reminderTypeParam,
    delivery_order_id: deliveryOrderIdParam,
    delivery_catalog_id: deliveryCatalogIdParam,
    delivery_product_id: deliveryProductIdParam,
    delivery_link_token: deliveryLinkTokenParam,
    view: viewParam,
  } = useLocalSearchParams<{
    order_id?: string;
    tab?: string;
    source?: string;
    product_id?: string;
    reminder_type?: string;
    delivery_order_id?: string;
    delivery_catalog_id?: string;
    delivery_product_id?: string;
    delivery_link_token?: string;
    view?: string;
  }>();

  // Lien direct « Voir mes statistiques » depuis les réglages marketing.
  useEffect(() => { if (viewParam === 'stats') setEcommerceView('stats'); }, [viewParam]);
  const ecommerceOnly = ecommerceWorkspace || !supplierOrders;
  const activeTab = ecommerceOnly ? 'web' : (selectedTab === 'web' ? 'orders' : selectedTab);
  const ordersGuide = ecommerceWorkspace ? GUIDES.ecommerce : supplierOrders ? GUIDES.orders : GUIDES.onlineOrders;
  // Un lien vers une commande fournisseur (notification, rappel de réapprovisionnement, réception) ouvre l'écran fournisseurs.
  const isWebLink = tabParam === 'web' || sourceParam === 'ecommerce';
  const supplierTarget = !supplierOrders && !ecommerceWorkspace && Boolean(
    (orderIdParam && !isWebLink) || (productIdParam && !isWebLink) || deliveryOrderIdParam || tabParam === 'supplier'
  );
  const webStatusLabels: Record<string, string> = {
    all: t('orders_screen.historique_complet'), pending: t('orders_screen.en_attente'), confirmed: t('orders_screen.confirmees'),
    preparing: t('orders_screen.en_preparation'), ready: t('orders_screen.pretes'), delivered: t('orders_screen.terminees'), cancelled: t('orders_screen.annulees'),
  };
  const visibleWebOrders = ecommerceWorkspace && orderSearch.trim()
    ? webOrders.filter((order) => [order.order_number, order.customer_name, order.customer_phone, order.customer_email]
      .some((value) => String(value || '').toLocaleLowerCase().includes(orderSearch.trim().toLocaleLowerCase())))
    : webOrders;

  const confirmDiscardChanges = (onConfirm: () => void) => {
    Alert.alert(
      t('common.unsaved_changes_title'),
      t('common.unsaved_changes_message'),
      [
        { text: t('common.stay'), style: 'cancel' },
        { text: t('common.leave_without_saving'), style: 'destructive', onPress: onConfirm },
      ]
    );
  };

  const hasPartialChanges = () => {
    if (partialNotes.trim()) return true;
    if (Object.values(partialActualUnitPrices).some((value) => String(value || '').trim())) return true;
    return Object.values(partialQuantities).some((value) => String(value || '').trim());
  };

  const hasReturnChanges = () => {
    if (returnNotes.trim()) return true;
    if (returnProductSearch.trim()) return true;
    if (returnOrderId.trim()) return true;
    if (returnSupplierId.trim()) return true;
    return returnItems.length > 0;
  };

  const requestClosePartialModal = () => {
    if (!hasPartialChanges()) {
      setShowPartialModal(false);
      return;
    }
    confirmDiscardChanges(() => setShowPartialModal(false));
  };

  const requestCloseReturnModal = () => {
    if (!hasReturnChanges()) {
      setShowReturnModal(false);
      return;
    }
    confirmDiscardChanges(() => setShowReturnModal(false));
  };

  const orderQueryArgs = useCallback(() => {
    const start = selectedPeriod === 'custom' ? appliedStart : undefined;
    const end = selectedPeriod === 'custom' ? appliedEnd : undefined;
    const days = typeof selectedPeriod === 'number' ? selectedPeriod : undefined;
    return [
      statusFilter ?? undefined,
      supplierFilter ?? undefined,
      start || (days ? new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString() : undefined),
      end,
    ] as const;
  }, [statusFilter, supplierFilter, selectedPeriod, appliedStart, appliedEnd]);

  const loadMoreOrders = useCallback(async () => {
    if (loadingMoreOrders) return;
    setLoadingMoreOrders(true);
    try {
      const response = await ordersApi.list(...orderQueryArgs(), orderList.length, 50);
      const known = new Set(orderList.map((order) => order.order_id));
      setOrderList([...orderList, ...(response.items || []).filter((order) => !known.has(order.order_id))]);
      setOrderTotal(Number(response.total ?? 0));
    } catch { /* la liste actuelle reste affichée */ }
    finally {
      setLoadingMoreOrders(false);
    }
  }, [loadingMoreOrders, orderList, orderQueryArgs]);

  const loadData = useCallback(async () => {
    try {
      const start = selectedPeriod === 'custom' ? appliedStart : undefined;
      const end = selectedPeriod === 'custom' ? appliedEnd : undefined;
      const days = typeof selectedPeriod === 'number' ? selectedPeriod : undefined;

      // Note: Backend handle 'days' if start_date/end_date are absent. 
      // But we can just convert everything to dates for consistency if preferred.
      // For now, let's just pass start/end if custom is selected.

      const [ordersRes, storesRes] = await Promise.all([
        ordersApi.list(
          statusFilter ?? undefined,
          supplierFilter ?? undefined,
          start || (days ? new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString() : undefined),
          end
        ),
        storesApi.list()
      ]);

      setOrderList(ordersRes.items ?? ordersRes as any);
      setOrderTotal(Number((ordersRes as any).total ?? (ordersRes.items ?? (ordersRes as any)).length ?? 0));

      const stores = storesRes as any;
      if (user?.active_store_id) {
        const active = stores.find((s: any) => s.store_id === user.active_store_id);
        if (active) setCurrentStore(active);
      }
    } catch (error) {
      if (error instanceof ApiError && error.status === 403) {
        setAccessDenied(true);
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
      lastLoadedAtRef.current = Date.now();
    }
  }, [statusFilter, supplierFilter, selectedPeriod, appliedStart, appliedEnd]);

  const changePeriod = (period: Period) => {
    if (period !== 'custom') {
      setAppliedStart('');
      setAppliedEnd('');
    }
    setSelectedPeriod(period);
  };

  const handleApplyCustomDates = (start: string, end: string) => {
    setAppliedStart(start);
    setAppliedEnd(end);
    setLoading(true);
  };

  const loadSuppliers = useCallback(async () => {
    setSuppliersLoading(true);
    try {
      const result = await ordersApi.getFilterSuppliers();
      setFilterSuppliers(result);
    } catch {
      // silently fail
    } finally {
      setSuppliersLoading(false);
    }
  }, []);

  const loadReturns = useCallback(async () => {
    setReturnsLoading(true);
    try {
      const [retRes, cnRes] = await Promise.all([
        returnsApi.list(),
        creditNotesApi.list(),
      ]);
      setReturnsList(retRes.items ?? retRes as any);
      setCreditNotesList(cnRes.items ?? cnRes as any);
    } catch {
      // silently fail
    } finally {
      setReturnsLoading(false);
    }
  }, []);

  const loadWebOrders = useCallback(async (append = false) => {
    const request = ++webOrdersRequestRef.current;
    const sameFilter = webOrdersStatusRef.current === webStatus;
    const loadNextPage = ecommerceWorkspace && append && sameFilter;
    const offset = loadNextPage ? webOrdersOffsetRef.current : 0;
    setWebOrdersLoading(true);
    setWebOrdersError(false);
    if (ecommerceWorkspace && !sameFilter) {
      setWebOrders([]);
      setWebOrdersTotal(0);
    }
    try {
      const result = ecommerceWorkspace
        ? await ecommerceApi.listOrders(webStatus, offset)
        : await ecommerceApi.listOrders();
      if (request !== webOrdersRequestRef.current) return;
      const items = result.items || [];
      webOrdersStatusRef.current = webStatus;
      webOrdersOffsetRef.current = offset + items.length;
      setWebOrdersTotal(result.total);
      setWebOrders((previous) => loadNextPage ? [...previous, ...items] : items);
      // La pastille de l'onglet E-com se recalcule après chaque chargement de la liste.
      DeviceEventEmitter.emit('ecommerce:orders-changed');
    } catch {
      if (request !== webOrdersRequestRef.current) return;
      if (!ecommerceWorkspace && !append) setWebOrders([]);
      setWebOrdersError(true);
    } finally {
      if (request === webOrdersRequestRef.current) setWebOrdersLoading(false);
    }
  }, [ecommerceWorkspace, webStatus]);

  async function openWebOrderDetail(orderId: string) {
    const request = ++webOrderDetailRequestRef.current;
    setActiveTab('web');
    setShowWebOrderDetailModal(true);
    setSelectedWebOrder(ecommerceWorkspace ? webOrders.find((order) => order.order_id === orderId) || null : null);
    try {
      const order = await ecommerceApi.getOrder(orderId);
      if (request === webOrderDetailRequestRef.current) setSelectedWebOrder(order);
    } catch {
      if (request !== webOrderDetailRequestRef.current) return;
      Alert.alert(t('common.error'), t('orders_screen.impossible_d_ouvrir_la_commande_e'));
      setShowWebOrderDetailModal(false);
    }
  }

  const updateWebOrderStatus = async (orderId: string, status: string, paid?: boolean) => {
    try {
      await ecommerceApi.updateOrderStatus(orderId, status, paid);
      await loadWebOrders();
      if (ecommerceWorkspace) setEcommerceRefreshKey((value) => value + 1);
    } catch (err: any) {
      Alert.alert(t('common.error'), err?.message || t('orders_screen.impossible_de_mettre_a_jour_la'));
    }
  };

  // « Paiement reçu » : le client a payé le commerçant ; une commande nouvelle est confirmée du même geste.
  const updateWebOrderPayment = async (orderId: string, paid: boolean) => {
    try {
      const { order: updated } = await ecommerceApi.updateOrderPayment(orderId, paid);
      setSelectedWebOrder((current: any) => (current?.order_id === updated.order_id ? updated : current));
      await loadWebOrders();
      if (ecommerceWorkspace) setEcommerceRefreshKey((value) => value + 1);
    } catch (err: any) {
      Alert.alert(t('common.error'), err?.message || t('orders_screen.impossible_de_mettre_a_jour_le'));
    }
  };

  const openStripeRefund = (order: any) => {
    const remaining = stripeRefundRemainingMinor(order);
    setRefundOrder(order);
    // Aucun montant inventé : la saisie part du reste remboursable réel de la commande.
    setRefundAmountInput(remaining !== null ? minorToEuroInput(remaining) : '');
    setRefundConfirming(false);
    setRefundError(null);
  };

  const closeStripeRefund = () => {
    if (refundBusy) return;
    setRefundOrder(null);
    setRefundConfirming(false);
    setRefundError(null);
  };

  const submitStripeRefund = async () => {
    if (!refundOrder || refundBusy) return;
    const amountMinor = parseEuroToMinor(refundAmountInput);
    const remaining = stripeRefundRemainingMinor(refundOrder);
    if (amountMinor === null) { setRefundError(t('stripe_refund.invalid_amount')); setRefundConfirming(false); return; }
    if (remaining !== null && amountMinor > remaining) {
      setRefundError(t('stripe_refund.exceeds', { amount: formatMinorCurrency(remaining) }));
      setRefundConfirming(false);
      return;
    }
    const attempt = refundAttemptRef.current;
    const key = attempt && attempt.orderId === refundOrder.order_id && attempt.amountMinor === amountMinor
      ? attempt.key
      : `stockman-refund-${refundOrder.order_id}-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
    refundAttemptRef.current = { orderId: refundOrder.order_id, amountMinor, key };
    setRefundBusy(true);
    setRefundError(null);
    try {
      const result = await ecommerceApi.refundOrderWithStripe(refundOrder.order_id, { amount_minor: amountMinor }, key);
      refundAttemptRef.current = null;
      const updated = result.order;
      if (updated) setSelectedWebOrder((current: any) => (current?.order_id === updated.order_id ? updated : current));
      setRefundOrder(null);
      setRefundConfirming(false);
      await loadWebOrders();
      if (ecommerceWorkspace) setEcommerceRefreshKey((value) => value + 1);
      Alert.alert(t('stripe_refund.title'), t('stripe_refund.success', { amount: formatMinorCurrency(amountMinor) }));
    } catch (err: any) {
      // La tentative garde sa clé : réessayer reprend le même remboursement.
      setRefundError(err?.message || t('stripe_refund.error'));
    } finally {
      setRefundBusy(false);
    }
  };

  // Annuler une commande payée par carte attend le remboursement intégral du client.
  const requestCancelWebOrder = (order: any, done?: () => void) => {
    if (!stripeCancelBlocked(order)) {
      void updateWebOrderStatus(order.order_id, 'cancelled').then(() => done?.());
      return;
    }
    Alert.alert(t('stripe_refund.cancel_blocked_title'), t('stripe_refund.cancel_blocked_desc'), [
      { text: t('stripe_refund.stay'), style: 'cancel' },
      { text: t('stripe_refund.cancel_blocked_refund'), onPress: () => { done?.(); openStripeRefund(order); } },
    ]);
  };

  // « Prête » fait venir le livreur : le commerçant est prévenu si le client devait payer avant et ne l'a pas fait.
  const markWebOrderReady = (order: any, done?: () => void) => {
    const proceed = async () => {
      await updateWebOrderStatus(order.order_id, 'ready');
      if (!denkmaDelivery(order)) { done?.(); return; }
      // Livraison Denkma : la commande reste ouverte pour afficher le code à donner au livreur.
      try {
        const fresh = await ecommerceApi.getOrder(order.order_id);
        setSelectedWebOrder((current: any) => (current?.order_id === fresh.order_id ? fresh : current));
      } catch {
        done?.();
      }
    };
    const warning = unpaidReadyWarning(order);
    if (!warning) { void proceed(); return; }
    Alert.alert(t('orders_screen.paiement_non_recu'), warning, [
      { text: t('orders_screen.attendre_le_paiement'), style: 'cancel' },
      { text: t('orders_screen.continuer'), onPress: () => { void proceed(); } },
    ]);
  };

  // « Livrer » : sans paiement confirmé, la vente est enregistrée à crédit, sauf si le client a payé à la réception.
  const deliverWebOrder = (order: any, done?: () => void) => {
    const deliver = (paid?: boolean) => { void updateWebOrderStatus(order.order_id, 'delivered', paid).then(() => done?.()); };
    const question = deliveryPaymentQuestion(order);
    if (!question) { deliver(); return; }
    Alert.alert(t('orders_screen.livrer_la_commande'), question, [
      { text: t('orders_screen.retour'), style: 'cancel' },
      { text: t('orders_screen.vente_a_credit'), onPress: () => deliver(false) },
      { text: t('orders_screen.le_client_a_paye'), onPress: () => deliver(true) },
    ]);
  };

  const runWebOrderStep = (order: any, action: string | null, done?: () => void) => {
    if (action === 'payment') { void updateWebOrderPayment(order.order_id, true); return; }
    if (action === 'ready') { markWebOrderReady(order, done); return; }
    if (action === 'deliver') { deliverWebOrder(order, done); return; }
    if (action === 'confirm') {
      void updateWebOrderStatus(order.order_id, 'confirmed').then(() => done?.());
    }
    if (action === 'prepare') {
      void updateWebOrderStatus(order.order_id, 'preparing').then(() => done?.());
    }
  };

  // En euros, les centimes comptent (paiement par carte) : les totaux gardent leurs décimales.
  const formatOrderAmount = (amount: number) => (
    (user?.currency || '').toUpperCase() === 'EUR' ? formatCurrencyDecimal(amount, 'EUR') : formatCurrency(amount, user?.currency)
  );

  const paymentToneColor = (tone: string) => (tone === 'success' ? colors.success : tone === 'danger' ? colors.danger : tone === 'warning' ? colors.warning : tone === 'progress' ? colors.primary : colors.textMuted);

  // Register drawer menu items
  useFocusEffect(
    useCallback(() => {
      if (ecommerceOnly) {
        setDrawerContent(t('orders_screen.commandes_en_ligne'), [
          { label: t('common.refresh', 'Actualiser'), icon: 'refresh-outline', onPress: onRefresh },
        ]);
        return;
      }
      setDrawerContent(t('orders.supplier_title', 'Commandes fournisseurs'), [
        { label: t('orders.new_order', 'Nouvelle commande'), icon: 'add-circle-outline', onPress: () => setShowCreateModal(true) },
        { label: t('orders.returns_credit_notes'), icon: 'arrow-undo-outline', onPress: () => setActiveTab('returns') },
        { label: t('orders.history', 'Historique'), icon: 'time-outline', onPress: () => setShowHistoryModal(true) },
        { label: t('planner.title'), icon: 'calendar-outline', onPress: () => router.push('/(tabs)/planner' as any), plan: 'enterprise' },
      ]);
    }, [ecommerceOnly, ecommerceWorkspace, loadWebOrders, router, setDrawerContent, t])
  );

  useFocusEffect(
    useCallback(() => {
      if (ecommerceOnly) {
        setAccessDenied(false);
        void loadWebOrders().finally(() => { setLoading(false); setRefreshing(false); });
        return () => { webOrdersRequestRef.current += 1; };
      }
      if (Date.now() - lastLoadedAtRef.current < FOCUS_TTL_MS) return;
      loadData();
      loadSuppliers();
      loadReturns();
    }, [ecommerceOnly, loadData, loadSuppliers, loadReturns, loadWebOrders, user?.user_id])
  );

  useEffect(() => {
    const orderId = typeof orderIdParam === 'string' ? orderIdParam : undefined;
    const source = typeof sourceParam === 'string' ? sourceParam : undefined;
    const productId = typeof productIdParam === 'string' ? productIdParam : undefined;
    const reminderType = typeof reminderTypeParam === 'string' ? reminderTypeParam : undefined;

    if (supplierTarget) {
      const params: Record<string, string> = {};
      if (orderId) params.order_id = orderId;
      if (productId) params.product_id = productId;
      if (reminderType) params.reminder_type = reminderType;
      if (source) params.source = source;
      if (typeof deliveryOrderIdParam === 'string') {
        params.delivery_order_id = deliveryOrderIdParam;
        params.delivery_catalog_id = String(deliveryCatalogIdParam || '');
        params.delivery_product_id = String(deliveryProductIdParam || '');
        params.delivery_link_token = String(deliveryLinkTokenParam || '');
      }
      // Vide les paramètres de cet onglet pour qu'un retour sur « Commandes » ne renvoie pas vers les fournisseurs.
      router.setParams({ order_id: undefined, product_id: undefined, reminder_type: undefined, delivery_order_id: undefined, delivery_catalog_id: undefined, delivery_product_id: undefined, delivery_link_token: undefined, tab: undefined } as any);
      router.replace({ pathname: '/(tabs)/supplier-orders', params } as any);
      return;
    }

    if (!orderId && !productId) return;

    const reminderKey = `${orderId || ''}|${productId || ''}|${reminderType || ''}`;
    if (handledReminderRef.current === reminderKey) return;
    handledReminderRef.current = reminderKey;

    if (orderId) {
      if (!supplierOrders) {
        openWebOrderDetail(orderId);
        return;
      }
      setActiveTab('orders');
      openDetailModal(orderId);
      return;
    }

    setActiveTab('orders');
    if (productId && reminderType === 'replenishment') {
      setPreSelectedProductId(productId);
      setShowCreateModal(true);
    }
  }, [ecommerceOnly, loadWebOrders, orderIdParam, productIdParam, reminderTypeParam, sourceParam, supplierOrders, supplierTarget, tabParam]);

  useEffect(() => {
    const orderId = typeof deliveryOrderIdParam === 'string' ? deliveryOrderIdParam : undefined;
    const catalogId = typeof deliveryCatalogIdParam === 'string' ? deliveryCatalogIdParam : undefined;
    const productId = typeof deliveryProductIdParam === 'string' ? deliveryProductIdParam : undefined;
    const token = typeof deliveryLinkTokenParam === 'string' ? deliveryLinkTokenParam : undefined;

    if (!supplierOrders || !orderId || !catalogId || !productId || !token) return;

    const linkKey = `${token}:${orderId}:${catalogId}:${productId}`;
    if (handledDeliveryProductRef.current === linkKey) return;
    handledDeliveryProductRef.current = linkKey;

    setActiveTab('orders');
    setShowDetailModal(false);
    setDeliveryOrderId(orderId);
    setDeliveryAutoLinkRequest({
      token: linkKey,
      catalogId,
      productId,
      stockAlreadyRecorded: true,
    });
  }, [deliveryCatalogIdParam, deliveryLinkTokenParam, deliveryOrderIdParam, deliveryProductIdParam, supplierOrders]);

  function onRefresh() {
    setRefreshing(true);
    if (ecommerceOnly) {
      if (ecommerceWorkspace) setEcommerceRefreshKey((value) => value + 1);
      void loadWebOrders().finally(() => setRefreshing(false));
      return;
    }
    loadData();
  }

  async function openDetailModal(orderId: string) {
    setShowDetailModal(true);
    setDetailLoading(true);
    setShowAllDetailItems(false);
    setDetailOrder(null);
    try {
      const result = await ordersApi.get(orderId);
      setDetailOrder(result);
    } catch {
      Alert.alert(t('common.error'), t('orders.update_error'));
      setShowDetailModal(false);
    } finally {
      setDetailLoading(false);
    }
  }

  async function handleAdvanceStatus(orderId: string, currentStatus: string, isConnected?: boolean) {
    const next = NEXT_STATUS[currentStatus];
    if (!next) return;

    // For marketplace orders going to "delivered", open delivery confirmation modal
    if (next === 'delivered' && isConnected) {
      setDeliveryOrderId(orderId);
      return;
    }

    try {
      await ordersApi.updateStatus(orderId, next);
      loadData();
    } catch {
      Alert.alert(t('common.error'), t('orders.update_error'));
    }
  }

  async function handleCancel(orderId: string) {
    try {
      await ordersApi.updateStatus(orderId, 'cancelled');
      loadData();
    } catch {
      Alert.alert(t('common.error'), t('orders.cancel_error'));
    }
  }

  function handleCreateProductFromDelivery(suggestion: {
    catalog_id: string;
    catalog_name: string;
    catalog_category: string;
    catalog_subcategory: string;
    quantity: number;
    unit_price: number;
  }) {
    if (!deliveryOrderId) return;

    const sourceOrder = detailOrder?.order_id === deliveryOrderId
      ? detailOrder
      : orderList.find((order) => order.order_id === deliveryOrderId);

    router.push({
      pathname: '/(tabs)/products',
      params: {
        prefill_source: 'delivery_reception',
        prefill_token: String(Date.now()),
        prefill_name: suggestion.catalog_name,
        prefill_category: suggestion.catalog_category || '',
        prefill_subcategory: suggestion.catalog_subcategory || '',
        prefill_purchase_price: String(suggestion.unit_price || 0),
        prefill_quantity: String(suggestion.quantity || 0),
        prefill_supplier_id: sourceOrder?.supplier_id || '',
        delivery_order_id: deliveryOrderId,
        delivery_catalog_id: suggestion.catalog_id,
      },
    } as any);
  }

  async function openPartialDelivery(orderId: string) {
    try {
      const order = await ordersApi.get(orderId);
      setPartialOrder(order);
      const initQtys: Record<string, string> = {};
      for (const item of order.items || []) {
        const received = order.received_items?.[item.item_id] ?? 0;
        initQtys[item.item_id] = received.toString();
      }
      setPartialQuantities(initQtys);
      setPartialActualUnitPrices({});
      setPartialNotes('');
      setShowPartialModal(true);
    } catch {
      Alert.alert(t('common.error'), t('orders.update_error'));
    }
  }

  async function submitPartialDelivery() {
    if (!partialOrder) return;

    const performSubmit = async () => {
      setPartialSaving(true);
      try {
        const items = Object.entries(partialQuantities).map(([item_id, qty]) => {
          const rawActualUnitPrice = String(partialActualUnitPrices[item_id] || '').trim();
          const parsedActualUnitPrice = parseFloat(rawActualUnitPrice.replace(',', '.'));
          return {
            item_id,
            received_quantity: parseInt(qty) || 0,
            actual_unit_price: Number.isFinite(parsedActualUnitPrice) ? parsedActualUnitPrice : undefined,
          };
        });
        await ordersApi.receivePartial(partialOrder.order_id, items, partialNotes || undefined);
        setShowPartialModal(false);
        setShowDetailModal(false);
        loadData();
      } catch {
        Alert.alert(t('common.error'), t('orders.update_error'));
      } finally {
        setPartialSaving(false);
      }
    };

    const msg = t('orders.confirm_partial_delivery');

    if (Platform.OS === 'web') {
      if (window.confirm(msg)) {
        await performSubmit();
      }
    } else {
      Alert.alert(
        t('orders.confirmation'),
        msg,
        [
          { text: t('common.cancel'), style: "cancel" },
          { text: t('common.confirm'), onPress: performSubmit }
        ]
      );
    }
  }

  async function openCreateReturn(fromOrder?: OrderFull) {
    try {
      const prodsRes = await productsApi.list();
      setReturnProducts(prodsRes.items ?? prodsRes as any);
    } catch { /* ignore */ }

    if (fromOrder) {
      setReturnType('supplier');
      setReturnOrderId(fromOrder.order_id);
      setReturnSupplierId(fromOrder.supplier_id);
      setReturnItems(
        fromOrder.items.map((item) => ({
          product_id: item.product_id,
          product_name: item.product?.name || item.product_name || t('orders.product'),
          quantity: 0,
          unit_price: item.unit_price,
          reason: '',
        }))
      );
    } else {
      setReturnType('supplier');
      setReturnOrderId('');
      setReturnSupplierId('');
      setReturnItems([]);
    }
    setReturnNotes('');
    setShowReturnModal(true);
  }

  function addReturnProduct(product: Product) {
    if (returnItems.find((i) => i.product_id === product.product_id)) return;
    setReturnItems((prev) => [
      ...prev,
      { product_id: product.product_id, product_name: product.name, quantity: 1, unit_price: product.selling_price, reason: '' },
    ]);
    setReturnProductSearch('');
  }

  function updateReturnItem(index: number, field: keyof ReturnItem, value: any) {
    setReturnItems((prev) => prev.map((item, i) => (i === index ? { ...item, [field]: value } : item)));
  }

  function removeReturnItem(index: number) {
    setReturnItems((prev) => prev.filter((_, i) => i !== index));
  }

  async function submitReturn() {
    const validItems = returnItems.filter((i) => i.quantity > 0);
    if (validItems.length === 0) {
      Alert.alert(t('common.error'), t('orders.add_at_least_one_item'));
      return;
    }
    setReturnSaving(true);
    try {
      await returnsApi.create({
        order_id: returnOrderId || undefined,
        supplier_id: returnSupplierId || undefined,
        items: validItems,
        type: returnType,
        notes: returnNotes || undefined,
      });
      setShowReturnModal(false);
      loadReturns();
      Alert.alert(t('common.success'), t('orders.return_created_success'));
    } catch (error) {
      console.error(error);
      Alert.alert(t('common.error'), t('orders.create_return_error'));
    } finally {
      setReturnSaving(false);
    }
  }

  async function openReturnDetail(returnId: string) {
    try {
      const ret = await returnsApi.get(returnId);
      setReturnDetail(ret);
      setShowReturnDetailModal(true);
    } catch {
      Alert.alert(t('common.error'), t('orders.update_error'));
    }
  }

  async function handleSendPurchaseOrder(order: OrderFull) {
    try {
      const purchase = await ordersApi.purchaseOrder(order.order_id);
      await Share.share({ title: t('supplier_experience.purchase_order_title'), message: purchase.text });
    } catch {
      Alert.alert(t('common.error'), t('orders.update_error'));
    }
  }

  async function handleShareOrderPdf(order: OrderFull) {
    if (!currentStore) {
      Alert.alert(t('common.error'), t('orders.store_config_missing'));
      return;
    }
    setSharingPdf(true);
    try {
      await generatePurchaseOrderPdf(order, currentStore, user?.currency);
    } catch (error) {
      console.error(error);
      alert(t('orders.pdf_error'));
    } finally {
      setSharingPdf(false);
    }
  }

  async function completeReturn(returnId: string) {
    const performComplete = async () => {
      setCompletingReturn(true);
      try {
        const result = await returnsApi.complete(returnId);
        Alert.alert(t('common.success'), t('orders.return_completed_credit_note_generated'));
        setShowReturnDetailModal(false);
        loadReturns();
      } catch (error) {
        console.error(error);
        Alert.alert(t('common.error'), t('orders.complete_return_error'));
      } finally {
        setCompletingReturn(false);
      }
    };

    const msg = t('orders.confirm_complete_return');

    if (Platform.OS === 'web') {
      if (window.confirm(msg)) {
        await performComplete();
      }
    } else {
      Alert.alert(
        t('orders.confirmation'),
        msg,
        [
          { text: t('common.cancel'), style: "cancel" },
          { text: t('common.confirm'), onPress: performComplete }
        ]
      );
    }
  }

  async function handleScanInvoice() {
    Alert.alert(
      t('orders.scan_invoice_title'),
      t('orders.scan_invoice_desc'),
      [
        {
          text: t('common.camera'),
          onPress: async () => {
            const permission = await ImagePicker.requestCameraPermissionsAsync();
            if (!permission.granted) return;
            const result = await ImagePicker.launchCameraAsync({
              mediaTypes: ImagePicker.MediaTypeOptions.Images,
              quality: 0.8,
              base64: true,
            });
            if (!result.canceled && result.assets[0].base64) {
              processInvoiceImage(result.assets[0].base64);
            }
          },
        },
        {
          text: t('common.gallery'),
          onPress: async () => {
            const result = await ImagePicker.launchImageLibraryAsync({
              mediaTypes: ImagePicker.MediaTypeOptions.Images,
              quality: 0.8,
              base64: true,
            });
            if (!result.canceled && result.assets[0].base64) {
              processInvoiceImage(result.assets[0].base64);
            }
          },
        },
        { text: t('common.cancel'), style: 'cancel' },
      ]
    );
  }

  async function processInvoiceImage(base64: string) {
    setScanLoading(true);
    try {
      const result = await aiApi.scanInvoice(base64, i18n.language);
      if (result.error || !result.items || result.items.length === 0) {
        Alert.alert(t('orders.scan_result_title'), t('orders.scan_no_items'));
        return;
      }
      setScanResult(result);
      setShowScanResult(true);
    } catch {
      Alert.alert(t('common.error'), t('orders.scan_error'));
    } finally {
      setScanLoading(false);
    }
  }

  async function exportOrdersPdf() {
    const statusLabels: Record<string, string> = {
      pending: t('orders.pending'), confirmed: t('orders.confirmed'), shipped: t('orders.shipped'),
      partially_delivered: t('orders.partially_delivered'), delivered: t('orders.delivered'), cancelled: t('orders.cancelled'),
    };
    const totalAmount = orderList.reduce((s, o) => s + o.total_amount, 0);
    const delivered = orderList.filter((o) => o.status === 'delivered').length;
    const pending = orderList.filter((o) => o.status === 'pending' || o.status === 'confirmed').length;

    try {
      await generateAndSharePdf({
        storeName: currentStore?.name || 'Mon Commerce',
        reportTitle: t('orders.export_pdf_title'),
        subtitle: t('orders.export_pdf_subtitle', { count: orderList.length }),
        kpis: [
          { label: t('orders.kpi_total_orders'), value: orderList.length.toString() },
          { label: t('orders.kpi_total_amount'), value: formatCurrency(totalAmount, user?.currency) },
          { label: t('orders.kpi_delivered'), value: delivered.toString(), color: '#4CAF50' },
          { label: t('orders.kpi_pending'), value: pending.toString(), color: '#FF9800' },
        ],
        sections: [{
          title: t('orders.export_pdf_list_title'),
          headers: [t('common.date'), t('orders.supplier'), t('orders.items'), t('orders.status'), t('common.amount')],
          alignRight: [4],
          rows: orderList.map((o) => [
            new Date(o.created_at).toLocaleDateString(getActiveLocale()),
            o.supplier_name,
            o.items_preview?.join(', ') || '...',
            statusLabels[o.status] || o.status,
            formatCurrency(o.total_amount, user?.currency),
          ]),
        }],
      });
    } catch {
      Alert.alert(t('common.error'), t('orders.update_error'));
    }
  }

  function formatDate(dateStr: string) {
    return new Date(dateStr).toLocaleDateString(getActiveLocale(), {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  }

  const filteredOrders = useMemo(() => {
    const q = orderSearch.trim().toLowerCase();
    if (!q) return orderList;
    return orderList.filter((order) => {
      const haystack = [
        order.order_id,
        order.supplier_name,
        order.notes,
        ...(order.items_preview || []),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [orderList, orderSearch]);

  const filteredReturns = useMemo(() => {
    const q = orderSearch.trim().toLowerCase();
    return returnsList.filter((ret) => {
      const matchesStatus = !returnStatusFilter || ret.status === returnStatusFilter;
      const haystack = [
        ret.return_id,
        ret.supplier_name,
        ret.notes,
        ...(ret.items || []).map((item) => item.product_name),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      const matchesSearch = !q || haystack.includes(q);
      return matchesStatus && matchesSearch;
    });
  }, [returnsList, orderSearch, returnStatusFilter]);

  const activeOrderFilterCount = (() => {
    let count = 0;
    if (statusFilter) count += 1;
    if (supplierFilter) count += 1;
    if (selectedPeriod !== 30) count += 1;
    if (selectedPeriod === 'custom' && (appliedStart || appliedEnd)) count += 1;
    return count;
  })();

  const orderPanelSummary = activeTab === 'orders'
    ? `${activeOrderFilterCount > 0 ? t('orders_screen.active_filters', { count: activeOrderFilterCount }) : t('orders_screen.aucun_filtre_avance')}${selectedPeriod === 30 ? ` • ${t('orders_screen.last_30_days')}` : ''}`
    : `${returnStatusFilter ? t('orders_screen.statut_filtre') : t('orders_screen.tous_les_retours')}${orderSearch ? ` • ${t('orders_screen.search_active')}` : ''}`;

  const orderFilterSnapshot = useMemo(() => {
    let count = 0;
    if (statusFilter) count += 1;
    if (supplierFilter) count += 1;
    if (selectedPeriod !== 30) count += 1;
    if (selectedPeriod === 'custom' && (appliedStart || appliedEnd)) count += 1;
    return count;
  }, [appliedEnd, appliedStart, selectedPeriod, statusFilter, supplierFilter]);

  function openRating(order: OrderFull) {
    if (!order.supplier_user_id) return;
    setRatingOrderId(order.order_id);
    setRatingSupplierUserId(order.supplier_user_id);
    setRatingScore(0);
    setRatingComment('');
    setShowRatingModal(true);
  }

  async function submitRating() {
    if (ratingScore === 0) return;
    setRatingSaving(true);
    try {
      await ratingsApi.create(ratingSupplierUserId, {
        order_id: ratingOrderId,
        score: ratingScore,
        comment: ratingComment.trim() || undefined,
      });
      setShowRatingModal(false);
      Alert.alert(t('orders.thanks'), t('orders.rating_saved'));
    } catch {
      Alert.alert(t('common.error'), t('orders.rating_error'));
    } finally {
      setRatingSaving(false);
    }
  }

  const effectivePlan = user?.effective_plan || user?.plan || '';
  const accessPhase = user?.subscription_access_phase || 'active';
  const canOpenDuringBillingFollowUp = ['active', 'grace', 'restricted', 'read_only'].includes(accessPhase);
  const isLocked = !isSuperAdmin && user?.role !== 'supplier' && (!['starter', 'pro', 'enterprise'].includes(effectivePlan) || !canOpenDuringBillingFollowUp);

  if (accessDenied) {
    return <AccessDenied onRetry={() => { setAccessDenied(false); loadData(); }} />;
  }

  if (loading && !isLocked) {
    return (
      <LinearGradient colors={[colors.bgDark, colors.bgMid, colors.bgLight]} style={styles.gradient}>
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color={colors.primary} />
        </View>
        <ScreenGuide
          visible={showGuide}
          onClose={() => { setShowGuide(false); markSeen(); }}
          title={ordersGuide.title}
          steps={ordersGuide.steps}
        />
      </LinearGradient>
    );
  }

  return (
    <PremiumGate
      featureName={t('premium.features.orders.title')}
      description={t('premium.features.orders.desc')}
      benefits={t('premium.features.orders.benefits', { returnObjects: true }) as string[]}
      icon="cart-outline"
      locked={isLocked}
    >
      <LinearGradient colors={[colors.bgDark, colors.bgMid, colors.bgLight]} style={styles.gradient}>
        <ScrollView
          ref={scrollRef}
          style={styles.container}
          contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + Spacing.xl }]}
          keyboardShouldPersistTaps="handled"
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />}
          onScroll={trackTabScroll}
          scrollEventThrottle={100}
        >
          <View style={[styles.headerRow, { paddingTop: insets.top }]}>
            <View>
              <Text style={styles.pageTitle}>{ecommerceWorkspace ? 'E-com' : ecommerceOnly ? t('orders_screen.commandes_en_ligne') : t('orders.supplier_title', 'Commandes fournisseurs')}</Text>
              <Text style={styles.subtitle}>
                {activeTab === 'orders'
                  ? t('orders.orders_count', { count: orderList.length })
                  : activeTab === 'returns'
                  ? t('orders.returns_count', { count: returnsList.length })
                  : t('orders_screen.ecom_orders_count', { count: ecommerceWorkspace ? webOrdersTotal : webOrders.length })}
              </Text>
            </View>
            <View style={styles.headerActionsRow}>
              {!ecommerceOnly && <View style={styles.headerActionsGrid}>
                <TouchableOpacity
                  style={[styles.headerActionChip, { backgroundColor: colors.primary + '15', borderColor: colors.primary + '30' }]}
                  onPress={handleScanInvoice}
                  disabled={scanLoading}
                >
                  {scanLoading ? (
                    <ActivityIndicator size="small" color={colors.primary} />
                  ) : (
                    <Ionicons name="scan-outline" size={20} color={colors.primary} />
                  )}
                  <Text numberOfLines={1} style={[styles.headerActionText, { color: colors.primary }]}>{t('orders_screen.importer_facture')}</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.headerActionChip} onPress={exportOrdersPdf}>
                  <Ionicons name="document-text-outline" size={20} color={colors.text} />
                  <Text numberOfLines={1} style={styles.headerActionText}>{t('orders_screen.exporter')}</Text>
                </TouchableOpacity>
              </View>}
              <View style={styles.headerActionsGrid}>
                <TouchableOpacity style={styles.headerActionChip} onPress={() => setShowGuide(true)}>
                  <Ionicons name="help-circle-outline" size={20} color={colors.text} />
                  <Text numberOfLines={1} style={styles.headerActionText}>{t('orders_screen.guide')}</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.headerActionChip, styles.headerPrimaryActionChip]}
                  onPress={() => {
                    if (activeTab === 'orders') {
                      setPreSelectedProductId(null);
                      setShowCreateModal(true);
                      return;
                    }
                    if (activeTab === 'web') {
                      if (ecommerceWorkspace) onRefresh();
                      else void loadWebOrders();
                      return;
                    }
                    openCreateReturn();
                  }}
                >
                  <Ionicons name={ecommerceOnly ? 'refresh-outline' : 'add'} size={20} color="#fff" />
                  <Text numberOfLines={1} style={styles.headerPrimaryActionText}>
                    {activeTab === 'orders' ? t('orders_screen.nouvelle_commande') : activeTab === 'web' ? 'Actualiser' : t('orders_screen.nouveau_retour')}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>

          {/* Tab switcher */}
          {!ecommerceOnly && <View style={{ flexDirection: 'row', marginBottom: Spacing.md, gap: Spacing.sm }}>
            <TouchableOpacity
              style={[
                styles.filterChip,
                activeTab === 'orders' && styles.filterChipActive,
                { flex: 1, justifyContent: 'center' },
              ]}
              onPress={() => setActiveTab('orders')}
            >
              <Ionicons name="cart-outline" size={16} color={activeTab === 'orders' ? colors.primaryLight : colors.textMuted} style={{ marginRight: 6 }} />
              <Text style={[styles.filterText, activeTab === 'orders' && styles.filterTextActive]}>{t('orders.title')}</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[
                styles.filterChip,
                activeTab === 'returns' && styles.filterChipActive,
                { flex: 1, justifyContent: 'center' },
              ]}
              onPress={() => { setActiveTab('returns'); loadReturns(); }}
            >
              <Ionicons name="return-down-back-outline" size={16} color={activeTab === 'returns' ? colors.primaryLight : colors.textMuted} style={{ marginRight: 6 }} />
              <Text style={[styles.filterText, activeTab === 'returns' && styles.filterTextActive]}>{t('orders.returns_credit_notes')}</Text>
              {returnsList.filter((r) => r.status === 'pending').length > 0 && (
                <View style={{ backgroundColor: colors.warning, borderRadius: 10, width: 20, height: 20, justifyContent: 'center', alignItems: 'center', marginLeft: 6 }}>
                  <Text style={{ color: '#fff', fontSize: 10, fontWeight: '700' }}>
                    {returnsList.filter((r) => r.status === 'pending').length}
                  </Text>
                </View>
              )}
            </TouchableOpacity>
          </View>}

          {ecommerceWorkspace && <>
            <View accessibilityRole="tablist" style={{ flexDirection: 'row', marginBottom: Spacing.md, gap: Spacing.sm }}>
              {([
                ['orders', 'Commandes', 'receipt-outline'],
                ['stats', 'Statistiques', 'stats-chart-outline'],
              ] as const).map(([view, label, icon]) => <TouchableOpacity
                key={view}
                accessibilityRole="tab"
                accessibilityState={{ selected: ecommerceView === view }}
                style={[styles.filterChip, { flex: 1, minHeight: 48, justifyContent: 'center', gap: 6 }, ecommerceView === view && styles.filterChipActive]}
                onPress={() => setEcommerceView(view)}
              >
                <Ionicons name={icon} size={18} color={ecommerceView === view ? colors.primaryLight : colors.textMuted} />
                <Text style={[styles.filterText, { flexShrink: 1 }, ecommerceView === view && styles.filterTextActive]}>{label}</Text>
              </TouchableOpacity>)}
            </View>
            {ecommerceView === 'stats' && <EcommerceOverview refreshKey={ecommerceRefreshKey} onOpenOrders={() => setEcommerceView('orders')} />}
          </>}

          {ecommerceWorkspace && ecommerceView === 'orders' && <>
            <Text style={{ color: colors.text, fontSize: 18, fontWeight: '700', marginBottom: Spacing.sm }}>{t('orders_screen.commandes_recentes')}</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: Spacing.sm, paddingBottom: Spacing.md }}>
              {Object.entries(webStatusLabels).map(([status, label]) => <TouchableOpacity
                key={status}
                accessibilityRole="button"
                accessibilityState={{ selected: webStatus === status }}
                style={[styles.filterChip, { minHeight: 48 }, webStatus === status && styles.filterChipActive]}
                onPress={() => setWebStatus(status)}
              >
                <Text style={[styles.filterText, webStatus === status && styles.filterTextActive]}>{label}</Text>
              </TouchableOpacity>)}
            </ScrollView>
          </>}

          {(!ecommerceWorkspace || ecommerceView === 'orders') && <View
            style={[
              styles.formInput,
              {
                flexDirection: 'row',
                alignItems: 'center',
                gap: 8,
                marginBottom: Spacing.md,
                paddingVertical: 0,
                height: 48,
              },
            ]}
          >
            <Ionicons name="search-outline" size={18} color={colors.textMuted} />
            <TextInput
              style={{ flex: 1, color: colors.text, fontSize: FontSize.sm }}
              value={orderSearch}
              onChangeText={setOrderSearch}
              placeholder={activeTab === 'orders' ? t('orders.search_orders_placeholder', 'Rechercher une commande, un fournisseur ou un produit') : activeTab === 'web' ? t('orders_screen.rechercher_une_commande_e_com_ou') : t('orders.search_returns_placeholder', 'Rechercher un retour, un fournisseur ou un produit')}
              placeholderTextColor={colors.textMuted}
            />
            {orderSearch.length > 0 && (
              <TouchableOpacity onPress={() => setOrderSearch('')}>
                <Ionicons name="close-circle" size={18} color={colors.textMuted} />
              </TouchableOpacity>
            )}
          </View>}

          {activeTab !== 'web' && <TouchableOpacity
            style={styles.sectionToggleCard}
            onPress={() => setShowControlsPanel((current) => !current)}
            activeOpacity={0.85}
          >
            <View style={styles.sectionToggleCopy}>
              <Text style={styles.sectionToggleTitle}>{t('orders_screen.filtres')}</Text>
              <Text style={styles.sectionToggleDescription}>{orderPanelSummary}</Text>
            </View>
            <Ionicons
              name={showControlsPanel ? 'chevron-up-outline' : 'chevron-down-outline'}
              size={20}
              color={colors.textMuted}
            />
          </TouchableOpacity>}

          {activeTab === 'web' && (!ecommerceWorkspace || ecommerceView === 'orders') && (
            <View style={{ gap: Spacing.md }}>
              {ecommerceWorkspace && webOrdersError && <View style={styles.emptyState}>
                <Text style={styles.emptyTitle}>{t('orders.ecommerce_load_error')}</Text>
                <TouchableOpacity style={[styles.actionBtn, { minHeight: 48 }]} onPress={() => { void loadWebOrders(); }}><Text style={[styles.actionText, { color: colors.primary }]}>{t('common.retry')}</Text></TouchableOpacity>
              </View>}
              {(webOrdersLoading && (!ecommerceWorkspace || webOrders.length === 0))
                || (ecommerceWorkspace && !webOrdersMatchFilter && !webOrdersError) ? (
                <ActivityIndicator color={colors.primary} style={{ marginTop: Spacing.xl }} />
              ) : visibleWebOrders.length === 0 ? (
                (ecommerceWorkspace && webOrdersError ? null : <View style={styles.emptyState}>
                  <Ionicons name="globe-outline" size={64} color={colors.textMuted} />
                  <Text style={styles.emptyTitle}>{t('orders_screen.aucune_commande_e_com')}</Text>
                  <Text style={styles.emptyText}>{t('orders_screen.les_commandes_envoyees_depuis_le_site')}</Text>
                </View>)
              ) : visibleWebOrders.map((order) => {
                const step = nextStep(order);
                // Une commande qui attend un geste du commerçant est entourée d'un halo et porte « À faire ».
                const actionNeeded = Boolean(step?.action);
                return (
                <ActionGlow key={order.order_id} active={actionNeeded} color={colors.warning} label={actionNeeded ? t('orders_screen.to_do', { label: step?.label }) : undefined}>
                <TouchableOpacity
                  style={styles.orderCard}
                  activeOpacity={0.85}
                  onPress={() => {
                    if (ecommerceWorkspace) { void openWebOrderDetail(order.order_id); return; }
                    setSelectedWebOrder(order);
                    setShowWebOrderDetailModal(true);
                  }}
                >
                  <View style={styles.orderHeader}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.orderSupplier}>{order.order_number}</Text>
                      <Text style={styles.orderDate}>{order.customer_name} · {order.customer_phone || order.customer_email || t('orders_screen.contact_non_renseigne')}</Text>
                    </View>
                    <Text style={[styles.statusBadge, { color: colors.primary }]}>{orderStatusLabel(order.status)}</Text>
                  </View>
                  <View style={styles.orderDetails}>
                    <View style={styles.orderDetail}>
                      <Text style={styles.orderDetailLabel}>{t('orders_screen.articles')}</Text>
                      <Text style={styles.orderDetailValue}>{(order.items || []).length}</Text>
                    </View>
                    <View style={styles.orderDetail}>
                      <Text style={styles.orderDetailLabel}>{t('orders_screen.total')}</Text>
                      <Text style={styles.orderDetailValue}>{formatOrderAmount(amountDue(order))}</Text>
                    </View>
                  </View>
                  <Text style={[styles.orderDate, { color: paymentToneColor(paymentState(order).tone), fontWeight: '600' }]}>{paymentState(order).label}</Text>
                  {reservationState(order) ? <Text style={[styles.orderDate, { color: paymentToneColor(reservationState(order)!.tone), fontWeight: '600' }]}>{reservationState(order)!.label}</Text> : null}
                  {collectionCode(denkmaDelivery(order)) ? <Text style={[styles.orderDate, { color: colors.primary, fontWeight: '700' }]}>{t('orders_screen.code_a_donner_au_livreur')} {collectionCode(denkmaDelivery(order))}</Text> : null}
                  {order.customer_address ? <Text numberOfLines={1} style={styles.orderDate}>{order.customer_address}</Text> : null}
                  <Text style={[styles.orderDate, { marginTop: Spacing.xs }]}>{t('orders_screen.appuyez_pour_voir_les_details')}</Text>
                  <View style={styles.orderActions}>
                    {step?.action === 'payment' && <OrderActionButton variant="primary" color={colors.success} icon="checkmark-circle-outline" label={t('orders_screen.paiement_recu')} onPress={() => updateWebOrderPayment(order.order_id, true)} />}
                    {step?.action && step.action !== 'payment' && <OrderActionButton variant="primary" color={colors.primary} icon="arrow-forward-circle-outline" label={step.label} onPress={() => runWebOrderStep(order, step.action)} />}
                    {canRefundStripe(order) && <OrderActionButton variant="subtle" icon="arrow-undo-outline" label={t('stripe_refund.button')} onPress={() => openStripeRefund(order)} />}
                    {['pending', 'confirmed'].includes(order.status) && <OrderActionButton color={colors.danger} icon="close-outline" label={t('orders_screen.annuler')} onPress={() => requestCancelWebOrder(order)} />}
                  </View>
                </TouchableOpacity>
                </ActionGlow>
                );
              })}
              {ecommerceWorkspace && webOrders.length < webOrdersTotal && <TouchableOpacity
                accessibilityRole="button"
                disabled={webOrdersLoading}
                onPress={() => { void loadWebOrders(true); }}
                style={[styles.actionBtn, { minHeight: 48, alignSelf: 'center' }]}
              >
                {webOrdersLoading ? <ActivityIndicator color={colors.primary} /> : <Text style={[styles.actionText, { color: colors.primary }]}>{t('orders_screen.voir_plus_de_commandes')}</Text>}
              </TouchableOpacity>}
            </View>
          )}

          {activeTab === 'orders' && (<>
            {showControlsPanel && (
              <>
                {/* Date Filter */}
                <View style={{ marginBottom: Spacing.md, paddingHorizontal: Spacing.xs }}>
                  <PeriodSelector
                    selectedPeriod={selectedPeriod}
                    onSelectPeriod={changePeriod}
                    startDate={startDate}
                    endDate={endDate}
                    onApplyCustomDate={handleApplyCustomDates}
                  />
                </View>

                {/* Status filter */}
                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.filterScroll} contentContainerStyle={{ paddingHorizontal: 2 }}>
                  {['all', 'pending', 'confirmed', 'shipped', 'partially_delivered', 'delivered', 'cancelled'].map((f) => {
                    const isActive = f === 'all' ? statusFilter === null : statusFilter === f;
                    const cfg = f !== 'all' ? STATUS_CONFIG[f] : null;
                    return (
                      <TouchableOpacity
                        key={f}
                        style={[styles.filterChip, isActive && styles.filterChipActive]}
                        onPress={() => setStatusFilter(f === 'all' ? null : (f as any))}
                      >
                        {cfg && <View style={[styles.filterDot, { backgroundColor: cfg.color }]} />}
                        <Text style={[styles.filterText, isActive && styles.filterTextActive]}>
                          {f === 'all' ? t('common.all') : cfg?.label || f}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>

                {/* Supplier filter */}
                {filterSuppliers.length > 0 && (
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.filterScroll}>
                    <TouchableOpacity
                      style={[styles.filterChip, !supplierFilter && styles.filterChipActive]}
                      onPress={() => setSupplierFilter(null)}
                    >
                      <Ionicons name="people-outline" size={14} color={!supplierFilter ? colors.primaryLight : colors.textMuted} style={{ marginRight: 6 }} />
                      <Text style={[styles.filterText, !supplierFilter && styles.filterTextActive]}>{t('orders.all_suppliers')}</Text>
                    </TouchableOpacity>
                    {filterSuppliers.map((sup) => (
                      <TouchableOpacity
                        key={sup.id}
                        style={[styles.filterChip, supplierFilter === sup.id && styles.filterChipActive]}
                        onPress={() => setSupplierFilter(sup.id)}
                      >
                        {sup.is_connected && <Ionicons name="cart" size={12} color={supplierFilter === sup.id ? colors.primaryLight : colors.textMuted} style={{ marginRight: 4 }} />}
                        <Text style={[styles.filterText, supplierFilter === sup.id && styles.filterTextActive]}>
                          {sup.name}
                        </Text>
                      </TouchableOpacity>
                    ))}
                    {suppliersLoading && <ActivityIndicator size="small" color={colors.primary} style={{ marginLeft: 10 }} />}
                  </ScrollView>
                )}
              </>
            )}

            {/* Supplier Summary Card */}
            {supplierFilter && filteredOrders.length > 0 && (
              <View style={[styles.summaryCard, { backgroundColor: colors.primary + '10' }]}>
                <View style={styles.summaryHeader}>
                  <View>
                    <Text style={styles.summaryTitle}>{t('orders.summary_synthesis', { name: filteredOrders[0].supplier_name })}</Text>
                    <Text style={styles.summarySubtitle}>{t('orders.summary_desc')}</Text>
                  </View>
                  <TouchableOpacity
                    style={styles.summaryClearBtn}
                    onPress={() => setSupplierFilter(null)}
                  >
                    <Ionicons name="close-circle" size={20} color={colors.primary} />
                  </TouchableOpacity>
                </View>

                <View style={styles.summaryStats}>
                  <View style={styles.summaryStatItem}>
                    <Text style={styles.summaryStatLabel}>{t('orders.summary_volume')}</Text>
                    <Text style={[styles.summaryStatValue, { color: colors.primaryLight }]}>
                      {formatCurrency(filteredOrders.reduce((acc, o) => acc + o.total_amount, 0), user?.currency)}
                    </Text>
                  </View>
                  <View style={styles.summaryStatDivider} />
                  <View style={styles.summaryStatItem}>
                    <Text style={styles.summaryStatLabel}>{t('orders.summary_orders')}</Text>
                    <Text style={styles.summaryStatValue}>{filteredOrders.length}</Text>
                  </View>
                  <View style={styles.summaryStatDivider} />
                  <View style={styles.summaryStatItem}>
                    <Text style={styles.summaryStatLabel}>{t('orders.summary_last_act')}</Text>
                    <Text style={styles.summaryStatValue}>
                      {new Date(Math.max(...filteredOrders.map(o => new Date(o.created_at).getTime()))).toLocaleDateString(getActiveLocale(), { day: '2-digit', month: '2-digit' })}
                    </Text>
                  </View>
                </View>

                <TouchableOpacity
                  style={[styles.historyBtn, { backgroundColor: colors.primary }]}
                  onPress={() => setShowHistoryModal(true)}
                >
                  <Ionicons name="list" size={18} color="#FFF" />
                  <Text style={styles.historyBtnText}>{t('orders.view_detailed_history')}</Text>
                </TouchableOpacity>
              </View>
            )}

            {filteredOrders.length === 0 ? (
              <View style={styles.emptyState}>
                <Ionicons name="cart-outline" size={64} color={colors.textMuted} />
                <Text style={styles.emptyTitle}>{orderSearch ? t('common.no_results', 'Aucun résultat') : t('orders.no_orders')}</Text>
                <Text style={styles.emptyText}>
                  {orderSearch
                    ? t('orders.no_orders_search_desc', 'Essayez un autre mot-clé ou supprimez un filtre.')
                    : activeTab === 'orders'
                    ? t('orders.no_orders_desc')
                    : t('orders.no_orders_bulk_desc')}
                </Text>
              </View>
            ) : (
              filteredOrders.map((order) => {
                const config = STATUS_CONFIG[order.status] || STATUS_CONFIG.pending;
                const canAdvance = !!NEXT_STATUS[order.status];
                const canCancel = order.status === 'pending' || order.status === 'confirmed';

                return (
                  <TouchableOpacity
                    key={order.order_id}
                    style={styles.orderCard}
                    activeOpacity={0.7}
                    onPress={() => openDetailModal(order.order_id)}
                  >
                    <View style={styles.orderHeader}>
                      <View style={styles.orderInfo}>
                        <Text style={styles.orderSupplier}>{order.supplier_name}</Text>
                        <Text style={styles.orderDate}>{formatDate(order.created_at)}</Text>
                        {order.is_old_pending ? (
                          <Text style={[styles.orderDate, { color: colors.danger, fontWeight: '700' }]}>
                            {t('supplier_experience.old_pending_badge', { days: order.pending_age_days ?? 0 })}
                          </Text>
                        ) : null}
                      </View>
                      <View style={[styles.statusBadge, { backgroundColor: config.color + '20' }]}>
                        <Ionicons name={config.icon} size={14} color={config.color} />
                        <Text style={[styles.statusText, { color: config.color }]}>{config.label}</Text>
                      </View>
                    </View>

                    <OrderStatusProgressBar status={order.status} />

                    <View style={styles.orderDetails}>
                      <View style={styles.orderDetail}>
                        <Text style={styles.orderDetailLabel}>{t('orders.items')}</Text>
                        <Text style={styles.orderDetailValue}>
                          {order.items_preview?.join(', ') || '...'}
                        </Text>
                      </View>
                      <View style={styles.orderDetail}>
                        <Text style={styles.orderDetailLabel}>{t('common.total')}</Text>
                        <Text style={styles.orderDetailValue}>{formatCurrency(order.total_amount, user?.currency)}</Text>
                      </View>
                    </View>

                    {order.notes ? (
                      <Text style={styles.orderNotes}>{order.notes}</Text>
                    ) : null}

                    <View style={styles.orderActions}>
                      {order.status === 'shipped' && (
                        <TouchableOpacity
                          style={[styles.actionBtn, { backgroundColor: colors.success + '20', padding: 8, borderRadius: 8 }]}
                          onPress={() => handleAdvanceStatus(order.order_id, order.status, order.is_connected)}
                        >
                          <Ionicons name="checkmark-done-outline" size={16} color={colors.success} />
                          <Text style={[styles.actionText, { color: colors.success }]}>{t('orders.validate_receipt')}</Text>
                        </TouchableOpacity>
                      )}
                      {order.status !== 'delivered' && order.status !== 'cancelled' && order.status !== 'shipped' && (
                        <TouchableOpacity style={styles.actionBtn} onPress={() => handleAdvanceStatus(order.order_id, order.status, order.is_connected)}>
                          <Ionicons name="arrow-forward-outline" size={16} color={colors.primary} />
                          <Text style={[styles.actionText, { color: colors.primary }]}>
                            {order.status === 'pending' ? t('common.confirm') : t('orders.next')}
                          </Text>
                        </TouchableOpacity>
                      )}
                      {['shipped', 'partially_delivered'].includes(order.status) && (
                        <TouchableOpacity
                          style={[styles.actionBtn, { backgroundColor: '#FF9800' + '20', padding: 8, borderRadius: 8 }]}
                          onPress={() => openPartialDelivery(order.order_id)}
                        >
                          <Ionicons name="layers-outline" size={16} color="#FF9800" />
                          <Text style={[styles.actionText, { color: '#FF9800' }]}>{t('orders.partial_receipt')}</Text>
                        </TouchableOpacity>
                      )}
                      {order.status === 'pending' && (
                        <TouchableOpacity style={styles.actionBtn} onPress={() => handleCancel(order.order_id)}>
                          <Ionicons name="close-outline" size={16} color={colors.danger} />
                          <Text style={[styles.actionText, { color: colors.danger }]}>{t('common.cancel')}</Text>
                        </TouchableOpacity>
                      )}
                    </View>
                  </TouchableOpacity>
                );
              })
            )}
            {orderList.length < orderTotal && (
              <TouchableOpacity
                accessibilityRole="button"
                disabled={loadingMoreOrders}
                onPress={() => { void loadMoreOrders(); }}
                style={[styles.actionBtn, { minHeight: 48, alignSelf: 'center', marginTop: Spacing.sm }]}
              >
                {loadingMoreOrders
                  ? <ActivityIndicator color={colors.primary} />
                  : <Text style={[styles.actionText, { color: colors.primary }]}>{t('orders.load_more', { count: orderTotal - orderList.length, defaultValue: `Voir plus de commandes (${orderTotal - orderList.length} restantes)` })}</Text>}
              </TouchableOpacity>
            )}

          </>)}

          {/* Returns Tab */}
          {activeTab === 'returns' && (
            <>
              {showControlsPanel && (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.filterScroll} contentContainerStyle={{ paddingHorizontal: 2 }}>
                  {['all', 'pending', 'approved', 'completed', 'rejected'].map((status) => {
                    const isActive = status === 'all' ? returnStatusFilter === null : returnStatusFilter === status;
                    return (
                      <TouchableOpacity
                        key={status}
                        style={[styles.filterChip, isActive && styles.filterChipActive]}
                        onPress={() => setReturnStatusFilter(status === 'all' ? null : status)}
                      >
                        <Text style={[styles.filterText, isActive && styles.filterTextActive]}>
                          {status === 'all' ? t('common.all') : t(`orders.${status}`, status)}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>
              )}

              {/* Credit Notes Summary */}
              {creditNotesList.length > 0 && (
                <View style={[styles.summaryCard, { backgroundColor: colors.success + '10', borderColor: colors.success + '30' }]}>
                  <View style={styles.summaryHeader}>
                    <View>
                      <Text style={styles.summaryTitle}>{t('orders.active_credit_notes')}</Text>
                      <Text style={styles.summarySubtitle}>
                        {t('orders.credit_notes_count', { count: creditNotesList.filter((cn) => cn.status === 'active').length })}
                      </Text>
                    </View>
                    <View style={{ alignItems: 'flex-end' }}>
                      <Text style={[styles.summaryStatValue, { color: colors.success }]}>
                        {formatCurrency(creditNotesList.filter((cn) => cn.status === 'active').reduce((sum, cn) => sum + cn.amount - cn.used_amount, 0), user?.currency)}
                      </Text>
                      <Text style={[styles.summarySubtitle]}>{t('orders.available')}</Text>
                    </View>
                  </View>
                </View>
              )}

              {returnsLoading ? (
                <ActivityIndicator size="large" color={colors.primary} style={{ marginTop: Spacing.xl }} />
              ) : filteredReturns.length === 0 ? (
                <View style={styles.emptyState}>
                  <Ionicons name="return-down-back-outline" size={64} color={colors.textMuted} />
                  <Text style={styles.emptyTitle}>{orderSearch || returnStatusFilter ? t('common.no_results', 'Aucun résultat') : t('orders.no_returns')}</Text>
                  <Text style={styles.emptyText}>{orderSearch || returnStatusFilter ? t('orders.no_returns_search_desc', 'Essayez un autre mot-clé ou changez le filtre de statut.') : t('orders.no_returns_desc')}</Text>
                </View>
              ) : (
                filteredReturns.map((ret) => {
                  const statusMap: Record<string, { label: string; color: string; icon: keyof typeof Ionicons.glyphMap }> = {
                    pending: { label: t('orders.pending'), color: colors.warning, icon: 'time-outline' },
                    approved: { label: t('orders.approved'), color: colors.info, icon: 'checkmark-outline' },
                    completed: { label: t('orders.completed'), color: colors.success, icon: 'checkmark-done-outline' },
                    rejected: { label: t('orders.rejected'), color: colors.danger, icon: 'close-outline' },
                  };
                  const sc = statusMap[ret.status] || statusMap.pending;

                  return (
                    <TouchableOpacity
                      key={ret.return_id}
                      style={styles.orderCard}
                      activeOpacity={0.7}
                      onPress={() => openReturnDetail(ret.return_id)}
                    >
                      <View style={styles.orderHeader}>
                        <View style={styles.orderInfo}>
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                            <Ionicons
                              name={ret.type === 'customer' ? 'person-outline' : 'business-outline'}
                              size={16}
                              color={colors.primaryLight}
                            />
                            <Text style={styles.orderSupplier}>
                              {ret.type === 'customer' ? t('orders.customer_return') : ret.supplier_name || t('orders.supplier_return')}
                            </Text>
                          </View>
                          <Text style={styles.orderDate}>{formatDate(ret.created_at)}</Text>
                        </View>
                        <View style={[styles.statusBadge, { backgroundColor: sc.color + '20' }]}>
                          <Ionicons name={sc.icon} size={14} color={sc.color} />
                          <Text style={[styles.statusText, { color: sc.color }]}>{sc.label}</Text>
                        </View>
                      </View>

                      <View style={styles.orderDetails}>
                        <View style={styles.orderDetail}>
                          <Text style={styles.orderDetailLabel}>{t('orders.items')}</Text>
                          <Text style={styles.orderDetailValue}>{ret.items.length}</Text>
                        </View>
                        <View style={styles.orderDetail}>
                          <Text style={styles.orderDetailLabel}>{t('orders.amount')}</Text>
                          <Text style={styles.orderDetailValue}>{formatCurrency(ret.total_amount, user?.currency)}</Text>
                        </View>
                        {ret.credit_note_id && (
                          <View style={styles.orderDetail}>
                            <Text style={styles.orderDetailLabel}>{t('orders.credit_note_generated')}</Text>
                            <Text style={[styles.orderDetailValue, { color: colors.success }]}>{t('common.generated')}</Text>
                          </View>
                        )}
                      </View>
                    </TouchableOpacity>
                  );
                })
              )}
            </>
          )}

          <View style={{ height: Spacing.xl }} />
        </ScrollView>

        {/* Order Creation Modal (3-step flow) */}
        <OrderCreationModal
          visible={showCreateModal}
          onClose={() => {
            setShowCreateModal(false);
            setPreSelectedProductId(null);
          }}
          onOrderCreated={() => {
            setShowCreateModal(false);
            setPreSelectedProductId(null);
            loadData();
          }}
          preSelectedProductId={preSelectedProductId}
        />

        {/* AI Invoice Scan Result Modal */}
        {showScanResult && <Modal visible={showScanResult} animationType="slide" transparent>
          <KeyboardOverlay style={styles.modalOverlay}>
            <View style={styles.modalContent}>
              <View style={styles.modalHeader}>
                <Text style={styles.modalTitle}>{t('orders.invoice_scanned')}</Text>
                <TouchableOpacity onPress={() => setShowScanResult(false)}>
                  <Ionicons name="close" size={24} color={colors.text} />
                </TouchableOpacity>
              </View>
              {scanResult && (
                <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: Spacing.md }}>
                  {/* Header info */}
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginBottom: Spacing.sm }}>
                    <Ionicons name="sparkles" size={13} color={colors.primary} />
                    <Text style={{ fontSize: 11, color: colors.primary, fontWeight: '700' }}>{t('orders.ai_extraction')}</Text>
                  </View>
                  {scanResult.supplier_name && (
                    <View style={{ flexDirection: 'row', gap: 8, marginBottom: 4 }}>
                      <Text style={{ fontSize: 12, color: colors.textMuted }}>{t('orders.supplier')} :</Text>
                      <Text style={{ fontSize: 12, color: colors.text, fontWeight: '600' }}>{scanResult.supplier_name}</Text>
                    </View>
                  )}
                  {scanResult.invoice_number && (
                    <View style={{ flexDirection: 'row', gap: 8, marginBottom: 4 }}>
                      <Text style={{ fontSize: 12, color: colors.textMuted }}>{t('orders.invoice_number_label')} :</Text>
                      <Text style={{ fontSize: 12, color: colors.text, fontWeight: '600' }}>{scanResult.invoice_number}</Text>
                    </View>
                  )}
                  {scanResult.date && (
                    <View style={{ flexDirection: 'row', gap: 8, marginBottom: Spacing.sm }}>
                      <Text style={{ fontSize: 12, color: colors.textMuted }}>{t('common.date')} :</Text>
                      <Text style={{ fontSize: 12, color: colors.text, fontWeight: '600' }}>{scanResult.date}</Text>
                    </View>
                  )}

                  {/* Items */}
                  <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text, marginBottom: Spacing.xs }}>
                    {t('orders.items_detected', { count: scanResult.items.length })}
                  </Text>
                  {scanResult.items.map((item, idx) => (
                    <View
                      key={idx}
                      style={{
                        flexDirection: 'row',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        paddingVertical: Spacing.xs,
                        borderBottomWidth: 1,
                        borderBottomColor: colors.divider,
                      }}
                    >
                      <View style={{ flex: 1 }}>
                        <Text style={{ fontSize: 13, color: colors.text, fontWeight: '600' }} numberOfLines={1}>{item.name}</Text>
                        <Text style={{ fontSize: 11, color: colors.textMuted }}>
                          {item.quantity} x {formatNumber(item.unit_price || 0)} {getCurrencySymbol(user?.currency)}
                        </Text>
                      </View>
                      <Text style={{ fontSize: 13, color: colors.text, fontWeight: '700' }}>
                        {formatNumber(item.total || item.quantity * item.unit_price || 0)} {getCurrencySymbol(user?.currency)}
                      </Text>
                    </View>
                  ))}

                  {/* Total */}
                  {scanResult.total_amount != null && (
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingTop: Spacing.sm, marginTop: Spacing.xs }}>
                      <Text style={{ fontSize: 14, fontWeight: '800', color: colors.text }}>{t('common.total')}</Text>
                      <Text style={{ fontSize: 14, fontWeight: '800', color: colors.primary }}>{formatNumber(scanResult.total_amount)} {getCurrencySymbol(user?.currency)}</Text>
                    </View>
                  )}

                  {/* Actions */}
                  <TouchableOpacity
                    style={{
                      backgroundColor: colors.primary,
                      borderRadius: BorderRadius.md,
                      padding: Spacing.md,
                      alignItems: 'center',
                      marginTop: Spacing.lg,
                    }}
                    onPress={() => {
                      setShowScanResult(false);
                      setShowCreateModal(true);
                    }}
                  >
                    <Text style={{ color: '#fff', fontWeight: '700', fontSize: 14 }}>{t('orders.create_order')}</Text>
                  </TouchableOpacity>
                  <Text style={{ fontSize: 10, color: colors.textMuted, textAlign: 'center', marginTop: Spacing.xs }}>
                    {t('orders.scan_items_ref_hint')}
                  </Text>
                </ScrollView>
              )}
            </View>
          </KeyboardOverlay>
        </Modal>}

        {/* Delivery Confirmation Modal (marketplace orders) */}
        <DeliveryConfirmationModal
          visible={!!deliveryOrderId}
          orderId={deliveryOrderId || ''}
          onClose={() => setDeliveryOrderId(null)}
          onConfirmed={() => {
            setDeliveryOrderId(null);
            setDeliveryAutoLinkRequest(null);
            setShowDetailModal(false);
            loadData();
          }}
          onCreateProduct={handleCreateProductFromDelivery}
          autoLinkRequest={deliveryAutoLinkRequest}
        />

        {showWebOrderDetailModal && selectedWebOrder && <Modal visible={showWebOrderDetailModal} animationType="slide" transparent onRequestClose={() => setShowWebOrderDetailModal(false)}>
          <KeyboardOverlay style={styles.modalOverlay}>
            <View style={styles.modalContent}>
              <View style={styles.modalHeader}>
                <View>
                  <Text style={styles.modalTitle}>{t('orders_screen.commande_e_com')}</Text>
                  <Text style={styles.modalSubtitle}>{selectedWebOrder.order_number}</Text>
                </View>
                <TouchableOpacity onPress={() => setShowWebOrderDetailModal(false)}>
                  <Ionicons name="close" size={24} color={colors.text} />
                </TouchableOpacity>
              </View>
              <ScrollView showsVerticalScrollIndicator={false}>
                <View style={styles.orderHeader}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.orderSupplier}>{selectedWebOrder.customer_name}</Text>
                    <Text style={styles.orderDate}>{selectedWebOrder.customer_phone || selectedWebOrder.customer_email || t('orders_screen.contact_non_renseigne')}</Text>
                    {selectedWebOrder.customer_address ? <Text style={styles.orderDate}>{selectedWebOrder.customer_address}</Text> : null}
                  </View>
                  <Text style={[styles.statusBadge, { color: colors.primary }]}>{orderStatusLabel(selectedWebOrder.status)}</Text>
                </View>
                <View style={{ marginTop: Spacing.md, gap: Spacing.sm }}>
                  {(selectedWebOrder.items || []).map((item: any, index: number) => (
                    <View key={`${item.product_id || item.product_name}-${index}`} style={styles.detailRow}>
                      <View style={{ flex: 1, paddingRight: Spacing.sm }}>
                        <Text style={styles.detailRowText}>{item.product_name}{item.variant_name ? ` — ${item.variant_name}` : ''}</Text>
                        <Text style={styles.detailRowSubtext}>{t('orders_screen.quantite')} {item.quantity}</Text>
                      </View>
                      <Text style={styles.detailRowText}>{formatOrderAmount(item.total || 0)}</Text>
                    </View>
                  ))}
                </View>
                {selectedWebOrder.notes ? (
                  <View style={[styles.infoCard, { marginTop: Spacing.md }]}>
                    <Text style={styles.infoCardTitle}>{t('orders_screen.note_client')}</Text>
                    <Text style={styles.infoCardText}>{selectedWebOrder.notes}</Text>
                  </View>
                ) : null}
                {denkmaDelivery(selectedWebOrder) ? (
                  <View style={[styles.infoCard, { marginTop: Spacing.md }]}>
                    <Text style={styles.infoCardTitle}>{t('orders_screen.livraison_denkma')}</Text>
                    <Text style={styles.infoCardText}>{denkmaDestination(denkmaDelivery(selectedWebOrder)!)}</Text>
                    <Text style={styles.infoCardText}>
                      {denkmaState(denkmaDelivery(selectedWebOrder)!).label}
                      {selectedWebOrder.delivery.tracking_code ? ` · Suivi ${selectedWebOrder.delivery.tracking_code}` : ''}
                    </Text>
                    {selectedWebOrder.delivery.error ? <Text style={[styles.infoCardText, { color: colors.danger }]}>{selectedWebOrder.delivery.error}</Text> : null}
                    {collectionCode(selectedWebOrder.delivery) ? (
                      <View accessible accessibilityLabel={t('orders_screen.courier_code_value', { code: collectionCode(selectedWebOrder.delivery) })} style={{ marginTop: Spacing.sm, padding: Spacing.md, borderRadius: 12, backgroundColor: colors.primary + '15', alignItems: 'center' }}>
                        <Text style={{ color: colors.primary, fontSize: FontSize.xs, fontWeight: '700' }}>{t('orders_screen.code_a_donner_au_livreur_2')}</Text>
                        <Text style={{ color: colors.text, fontSize: 28, fontWeight: '800', letterSpacing: 4, marginTop: 4 }}>{collectionCode(selectedWebOrder.delivery)}</Text>
                      </View>
                    ) : null}
                    {selectedWebOrder.delivery.tracking_url ? (
                      <OrderActionButton
                        color="#2563EB"
                        icon="open-outline"
                        label="Suivi client Denkma"
                        style={{ alignSelf: 'flex-start', marginTop: Spacing.sm }}
                        onPress={() => void Linking.openURL(selectedWebOrder.delivery.tracking_url)}
                      />
                    ) : null}
                    {denkmaCustomerWhatsappUrl(selectedWebOrder) ? (
                      <OrderActionButton
                        color="#128C7E"
                        icon="logo-whatsapp"
                        label="Prévenir le client sur WhatsApp"
                        style={{ alignSelf: 'flex-start', marginTop: Spacing.sm }}
                        onPress={() => void Linking.openURL(denkmaCustomerWhatsappUrl(selectedWebOrder)!)}
                      />
                    ) : null}
                    <OrderActionButton
                      color="#2563EB"
                      icon="refresh-outline"
                      label={t('orders_screen.actualiser_le_suivi')}
                      style={{ alignSelf: 'flex-start', marginTop: Spacing.sm }}
                      onPress={async () => {
                        try {
                          setSelectedWebOrder(await ecommerceApi.refreshDenkma(selectedWebOrder.order_id));
                        } catch (error: any) {
                          Alert.alert(t('common.error'), error?.message || t('orders_screen.le_suivi_denkma_est_indisponible_pour'));
                        }
                      }}
                    />
                  </View>
                ) : null}
                {boxtalDelivery(selectedWebOrder) ? (
                  <BoxtalOrderCard
                    order={selectedWebOrder}
                    styles={styles}
                    formatAmount={(amount) => formatCurrency(amount, user?.currency)}
                    onUpdated={(updated) => { setSelectedWebOrder(updated); void loadWebOrders(); }}
                  />
                ) : null}
                <View style={[styles.orderDetails, { marginTop: Spacing.md }]}>
                  <View style={styles.orderDetail}>
                    <Text style={styles.orderDetailLabel}>{t('orders_screen.articles')}</Text>
                    <Text style={styles.orderDetailValue}>{(selectedWebOrder.items || []).length}</Text>
                  </View>
                  {denkmaDelivery(selectedWebOrder) || boxtalDelivery(selectedWebOrder) || selectedWebOrder.delivery?.provider === 'merchant' ? (
                    <View style={styles.orderDetail}>
                      <Text style={styles.orderDetailLabel}>{selectedWebOrder.delivery?.provider === 'merchant' ? (selectedWebOrder.delivery.name || t('orders_screen.livraison')) : t('orders_screen.livraison')}</Text>
                      <Text style={styles.orderDetailValue}>{formatCurrency(selectedWebOrder.delivery_fee ?? denkmaDelivery(selectedWebOrder)?.fee ?? boxtalDelivery(selectedWebOrder)?.fee ?? 0, user?.currency)}</Text>
                    </View>
                  ) : null}
                  {(selectedWebOrder.discounts || []).map((discount: any, index: number) => (
                    <View key={index} style={styles.orderDetail}>
                      <Text style={styles.orderDetailLabel}>{discount.title}{discount.code ? ` (${discount.code})` : ''}</Text>
                      <Text style={styles.orderDetailValue}>-{formatCurrency(discount.amount || 0, user?.currency)}</Text>
                    </View>
                  ))}
                  <View style={styles.orderDetail}>
                    <Text style={styles.orderDetailLabel}>{t('orders_screen.total')}</Text>
                    <Text style={styles.orderDetailValue}>{formatOrderAmount(amountDue(selectedWebOrder))}</Text>
                  </View>
                </View>
                {(() => {
                  const step = nextStep(selectedWebOrder);
                  const payment = paymentState(selectedWebOrder);
                  return (
                    <>
                      <View style={[styles.infoCard, { marginTop: Spacing.md }]}>
                        <Text style={styles.infoCardTitle}>{t('orders_screen.paiement')}</Text>
                        <Text style={[styles.infoCardText, { color: paymentToneColor(payment.tone), fontWeight: '700' }]}>{payment.label}</Text>
                        <Text style={styles.infoCardText}>{payment.hint}</Text>
                        {reservationState(selectedWebOrder) ? (<>
                          <Text style={[styles.infoCardText, { color: paymentToneColor(reservationState(selectedWebOrder)!.tone), fontWeight: '700', marginTop: Spacing.sm }]}>{reservationState(selectedWebOrder)!.label}</Text>
                          <Text style={styles.infoCardText}>{reservationState(selectedWebOrder)!.hint}</Text>
                        </>) : null}
                        {canConfirmPayment(selectedWebOrder) && step?.action !== 'payment' ? (
                          <OrderActionButton
                            color={colors.success}
                            icon="checkmark-circle-outline"
                            label={t('orders_screen.paiement_recu')}
                            style={{ alignSelf: 'flex-start', marginTop: Spacing.sm }}
                            onPress={() => updateWebOrderPayment(selectedWebOrder.order_id, true)}
                          />
                        ) : null}
                        {canRefundStripe(selectedWebOrder) ? (
                          <OrderActionButton
                            variant="subtle"
                            icon="arrow-undo-outline"
                            label={t('stripe_refund.button')}
                            style={{ alignSelf: 'flex-start', marginTop: Spacing.sm }}
                            onPress={() => { setShowWebOrderDetailModal(false); openStripeRefund(selectedWebOrder); }}
                          />
                        ) : null}
                        {canUndoPayment(selectedWebOrder) ? (
                          <OrderActionButton
                            variant="subtle"
                            icon="arrow-undo-outline"
                            label={t('orders_screen.paiement_confirme_par_erreur')}
                            style={{ alignSelf: 'flex-start', marginTop: Spacing.sm }}
                            onPress={() => Alert.alert(t('orders_screen.paiement_confirme_par_erreur_2'), t('orders_screen.la_commande_repassera_en_attente_de'), [
                              { text: t('orders_screen.non'), style: 'cancel' },
                              { text: t('orders_screen.oui_annuler_la_confirmation'), style: 'destructive', onPress: () => { void updateWebOrderPayment(selectedWebOrder.order_id, false); } },
                            ])}
                          />
                        ) : null}
                      </View>
                      {step ? (
                        <View style={[styles.infoCard, { marginTop: Spacing.md, borderColor: colors.primary + '55', borderWidth: 1 }]}>
                          <Text style={[styles.infoCardTitle, { color: colors.primary }]}>{t('orders_screen.prochaine_etape')}</Text>
                          <Text style={styles.infoCardText}>{step.hint}</Text>
                          {step.action ? (
                            <TouchableOpacity
                              accessibilityRole="button"
                              style={{ minHeight: 48, marginTop: Spacing.sm, borderRadius: 12, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center', paddingHorizontal: Spacing.md }}
                              onPress={() => runWebOrderStep(selectedWebOrder, step.action, () => setShowWebOrderDetailModal(false))}
                            >
                              <Text style={{ color: '#FFFFFF', fontSize: FontSize.md, fontWeight: '700' }}>{step.label}</Text>
                            </TouchableOpacity>
                          ) : null}
                        </View>
                      ) : null}
                    </>
                  );
                })()}
                <View style={[styles.orderActions, { marginTop: Spacing.lg }]}>
                  {!['cancelled', 'rejected', 'awaiting_payment'].includes(selectedWebOrder.status) && (
                    <OrderActionButton
                      variant="subtle"
                      icon="document-text-outline"
                      label={selectedWebOrder.invoice_number ? `Facture ${selectedWebOrder.invoice_number}` : 'Facture'}
                      onPress={async () => {
                        try {
                          const invoice = await accountingApi.createInvoiceFromOrder(selectedWebOrder.order_id);
                          setSelectedWebOrder({ ...selectedWebOrder, invoice_id: invoice.invoice_id, invoice_number: invoice.invoice_number });
                          setShowWebOrderDetailModal(false);
                          router.push({ pathname: '/(tabs)/accounting', params: { invoice_id: invoice.invoice_id } } as any);
                        } catch (error: any) {
                          Alert.alert(t('common.error', { defaultValue: 'Erreur' }), error?.message || "Impossible d'émettre la facture de cette commande.");
                        }
                      }}
                    />
                  )}
                  {!nextStep(selectedWebOrder)?.action && canShipWithDenkma(selectedWebOrder) && <OrderActionButton color="#2563EB" icon="bicycle-outline" label={t('orders_screen.livrer_avec_denkma')} onPress={() => setDenkmaShipOrder(selectedWebOrder)} />}
                  {['pending', 'confirmed'].includes(selectedWebOrder.status) && <OrderActionButton color={colors.danger} icon="close-outline" label={t('orders_screen.annuler')} onPress={() => requestCancelWebOrder(selectedWebOrder, () => setShowWebOrderDetailModal(false))} />}
                </View>
              </ScrollView>
            </View>
          </KeyboardOverlay>
          {denkmaShipOrder && (
            <DenkmaShipModal
              order={denkmaShipOrder}
              formatAmount={(amount) => formatCurrency(amount, user?.currency)}
              onClose={() => setDenkmaShipOrder(null)}
              onShipped={(updated) => {
                setDenkmaShipOrder(null);
                setSelectedWebOrder(updated);
                void loadWebOrders();
                Alert.alert(t('orders_screen.enlevement_demande'), t('orders_screen.denkma_va_venir_chercher_le_colis'));
              }}
            />
          )}
        </Modal>}

        {/* Remboursement Stripe, partiel ou total : saisie en euros convertie en centimes exacts,
            plafonnée au reste remboursable, puis confirmation explicite du montant. */}
        {refundOrder && <Modal visible={Boolean(refundOrder)} animationType="slide" transparent onRequestClose={closeStripeRefund}>
          <KeyboardOverlay style={styles.modalOverlay}>
            <View style={styles.modalContent}>
              <View style={styles.modalHeader}>
                <View>
                  <Text style={styles.modalTitle}>{t('stripe_refund.title')}</Text>
                  <Text style={styles.modalSubtitle}>{refundOrder.order_number}</Text>
                </View>
                <TouchableOpacity onPress={closeStripeRefund} disabled={refundBusy} accessibilityLabel={t('stripe_refund.cancel')}>
                  <Ionicons name="close" size={24} color={colors.text} />
                </TouchableOpacity>
              </View>
              <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
                {(() => {
                  const paidMinor = stripePaidMinor(refundOrder);
                  const refundedMinor = stripeRefundedMinor(refundOrder);
                  const remainingMinor = stripeRefundRemainingMinor(refundOrder);
                  const amountMinor = parseEuroToMinor(refundAmountInput);
                  const amountValid = amountMinor !== null && (remainingMinor === null || amountMinor <= remainingMinor);
                  return (
                    <View style={{ gap: Spacing.sm }}>
                      <Text style={styles.infoCardText}>{t('stripe_refund.desc')}</Text>
                      {paidMinor !== null ? <Text style={styles.infoCardText}>{t('stripe_refund.paid', { amount: formatMinorCurrency(paidMinor) })}</Text> : null}
                      {refundedMinor > 0 ? <Text style={styles.infoCardText}>{t('stripe_refund.already_refunded', { amount: formatMinorCurrency(refundedMinor) })}</Text> : null}
                      {remainingMinor !== null ? (
                        <Text style={[styles.infoCardText, { fontWeight: '700', color: colors.text }]}>{t('stripe_refund.remaining', { amount: formatMinorCurrency(remainingMinor) })}</Text>
                      ) : null}
                      {!refundConfirming ? (
                        <>
                          <Text style={[styles.infoCardText, { fontWeight: '600', color: colors.text, marginTop: Spacing.sm }]}>{t('stripe_refund.amount_label')}</Text>
                          <TextInput
                            style={styles.formInput}
                            value={refundAmountInput}
                            onChangeText={(value) => { setRefundAmountInput(value); setRefundError(null); }}
                            placeholder={t('stripe_refund.amount_placeholder')}
                            placeholderTextColor={colors.textMuted}
                            keyboardType="decimal-pad"
                            editable={!refundBusy}
                            accessibilityLabel={t('stripe_refund.amount_label')}
                          />
                          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm }}>
                            {remainingMinor !== null && refundedMinor > 0 ? (
                              <OrderActionButton
                                variant="subtle"
                                label={t('stripe_refund.shortcut_remaining', { amount: formatMinorCurrency(remainingMinor) })}
                                onPress={() => { setRefundAmountInput(minorToEuroInput(remainingMinor)); setRefundError(null); }}
                              />
                            ) : null}
                            {paidMinor !== null && remainingMinor !== null && paidMinor === remainingMinor ? (
                              <OrderActionButton
                                variant="subtle"
                                label={t('stripe_refund.shortcut_total', { amount: formatMinorCurrency(paidMinor) })}
                                onPress={() => { setRefundAmountInput(minorToEuroInput(paidMinor)); setRefundError(null); }}
                              />
                            ) : null}
                          </View>
                          {refundError ? <Text style={[styles.infoCardText, { color: colors.danger }]}>{refundError}</Text> : null}
                          <View style={[styles.orderActions, { marginTop: Spacing.md }]}>
                            <OrderActionButton label={t('stripe_refund.cancel')} onPress={closeStripeRefund} />
                            <OrderActionButton
                              variant="primary"
                              color={colors.danger}
                              icon="arrow-undo-outline"
                              label={amountValid ? t('stripe_refund.confirm_button', { amount: formatMinorCurrency(amountMinor) }) : t('stripe_refund.button')}
                              onPress={() => {
                                if (amountMinor === null) { setRefundError(t('stripe_refund.invalid_amount')); return; }
                                if (remainingMinor !== null && amountMinor > remainingMinor) {
                                  setRefundError(t('stripe_refund.exceeds', { amount: formatMinorCurrency(remainingMinor) }));
                                  return;
                                }
                                setRefundError(null);
                                setRefundConfirming(true);
                              }}
                            />
                          </View>
                        </>
                      ) : (
                        <>
                          <View style={[styles.infoCard, { marginTop: Spacing.sm, borderColor: colors.danger + '55' }]}>
                            <Text style={[styles.infoCardTitle, { color: colors.danger }]}>{t('stripe_refund.confirm_title')}</Text>
                            <Text style={styles.infoCardText}>
                              {t('stripe_refund.confirm_desc', { amount: formatMinorCurrency(amountMinor) })}
                            </Text>
                          </View>
                          {refundError ? <Text style={[styles.infoCardText, { color: colors.danger }]}>{refundError}</Text> : null}
                          <View style={[styles.orderActions, { marginTop: Spacing.md }]}>
                            <OrderActionButton label={t('stripe_refund.stay')} onPress={() => { if (!refundBusy) setRefundConfirming(false); }} />
                            <OrderActionButton
                              variant="primary"
                              color={colors.danger}
                              icon="arrow-undo-outline"
                              label={refundBusy ? t('stripe_refund.processing') : t('stripe_refund.confirm_button', { amount: formatMinorCurrency(amountMinor) })}
                              onPress={() => void submitStripeRefund()}
                            />
                          </View>
                        </>
                      )}
                    </View>
                  );
                })()}
              </ScrollView>
            </View>
          </KeyboardOverlay>
        </Modal>}

        {/* Order Detail Modal */}
        {showDetailModal && <Modal visible={showDetailModal} animationType="slide" transparent>
          <KeyboardOverlay style={styles.modalOverlay}>
            <View style={styles.modalContent}>
              <View style={styles.modalHeader}>
                <Text style={styles.modalTitle}>{t('orders.order_detail')}</Text>
                <TouchableOpacity onPress={() => setShowDetailModal(false)}>
                  <Ionicons name="close" size={24} color={colors.text} />
                </TouchableOpacity>
              </View>

              {detailLoading ? (
                <ActivityIndicator size="large" color={colors.primary} style={{ marginVertical: Spacing.xl }} />
              ) : detailOrder ? (
                <ScrollView style={styles.modalScroll}>
                  {/* Supplier info */}
                  <View style={styles.detailSection}>
                    <Text style={styles.detailSectionTitle}>{t('orders.supplier')}</Text>
                    <View style={styles.detailRow}>
                      <Ionicons name="person-circle-outline" size={20} color={colors.primaryLight} />
                      <Text style={styles.detailRowText}>{detailOrder.supplier.name}</Text>
                    </View>
                    {detailOrder.supplier.phone ? (
                      <View style={styles.detailRow}>
                        <Ionicons name="call-outline" size={16} color={colors.textMuted} />
                        <Text style={styles.detailRowSubtext}>{detailOrder.supplier.phone}</Text>
                      </View>
                    ) : null}
                  </View>

                  {/* Status progress */}
                  <View style={styles.detailSection}>
                    <Text style={styles.detailSectionTitle}>{t('orders.status')}</Text>
                    <OrderStatusProgressBar status={detailOrder.status} />
                  </View>

                  {/* Dates */}
                  <View style={styles.detailSection}>
                    <Text style={styles.detailSectionTitle}>{t('orders.dates')}</Text>
                    <View style={styles.detailRow}>
                      <Text style={styles.detailRowSubtext}>{t('orders.created_at')} : {formatDate(detailOrder.created_at)}</Text>
                    </View>
                    <View style={styles.detailRow}>
                      <Text style={styles.detailRowSubtext}>{t('orders.updated_at')} : {formatDate(detailOrder.updated_at)}</Text>
                    </View>
                    {detailOrder.expected_delivery ? (
                      <View style={styles.detailRow}>
                        <Text style={styles.detailRowSubtext}>{t('orders.expected_delivery')} : {formatDate(detailOrder.expected_delivery)}</Text>
                      </View>
                    ) : null}
                  </View>

                  {/* Items */}
                  <View style={styles.detailSection}>
                    <Text style={styles.detailSectionTitle}>{t('orders.items_count', { count: detailOrder.items.length })}</Text>
                    <View>
                      {(showAllDetailItems ? detailOrder.items : detailOrder.items.slice(0, 10)).map((item, index) => (
                        <View key={item.item_id || index} style={styles.detailItemRow}>
                          <View style={{ flex: 1 }}>
                            <Text style={styles.detailItemName}>
                              {item.product?.name || item.product_name || t('orders.product')}
                            </Text>
                            <Text style={styles.detailItemSub}>
                              {item.quantity} x {formatCurrency(item.unit_price, user?.currency)}
                            </Text>
                            {item.mapped_product_id && (
                              <Text style={[styles.detailItemSub, { color: colors.success }]}>
                                {t('orders.order_associated_stock')}
                              </Text>
                            )}
                            {detailOrder.received_items && detailOrder.received_items[item.item_id] != null && (
                              <Text style={[styles.detailItemSub, { color: '#FF9800' }]}>
                                {t('orders.received_qty', { received: detailOrder.received_items[item.item_id], total: item.quantity })}
                              </Text>
                            )}
                          </View>
                          <Text style={styles.detailItemTotal}>{formatCurrency(item.total_price, user?.currency)}</Text>
                        </View>
                      ))}
                      {detailOrder.items.length > 10 && (
                        <TouchableOpacity
                          style={styles.seeMoreBtn}
                          onPress={() => setShowAllDetailItems(!showAllDetailItems)}
                        >
                          <Text style={styles.seeMoreText}>
                            {showAllDetailItems ? t('common.see_less') : t('orders.see_more_items', { count: detailOrder.items.length - 10 })}
                          </Text>
                          <Ionicons name={showAllDetailItems ? "chevron-up" : "chevron-down"} size={16} color={colors.primary} />
                        </TouchableOpacity>
                      )}
                    </View>
                  </View>

                  {/* Notes */}
                  {detailOrder.notes ? (
                    <View style={styles.detailSection}>
                      <Text style={styles.detailSectionTitle}>{t('orders_screen.notes')}</Text>
                      <Text style={styles.detailNotes}>{detailOrder.notes}</Text>
                    </View>
                  ) : null}

                  {/* Total */}
                  <View style={[styles.totalRow, { marginTop: Spacing.sm }]}>
                    <Text style={styles.totalLabel}>{t('common.total')}</Text>
                    <Text style={styles.totalValue}>{formatCurrency(detailOrder.total_amount, user?.currency)}</Text>
                  </View>

                  {/* Dette partagée : même vérité des deux côtés (bloc 3) */}
                  <SupplierDebtCard
                    orderId={detailOrder.order_id}
                    role="merchant"
                    initialDebt={detailOrder.debt}
                    items={detailOrder.items}
                    orderStatus={detailOrder.status}
                    onChanged={() => void loadData()}
                  />

                  {(detailOrder as any).delivery ? (
                    <View style={styles.detailSection}>
                      <Text style={styles.detailSectionTitle}>{t('supplier_experience.delivery_title')}</Text>
                      <Text style={styles.detailNotes}>
                        {t('supplier_experience.delivery_address')} : {(detailOrder as any).delivery.delivery_address || t('common.not_specified')}
                      </Text>
                      <Text style={styles.detailNotes}>
                        {t('supplier_experience.delivery_phone')} : {(detailOrder as any).delivery.delivery_phone || t('common.not_specified')}
                      </Text>
                      {(detailOrder as any).delivery.next_step ? (
                        <Text style={styles.detailNotes}>
                          {t('supplier_experience.next_step')} : {(detailOrder as any).delivery.next_step}
                        </Text>
                      ) : null}
                    </View>
                  ) : null}

                  <TouchableOpacity
                    style={styles.sharePdfBtn}
                    onPress={() => handleSendPurchaseOrder(detailOrder)}
                  >
                    <Ionicons name="send-outline" size={20} color={colors.primary} />
                    <Text style={styles.sharePdfBtnText}>{t('supplier_experience.purchase_order_send')}</Text>
                  </TouchableOpacity>

                  {/* PDF Share Button */}
                  <TouchableOpacity
                    style={[styles.sharePdfBtn, sharingPdf && { opacity: 0.7 }]}
                    onPress={() => handleShareOrderPdf(detailOrder)}
                    disabled={sharingPdf}
                  >
                    {sharingPdf ? (
                      <ActivityIndicator color={colors.primary} size="small" />
                    ) : (
                      <>
                        <Ionicons name="share-outline" size={20} color={colors.primary} />
                        <Text style={styles.sharePdfBtnText}>{t('orders.share_purchase_order_pdf')}</Text>
                      </>
                    )}
                  </TouchableOpacity>

                  {/* Action button inside details */}
                  {detailOrder.status === 'shipped' && (
                    <TouchableOpacity
                      style={[styles.submitBtn, { backgroundColor: colors.success, marginTop: Spacing.md }]}
                      onPress={async () => {
                        if (detailOrder.is_connected) {
                          setShowDetailModal(false);
                          setDeliveryOrderId(detailOrder.order_id);
                        } else {
                          await handleAdvanceStatus(detailOrder.order_id, detailOrder.status, false);
                          setShowDetailModal(false);
                        }
                      }}
                    >
                      <Ionicons name="checkmark-done-outline" size={20} color="#FFF" />
                      <Text style={[styles.submitBtnText, { marginLeft: 8 }]}>{t('orders.validate_receipt')}</Text>
                    </TouchableOpacity>
                  )}

                  {/* Partial delivery button */}
                  {['confirmed', 'shipped', 'partially_delivered'].includes(detailOrder.status) && (
                    <TouchableOpacity
                      style={[styles.submitBtn, { backgroundColor: '#FF9800', marginTop: Spacing.sm, flexDirection: 'row', justifyContent: 'center', gap: 8 }]}
                      onPress={() => openPartialDelivery(detailOrder.order_id)}
                    >
                      <Ionicons name="layers-outline" size={20} color="#FF9800" />
                      <Text style={[styles.submitBtnText, { marginLeft: 0 }]}>{t('orders.partial_receipt')}</Text>
                    </TouchableOpacity>
                  )}

                  {/* Return button for delivered orders */}
                  {detailOrder.status === 'delivered' && (
                    <TouchableOpacity
                      style={[styles.submitBtn, { backgroundColor: colors.danger + '20', marginTop: Spacing.sm, flexDirection: 'row', justifyContent: 'center', gap: 8 }]}
                      onPress={() => { setShowDetailModal(false); openCreateReturn(detailOrder); }}
                    >
                      <Ionicons name="return-down-back-outline" size={20} color={colors.danger} />
                      <Text style={[styles.submitBtnText, { color: colors.danger, marginLeft: 0 }]}>{t('orders.create_return')}</Text>
                    </TouchableOpacity>
                  )}

                  {/* Rating button for delivered connected orders */}
                  {detailOrder.status === 'delivered' && detailOrder.is_connected && detailOrder.supplier_user_id && (
                    <TouchableOpacity style={styles.rateBtn} onPress={() => openRating(detailOrder)}>
                      <Ionicons name="star-outline" size={20} color={colors.warning} />
                      <Text style={styles.rateBtnText}>{t('orders_screen.noter_ce_fournisseur')}</Text>
                    </TouchableOpacity>
                  )}
                </ScrollView>
              ) : null}
            </View>
          </KeyboardOverlay>
        </Modal>}

        {/* Rating Modal */}
        {showRatingModal && <KeyboardAwareModal
          visible={showRatingModal}
          onClose={() => setShowRatingModal(false)}
          backgroundColor={colors.bgMid}
          borderColor={colors.glassBorder}
          maxHeightRatio={0.72}
          align="center"
        >
              <View style={styles.modalHeader}>
                <Text style={styles.modalTitle}>{t('orders.rate_supplier')}</Text>
                <TouchableOpacity onPress={() => setShowRatingModal(false)}>
                  <Ionicons name="close" size={24} color={colors.text} />
                </TouchableOpacity>
              </View>

              <View style={styles.ratingStars}>
                {[1, 2, 3, 4, 5].map((star) => (
                  <TouchableOpacity key={star} onPress={() => setRatingScore(star)}>
                    <Ionicons
                      name={star <= ratingScore ? 'star' : 'star-outline'}
                      size={40}
                      color={colors.warning}
                    />
                  </TouchableOpacity>
                ))}
              </View>
              <Text style={styles.ratingLabel}>
                {ratingScore === 0 ? t('orders.touch_star') : `${ratingScore}/5`}
              </Text>

              <View style={styles.formGroup}>
                <Text style={styles.formLabel}>{t('common.comment')} ({t('common.optional')})</Text>
                <TextInput
                  style={[styles.formInput, { minHeight: 80, textAlignVertical: 'top' }]}
                  value={ratingComment}
                  onChangeText={setRatingComment}
                  placeholder={t('common.comment_placeholder')}
                  placeholderTextColor={colors.textMuted}
                  multiline
                  numberOfLines={3}
                />
              </View>

              <TouchableOpacity
                style={[styles.submitBtn, (ratingScore === 0 || ratingSaving) && styles.submitBtnDisabled]}
                onPress={submitRating}
                disabled={ratingScore === 0 || ratingSaving}
              >
                {ratingSaving ? (
                  <ActivityIndicator color="#fff" />
                ) : (
                  <Text style={styles.submitBtnText}>{t('orders.rate_supplier')}</Text>
                )}
              </TouchableOpacity>
        </KeyboardAwareModal>}

        {/* Supplier History Modal */}
        {showHistoryModal && <Modal visible={showHistoryModal} animationType="slide" transparent>
          <KeyboardOverlay style={styles.modalOverlay}>
            <View style={[styles.modalContent, { maxHeight: '80%' }]}>
              <View style={styles.modalHeader}>
                <View>
                  <Text style={styles.modalTitle}>{t('orders.history')} : {orderList[0]?.supplier_name}</Text>
                  <Text style={styles.modalSubtitle}>{t('orders.total_orders', { count: orderList.length })}</Text>
                </View>
                <TouchableOpacity onPress={() => setShowHistoryModal(false)}>
                  <Ionicons name="close" size={24} color={colors.text} />
                </TouchableOpacity>
              </View>

              <ScrollView>
                <View style={styles.historyTable}>
                  <View style={styles.tableHeader}>
                    <Text style={[styles.tableHead, { flex: 0.6 }]}>{t('common.date')}</Text>
                    <Text style={[styles.tableHead, { flex: 1.5 }]}>{t('orders.items')}</Text>
                    <Text style={[styles.tableHead, { flex: 0.8 }]}>{t('orders.status')}</Text>
                    <Text style={[styles.tableHead, { flex: 0.8, textAlign: 'right' }]}>{t('common.amount')}</Text>
                  </View>
                  {orderList.map((o) => (
                    <TouchableOpacity
                      key={o.order_id}
                      style={styles.tableRow}
                      onPress={() => {
                        setShowHistoryModal(false);
                        openDetailModal(o.order_id);
                      }}
                    >
                      <Text style={[styles.tableCell, { flex: 0.6, fontSize: 11 }]}>
                        {new Date(o.created_at).toLocaleDateString(getActiveLocale(), { day: '2-digit', month: '2-digit' })}
                      </Text>
                      <Text style={[styles.tableCell, { flex: 1.5, fontSize: 11 }]} numberOfLines={2}>
                        {o.items_preview?.join(', ') || '...'}
                      </Text>
                      <View style={[{ flex: 0.8, flexDirection: 'row', alignItems: 'center', gap: 4 }]}>
                        <View style={[styles.statusDot, { backgroundColor: STATUS_CONFIG[o.status]?.color || colors.divider }]} />
                        <Text style={[styles.tableCell, { fontSize: 10 }]}>{STATUS_CONFIG[o.status]?.label}</Text>
                      </View>
                      <Text style={[styles.tableCell, { flex: 0.8, textAlign: 'right', fontWeight: '700', fontSize: 11 }]}>
                        {formatCurrency(o.total_amount, user?.currency)}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </ScrollView>
            </View>
          </KeyboardOverlay>
        </Modal>}

        {/* Partial Delivery Modal */}
        {showPartialModal && <KeyboardAwareModal
          visible={showPartialModal}
          onClose={requestClosePartialModal}
          backgroundColor={colors.bgMid}
          borderColor={colors.glassBorder}
          maxHeightRatio={0.9}
          scroll={false}
        >
              <View style={styles.modalHeader}>
                <View>
                  <Text style={styles.modalTitle}>{t('orders.partial_delivery')}</Text>
                  <Text style={styles.modalSubtitle}>
                    {t('orders.enter_received_quantities')}
                  </Text>
                </View>
                <TouchableOpacity onPress={requestClosePartialModal} disabled={partialSaving}>
                  <Ionicons name="close" size={24} color={colors.text} />
                </TouchableOpacity>
              </View>

              <ScrollView
                style={{ flex: 1 }}
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator={false}
                contentContainerStyle={{ paddingBottom: Spacing.md }}
              >
                {partialOrder?.items.map((item) => {
                  const prevReceived = partialOrder.received_items?.[item.item_id] ?? 0;
                  const currentVal = parseInt(partialQuantities[item.item_id] || '0') || 0;

                  return (
                    <View
                      key={item.item_id}
                      style={{
                        padding: Spacing.md,
                        borderBottomWidth: 1,
                        borderBottomColor: colors.divider,
                      }}
                    >
                      <Text style={styles.detailItemName}>
                        {item.product?.name || item.product_name || t('orders.product')}
                      </Text>
                      <Text style={[styles.detailItemSub, { marginBottom: Spacing.sm }]}>
                        {t('orders.ordered')} : {item.quantity} | {t('orders.already_received')} : {prevReceived}
                      </Text>

                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.sm }}>
                        <TouchableOpacity
                          onPress={() => {
                            const val = Math.max(0, currentVal - 1);
                            setPartialQuantities((prev) => ({ ...prev, [item.item_id]: val.toString() }));
                          }}
                          style={{
                            width: 36, height: 36, borderRadius: 18,
                            backgroundColor: colors.danger + '20',
                            justifyContent: 'center', alignItems: 'center',
                          }}
                        >
                          <Ionicons name="remove" size={20} color={colors.danger} />
                        </TouchableOpacity>

                        <TextInput
                          style={[
                            styles.formInput,
                            {
                              width: 70, textAlign: 'center', paddingVertical: Spacing.xs,
                              fontSize: FontSize.lg, fontWeight: '700',
                            },
                          ]}
                          value={partialQuantities[item.item_id] || '0'}
                          onChangeText={(text) => {
                            const num = text.replace(/[^0-9]/g, '');
                            setPartialQuantities((prev) => ({ ...prev, [item.item_id]: num }));
                          }}
                          keyboardType="numeric"
                        />

                        <TouchableOpacity
                          onPress={() => {
                            const val = Math.min(item.quantity, currentVal + 1);
                            setPartialQuantities((prev) => ({ ...prev, [item.item_id]: val.toString() }));
                          }}
                          style={{
                            width: 36, height: 36, borderRadius: 18,
                            backgroundColor: colors.success + '20',
                            justifyContent: 'center', alignItems: 'center',
                          }}
                        >
                          <Ionicons name="add" size={20} color={colors.success} />
                        </TouchableOpacity>

                        <TouchableOpacity
                          onPress={() => {
                            setPartialQuantities((prev) => ({ ...prev, [item.item_id]: item.quantity.toString() }));
                          }}
                          style={{
                            paddingHorizontal: Spacing.sm, paddingVertical: 6,
                            borderRadius: BorderRadius.sm, backgroundColor: colors.primary + '20',
                          }}
                        >
                          <Text style={{ color: colors.primary, fontSize: FontSize.xs, fontWeight: '600' }}>{t('common.all')}</Text>
                        </TouchableOpacity>
                      </View>

                      {currentVal > item.quantity && (
                        <Text style={{ color: colors.danger, fontSize: FontSize.xs, marginTop: 4 }}>
                          {t('orders.exceeds_ordered_qty', { count: item.quantity })}
                        </Text>
                      )}

                      <View style={{ marginTop: Spacing.sm }}>
                        <Text style={[styles.formLabel, { marginBottom: 6 }]}>
                          {t('orders.actual_unit_price_label')}
                        </Text>
                        <TextInput
                          style={[styles.formInput, { backgroundColor: colors.bgMid }]}
                          value={partialActualUnitPrices[item.item_id] || ''}
                          onChangeText={(text) => {
                            const normalized = text.replace(',', '.').replace(/[^0-9.]/g, '');
                            setPartialActualUnitPrices((prev) => ({ ...prev, [item.item_id]: normalized }));
                          }}
                          placeholder={String(item.unit_price || 0)}
                          placeholderTextColor={colors.textMuted}
                          keyboardType="decimal-pad"
                        />
                        <Text style={{ color: colors.textMuted, fontSize: 11, marginTop: 6 }}>
                          {t('orders.actual_unit_price_hint')}
                        </Text>
                      </View>
                    </View>
                  );
                })}

                <View style={styles.formGroup}>
                  <Text style={[styles.formLabel, { marginTop: Spacing.md }]}>{t('common.notes')} ({t('common.optional')})</Text>
                  <TextInput
                    style={[styles.formInput, { minHeight: 60, textAlignVertical: 'top' }]}
                    value={partialNotes}
                    onChangeText={setPartialNotes}
                    placeholder={t('orders.partial_notes_placeholder')}
                    placeholderTextColor={colors.textMuted}
                    multiline
                    numberOfLines={2}
                  />
                </View>
              </ScrollView>

              <TouchableOpacity
                style={[styles.submitBtn, { backgroundColor: '#FF9800', marginTop: Spacing.md, flexDirection: 'row', justifyContent: 'center', gap: 8 }, partialSaving && styles.submitBtnDisabled]}
                onPress={submitPartialDelivery}
                disabled={partialSaving}
              >
                {partialSaving ? (
                  <ActivityIndicator color="#fff" />
                ) : (
                  <>
                    <Ionicons name="checkmark-circle" size={20} color="#FFF" />
                    <Text style={styles.submitBtnText}>{t('orders.confirm_receipt')}</Text>
                  </>
                )}
              </TouchableOpacity>
        </KeyboardAwareModal>}

        {/* Return Detail Modal */}
        {showReturnDetailModal && <Modal visible={showReturnDetailModal} animationType="slide" transparent>
          <KeyboardOverlay style={styles.modalOverlay}>
            <View style={styles.modalContent}>
              <View style={styles.modalHeader}>
                <Text style={styles.modalTitle}>{t('orders.return_detail')}</Text>
                <TouchableOpacity onPress={() => setShowReturnDetailModal(false)}>
                  <Ionicons name="close" size={24} color={colors.text} />
                </TouchableOpacity>
              </View>

              {returnDetail ? (
                <ScrollView style={styles.modalScroll}>
                  <View style={styles.detailSection}>
                    <Text style={styles.detailSectionTitle}>{t('common.info')}</Text>
                    <View style={styles.detailRow}>
                      <Ionicons name={returnDetail.type === 'customer' ? 'person-outline' : 'business-outline'} size={16} color={colors.primaryLight} />
                      <Text style={styles.detailRowText}>
                        {returnDetail.type === 'customer' ? t('orders.customer_return') : returnDetail.supplier_name || t('orders.supplier_return')}
                      </Text>
                    </View>
                    <View style={styles.detailRow}>
                      <Text style={styles.detailRowSubtext}>{t('orders.created_at')} : {formatDate(returnDetail.created_at)}</Text>
                    </View>
                    {returnDetail.order_id && (
                      <View style={styles.detailRow}>
                        <Text style={styles.detailRowSubtext}>{t('orders.related_order')} : {returnDetail.order_id}</Text>
                      </View>
                    )}
                  </View>

                  <View style={styles.detailSection}>
                    <Text style={styles.detailSectionTitle}>{t('orders.returned_items')}</Text>
                    {returnDetail.items.map((item, index) => (
                      <View key={index} style={styles.detailItemRow}>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.detailItemName}>{item.product_name}{(item as any).variant_name ? ` — ${(item as any).variant_name}` : ''}</Text>
                          <Text style={styles.detailItemSub}>
                            {item.quantity} x {formatCurrency(item.unit_price, user?.currency)}
                          </Text>
                          {item.reason && (
                            <Text style={[styles.detailItemSub, { color: colors.textMuted }]}>
                              {t('orders.reason')} : {item.reason}
                            </Text>
                          )}
                        </View>
                        <Text style={styles.detailItemTotal}>{formatCurrency(item.quantity * item.unit_price, user?.currency)}</Text>
                      </View>
                    ))}
                  </View>

                  {returnDetail.notes && (
                    <View style={styles.detailSection}>
                      <Text style={styles.detailSectionTitle}>{t('common.notes')}</Text>
                      <Text style={styles.detailNotes}>{returnDetail.notes}</Text>
                    </View>
                  )}

                  <View style={styles.totalRow}>
                    <Text style={styles.totalLabel}>{t('common.total')}</Text>
                    <Text style={styles.totalValue}>{formatCurrency(returnDetail.total_amount, user?.currency)}</Text>
                  </View>

                  {returnDetail.credit_note_id && (
                    <View style={[styles.detailSection, { marginTop: Spacing.md }]}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, padding: Spacing.sm, backgroundColor: colors.success + '15', borderRadius: BorderRadius.md }}>
                        <Ionicons name="document-text-outline" size={20} color={colors.success} />
                        <View>
                          <Text style={{ color: colors.success, fontWeight: '700', fontSize: FontSize.sm }}>{t('orders.credit_note_generated')}</Text>
                          <Text style={{ color: colors.textMuted, fontSize: FontSize.xs }}>{returnDetail.credit_note_id}</Text>
                        </View>
                      </View>
                    </View>
                  )}

                  {returnDetail.status === 'pending' && (
                    <TouchableOpacity
                      style={[styles.submitBtn, { backgroundColor: colors.success, marginTop: Spacing.md, flexDirection: 'row', justifyContent: 'center', gap: 8 }, completingReturn && styles.submitBtnDisabled]}
                      onPress={() => completeReturn(returnDetail.return_id)}
                      disabled={completingReturn}
                    >
                      {completingReturn ? (
                        <ActivityIndicator color="#fff" />
                      ) : (
                        <>
                          <Ionicons name="checkmark-done" size={20} color="#fff" />
                          <Text style={styles.submitBtnText}>{t('orders.complete_return_generate_credit_note')}</Text>
                        </>
                      )}
                    </TouchableOpacity>
                  )}
                </ScrollView>
              ) : null}
            </View>
          </KeyboardOverlay>
        </Modal>}

        {/* Create Return Modal */}
        {showReturnModal && <KeyboardAwareModal
          visible={showReturnModal}
          onClose={requestCloseReturnModal}
          backgroundColor={colors.bgMid}
          borderColor={colors.glassBorder}
          maxHeightRatio={0.92}
          scroll={false}
        >
              <View style={styles.modalHeader}>
                <Text style={styles.modalTitle}>{t('orders.new_return')}</Text>
                <TouchableOpacity onPress={requestCloseReturnModal} disabled={returnSaving}>
                  <Ionicons name="close" size={24} color={colors.text} />
                </TouchableOpacity>
              </View>

              <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: Spacing.md }}>
                {/* Return type */}
                <View style={styles.formGroup}>
                  <Text style={styles.formLabel}>{t('orders.return_type')}</Text>
                  <View style={{ flexDirection: 'row', gap: Spacing.sm }}>
                    <TouchableOpacity
                      style={[styles.filterChip, returnType === 'supplier' && styles.filterChipActive, { flex: 1, justifyContent: 'center' }]}
                      onPress={() => setReturnType('supplier')}
                    >
                      <Ionicons name="business-outline" size={14} color={returnType === 'supplier' ? colors.primaryLight : colors.textMuted} style={{ marginRight: 4 }} />
                      <Text style={[styles.filterText, returnType === 'supplier' && styles.filterTextActive]}>{t('orders.supplier')}</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[styles.filterChip, returnType === 'customer' && styles.filterChipActive, { flex: 1, justifyContent: 'center' }]}
                      onPress={() => setReturnType('customer')}
                    >
                      <Ionicons name="person-outline" size={14} color={returnType === 'customer' ? colors.primaryLight : colors.textMuted} style={{ marginRight: 4 }} />
                      <Text style={[styles.filterText, returnType === 'customer' && styles.filterTextActive]}>{t('orders.customer')}</Text>
                    </TouchableOpacity>
                  </View>
                </View>

                {/* Items */}
                <View style={styles.formGroup}>
                  <Text style={styles.formLabel}>{t('orders.items_to_return')}</Text>

                  {returnItems.map((item, index) => (
                    <View key={index} style={{ padding: Spacing.sm, borderWidth: 1, borderColor: colors.divider, borderRadius: BorderRadius.md, marginBottom: Spacing.sm }}>
                      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                        <Text style={{ color: colors.text, fontWeight: '600', fontSize: FontSize.sm, flex: 1 }} numberOfLines={1}>
                          {item.product_name}
                        </Text>
                        <TouchableOpacity onPress={() => removeReturnItem(index)}>
                          <Ionicons name="trash-outline" size={18} color={colors.danger} />
                        </TouchableOpacity>
                      </View>

                      <View style={{ flexDirection: 'row', gap: Spacing.sm, marginTop: Spacing.sm, alignItems: 'center' }}>
                        <View style={{ flex: 1 }}>
                          <Text style={{ color: colors.textMuted, fontSize: FontSize.xs }}>{t('common.quantity_short')}</Text>
                          <TextInput
                            style={[styles.formInput, { paddingVertical: Spacing.xs, textAlign: 'center' }]}
                            value={item.quantity.toString()}
                            onChangeText={(t) => updateReturnItem(index, 'quantity', parseInt(t.replace(/[^0-9]/g, '')) || 0)}
                            keyboardType="numeric"
                          />
                        </View>
                        <View style={{ flex: 1 }}>
                          <Text style={{ color: colors.textMuted, fontSize: FontSize.xs }}>{t('common.unit_price_short')}</Text>
                          <TextInput
                            style={[styles.formInput, { paddingVertical: Spacing.xs, textAlign: 'center' }]}
                            value={item.unit_price.toString()}
                            onChangeText={(t) => updateReturnItem(index, 'unit_price', parseFloat(t.replace(/[^0-9.]/g, '')) || 0)}
                            keyboardType="numeric"
                          />
                        </View>
                        <View style={{ flex: 1.5 }}>
                          <Text style={{ color: colors.textMuted, fontSize: FontSize.xs }}>{t('orders.reason')}</Text>
                          <TextInput
                            style={[styles.formInput, { paddingVertical: Spacing.xs }]}
                            value={item.reason || ''}
                            onChangeText={(t) => updateReturnItem(index, 'reason', t)}
                            placeholder={t('orders.reason_placeholder')}
                            placeholderTextColor={colors.textMuted}
                          />
                        </View>
                      </View>

                      <Text style={{ color: colors.textSecondary, fontSize: FontSize.xs, marginTop: 4, textAlign: 'right' }}>
                        {t('common.subtotal')} : {formatCurrency(item.quantity * item.unit_price, user?.currency)}
                      </Text>
                    </View>
                  ))}

                  {/* Add product search */}
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, marginTop: Spacing.xs }}>
                    <View style={[styles.formInput, { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 0, height: 44 }]}>
                      <Ionicons name="search" size={16} color={colors.textMuted} />
                      <TextInput
                        style={{ flex: 1, color: colors.text, fontSize: FontSize.sm }}
                        value={returnProductSearch}
                        onChangeText={setReturnProductSearch}
                        placeholder={t('orders.add_product_placeholder')}
                        placeholderTextColor={colors.textMuted}
                      />
                    </View>
                  </View>

                  {returnProductSearch.length > 0 && (
                    <View style={{ maxHeight: 150, borderWidth: 1, borderColor: colors.divider, borderRadius: BorderRadius.md, marginTop: 4 }}>
                      <ScrollView nestedScrollEnabled>
                        {returnProducts
                          .filter((p) => p.name.toLowerCase().includes(returnProductSearch.toLowerCase()))
                          .slice(0, 10)
                          .map((p) => (
                            <TouchableOpacity
                              key={p.product_id}
                              style={{ padding: Spacing.sm, borderBottomWidth: 1, borderBottomColor: colors.divider, flexDirection: 'row', alignItems: 'center', gap: 8 }}
                              onPress={() => addReturnProduct(p)}
                            >
                              <Ionicons name="add-circle" size={18} color={colors.primary} />
                              <Text style={{ color: colors.text, fontSize: FontSize.sm, flex: 1 }}>{p.name}</Text>
                              <Text style={{ color: colors.textMuted, fontSize: FontSize.xs }}>{formatCurrency(p.selling_price || 0, user?.currency)}</Text>
                            </TouchableOpacity>
                          ))}
                      </ScrollView>
                    </View>
                  )}
                </View>

                {/* Notes */}
                <View style={styles.formGroup}>
                  <Text style={styles.formLabel}>{t('common.notes')}</Text>
                  <TextInput
                    style={[styles.formInput, { minHeight: 60, textAlignVertical: 'top' }]}
                    value={returnNotes}
                    onChangeText={setReturnNotes}
                    placeholder={t('orders.return_notes_placeholder')}
                    placeholderTextColor={colors.textMuted}
                    multiline
                    numberOfLines={2}
                  />
                </View>

                {/* Total */}
                {returnItems.length > 0 && (
                  <View style={[styles.totalRow, { marginBottom: Spacing.md }]}>
                    <Text style={styles.totalLabel}>{t('orders.total_return')}</Text>
                    <Text style={styles.totalValue}>
                      {formatCurrency(returnItems.reduce((sum, i) => sum + i.quantity * i.unit_price, 0), user?.currency)}
                    </Text>
                  </View>
                )}
              </ScrollView>

              <TouchableOpacity
                style={[styles.submitBtn, { backgroundColor: colors.primary, marginTop: Spacing.sm, flexDirection: 'row', justifyContent: 'center', gap: 8 }, returnSaving && styles.submitBtnDisabled]}
                onPress={submitReturn}
                disabled={returnSaving}
              >
                {returnSaving ? (
                  <ActivityIndicator color="#fff" />
                ) : (
                  <>
                    <Ionicons name="return-down-back" size={20} color="#fff" />
                    <Text style={styles.submitBtnText}>{t('orders.create_return')}</Text>
                  </>
                )}
              </TouchableOpacity>
        </KeyboardAwareModal>}

        <ScreenGuide
          visible={showGuide}
          onClose={() => { setShowGuide(false); markSeen(); }}
          title={ordersGuide.title}
          steps={ordersGuide.steps}
        />
      </LinearGradient >
    </PremiumGate>
  );
}

const getStyles = (colors: any, glassStyle: any, ecommerceWorkspace = false) => StyleSheet.create({
  gradient: { flex: 1 },
  container: { flex: 1 },
  content: { padding: Spacing.md, paddingTop: Spacing.xxl },
  loadingContainer: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  headerRow: {
    marginBottom: Spacing.md,
  },
  headerActionsRow: {
    marginTop: Spacing.sm,
    gap: Spacing.sm,
  },
  headerActionsGrid: {
    flexDirection: 'row',
    gap: Spacing.sm,
  },
  headerActionChip: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.xs,
    minHeight: 44,
    paddingHorizontal: Spacing.md,
    borderRadius: BorderRadius.full,
    backgroundColor: colors.glass,
    borderWidth: 1,
    borderColor: colors.glassBorder,
  },
  headerActionText: {
    color: colors.text,
    fontSize: FontSize.sm,
    fontWeight: '600',
    flexShrink: 1,
  },
  headerPrimaryActionChip: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  headerPrimaryActionText: {
    color: '#fff',
    fontSize: FontSize.sm,
    fontWeight: '700',
    flexShrink: 1,
  },
  pageTitle: { fontSize: FontSize.xl, fontWeight: '700', color: colors.text },
  subtitle: { fontSize: FontSize.sm, color: colors.textSecondary, marginTop: Spacing.xs },
  addBtn: {
    width: 44, height: 44, borderRadius: 22,
    backgroundColor: colors.primary, justifyContent: 'center', alignItems: 'center',
  },
  addBtnExtended: {
    width: 'auto',
    paddingHorizontal: Spacing.md,
    flexDirection: 'row',
    gap: Spacing.xs,
  },
  addBtnText: {
    color: '#fff',
    fontSize: FontSize.sm,
    fontWeight: '700',
  },
  filterScroll: { marginBottom: Spacing.md },
  sectionToggleCard: {
    ...glassStyle,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
    padding: Spacing.md,
    marginBottom: Spacing.md,
  },
  sectionToggleCopy: {
    flex: 1,
  },
  sectionToggleTitle: {
    color: colors.text,
    fontSize: FontSize.md,
    fontWeight: '700',
  },
  sectionToggleDescription: {
    color: colors.textSecondary,
    fontSize: FontSize.sm,
    marginTop: 4,
  },
  filterChip: {
    flexDirection: 'row', alignItems: 'center',
    paddingHorizontal: Spacing.md, paddingVertical: Spacing.sm,
    borderRadius: BorderRadius.full, backgroundColor: colors.glass,
    borderWidth: 1, borderColor: colors.glassBorder, marginRight: Spacing.sm,
  },
  filterChipActive: { backgroundColor: colors.primary + '30', borderColor: colors.primary },
  filterDot: { width: 8, height: 8, borderRadius: 4, marginRight: Spacing.xs },
  filterText: { color: colors.textSecondary, fontSize: FontSize.sm },
  filterTextActive: { color: colors.primaryLight, fontWeight: '600' },
  emptyState: { alignItems: 'center', paddingVertical: Spacing.xxl },
  emptyTitle: { fontSize: FontSize.lg, fontWeight: '700', color: colors.text, marginTop: Spacing.md },
  emptyText: { fontSize: FontSize.sm, color: colors.textSecondary, marginTop: Spacing.xs },
  tabs: { flexDirection: 'row', marginBottom: Spacing.md, gap: Spacing.sm },
  tabChip: {
    paddingHorizontal: Spacing.lg, paddingVertical: Spacing.sm,
    borderRadius: BorderRadius.md, backgroundColor: colors.glass,
    borderWidth: 1, borderColor: colors.glassBorder,
  },
  tabChipActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  tabText: { color: colors.textSecondary, fontSize: FontSize.sm, fontWeight: '600' },
  tabTextActive: { color: '#FFF' },
  orderCard: {
    ...glassStyle,
    padding: Spacing.md,
    borderRadius: BorderRadius.md,
    marginBottom: Spacing.md,
    borderWidth: 1,
    borderColor: colors.glassBorder,
  },
  orderHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: Spacing.sm,
  },
  orderSupplier: {
    fontSize: FontSize.md,
    fontWeight: '700',
    color: colors.text,
  },
  orderDate: {
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: 2,
  },
  orderInfo: { flex: 1 },
  orderNotes: { fontSize: FontSize.sm, color: colors.textSecondary, fontStyle: 'italic', marginBottom: Spacing.sm },
  orderActions: {
    flexDirection: 'row', justifyContent: 'flex-end', flexWrap: 'wrap', gap: Spacing.sm,
    borderTopWidth: 1, borderTopColor: colors.divider + '20', paddingTop: Spacing.sm,
  },
  actionBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, ...(ecommerceWorkspace ? { minHeight: 48, paddingHorizontal: 8 } : {}) },
  actionText: { fontSize: FontSize.xs, fontWeight: '600' },
  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
    gap: 4,
  },
  statusText: {
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
  },
  orderDetails: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: Spacing.sm,
    paddingTop: Spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.divider + '20',
  },
  orderDetail: {
    flex: 1,
  },
  orderDetailLabel: {
    fontSize: 10,
    color: colors.textMuted,
    textTransform: 'uppercase',
  },
  orderDetailValue: {
    fontSize: FontSize.sm,
    fontWeight: '600',
    color: colors.text,
    marginTop: 2,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'flex-end',
  },
  modalContent: {
    backgroundColor: colors.bgMid,
    borderTopLeftRadius: BorderRadius.xl,
    borderTopRightRadius: BorderRadius.xl,
    padding: Spacing.lg,
    maxHeight: '90%',
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: Spacing.lg,
  },
  modalTitle: {
    fontSize: FontSize.lg,
    fontWeight: '700',
    color: colors.text,
  },
  infoCard: {
    backgroundColor: colors.glass,
    borderRadius: BorderRadius.md,
    borderWidth: 1,
    borderColor: colors.glassBorder,
    padding: Spacing.md,
  },
  infoCardTitle: {
    color: colors.text,
    fontSize: FontSize.sm,
    fontWeight: '700',
    marginBottom: Spacing.xs,
  },
  infoCardText: {
    color: colors.textSecondary,
    fontSize: FontSize.sm,
    lineHeight: 20,
  },
  seeMoreBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
    paddingVertical: Spacing.sm, marginTop: Spacing.xs,
  },
  seeMoreText: { color: colors.primary, fontSize: FontSize.sm, fontWeight: '600' },
  modalScroll: {
    marginBottom: Spacing.lg,
  },
  // Form styles
  formGroup: {
    marginBottom: Spacing.md,
  },
  formLabel: {
    fontSize: FontSize.sm,
    fontWeight: '600',
    color: colors.textSecondary,
    marginBottom: Spacing.xs,
  },
  formInput: {
    backgroundColor: colors.glass,
    borderRadius: BorderRadius.md,
    padding: Spacing.md,
    color: colors.text,
    borderWidth: 1,
    borderColor: colors.glassBorder,
    fontSize: FontSize.md,
  },
  supplierSearch: {
    maxHeight: 200,
    backgroundColor: colors.bgMid,
    borderRadius: BorderRadius.md,
    marginTop: Spacing.xs,
    borderWidth: 1,
    borderColor: colors.divider,
  },
  supplierSearchItem: {
    padding: Spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.divider,
  },
  supplierSearchName: {
    color: colors.text,
    fontSize: FontSize.md,
    fontWeight: '600',
  },
  supplierSearchPhone: {
    color: colors.textSecondary,
    fontSize: FontSize.xs,
  },
  itemForm: {
    backgroundColor: colors.glass,
    padding: Spacing.md,
    borderRadius: BorderRadius.md,
    marginBottom: Spacing.md,
  },
  itemFormRow: {
    flexDirection: 'row',
    gap: Spacing.sm,
  },
  removeBtn: {
    alignSelf: 'flex-end',
    padding: Spacing.xs,
  },
  addItemBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    padding: Spacing.md,
    borderRadius: BorderRadius.md,
    borderWidth: 1,
    borderColor: colors.primary,
    borderStyle: 'dashed',
    marginBottom: Spacing.lg,
  },
  addItemText: {
    color: colors.primary,
    fontWeight: '700',
  },
  summaryCard: {
    ...glassStyle,
    padding: Spacing.md,
    marginBottom: Spacing.md,
    borderWidth: 1,
    borderColor: colors.primary + '30',
  },
  summaryHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: Spacing.md,
  },
  summaryTitle: {
    fontSize: FontSize.md,
    fontWeight: '700',
    color: colors.text,
  },
  summarySubtitle: {
    fontSize: FontSize.xs,
    color: colors.textMuted,
    marginTop: 2,
  },
  summaryClearBtn: {
    padding: 2,
  },
  summaryStats: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
  },
  summaryStatItem: {
    flex: 1,
  },
  summaryStatLabel: {
    fontSize: 10,
    color: colors.textSecondary,
    marginBottom: 2,
    textTransform: 'uppercase',
  },
  summaryStatValue: {
    fontSize: FontSize.md,
    fontWeight: '700',
    color: colors.text,
  },
  summaryStatDivider: {
    width: 1,
    height: 20,
    backgroundColor: colors.divider,
  },
  totalLabel: { fontSize: FontSize.md, fontWeight: '600', color: colors.textSecondary },
  totalValue: { fontSize: FontSize.xl, fontWeight: '700', color: colors.success },
  totalRow: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    paddingTop: Spacing.md, borderTopWidth: 1, borderTopColor: colors.divider,
  },
  historyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: Spacing.sm,
    borderRadius: BorderRadius.md,
    marginTop: Spacing.md,
  },
  historyBtnText: {
    color: '#FFF',
    fontSize: FontSize.sm,
    fontWeight: '700',
  },
  modalSubtitle: {
    fontSize: FontSize.xs,
    color: colors.textMuted,
    marginTop: 2,
  },
  historyTable: {
    marginTop: Spacing.sm,
  },
  tableHeader: {
    flexDirection: 'row',
    paddingVertical: Spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.divider,
    marginBottom: Spacing.xs,
  },
  tableHead: {
    fontSize: 10,
    fontWeight: '700',
    color: colors.textSecondary,
    textTransform: 'uppercase',
  },
  tableRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: Spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.divider + '40',
  },
  tableCell: {
    fontSize: FontSize.sm,
    color: colors.text,
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  submitBtn: {
    flex: 1, backgroundColor: colors.primary, borderRadius: BorderRadius.md,
    paddingVertical: Spacing.md, alignItems: 'center',
  },
  submitBtnDisabled: { opacity: 0.6 },
  submitBtnText: { color: colors.text, fontSize: FontSize.md, fontWeight: '700' },
  // Detail modal
  detailSection: { marginBottom: Spacing.md },
  detailSectionTitle: { fontSize: FontSize.sm, fontWeight: '700', color: colors.primaryLight, marginBottom: Spacing.sm, textTransform: 'uppercase', letterSpacing: 1 },
  detailRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, marginBottom: Spacing.xs },
  detailRowText: { fontSize: FontSize.md, fontWeight: '600', color: colors.text },
  detailRowSubtext: { fontSize: FontSize.sm, color: colors.textSecondary },
  detailItemRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: Spacing.sm, borderBottomWidth: 1, borderBottomColor: colors.divider },
  detailItemName: { fontSize: FontSize.md, fontWeight: '600', color: colors.text },
  sharePdfBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: Spacing.sm,
    paddingHorizontal: Spacing.md,
    borderRadius: BorderRadius.md,
    borderWidth: 1,
    borderColor: colors.primary,
    marginTop: Spacing.md,
    marginBottom: Spacing.sm,
    borderStyle: 'dashed',
  },
  sharePdfBtnText: {
    color: colors.primary,
    fontWeight: '700',
    fontSize: FontSize.sm,
  },
  detailItemSub: { fontSize: FontSize.sm, color: colors.textSecondary, marginTop: 2 },
  detailItemTotal: { fontSize: FontSize.md, fontWeight: '700', color: colors.text },
  detailNotes: { fontSize: FontSize.sm, color: colors.textSecondary, fontStyle: 'italic' },
  // Rating
  rateBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.sm,
    backgroundColor: colors.warning + '20',
    paddingVertical: Spacing.md,
    borderRadius: BorderRadius.md,
    marginTop: Spacing.md,
  },
  rateBtnText: {
    color: colors.warning,
    fontWeight: '700',
    fontSize: FontSize.md,
  },
  ratingStars: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: Spacing.sm,
    paddingVertical: Spacing.lg,
  },
  ratingLabel: {
    textAlign: 'center',
    fontSize: FontSize.md,
    color: colors.textSecondary,
    marginBottom: Spacing.md,
  },
});


