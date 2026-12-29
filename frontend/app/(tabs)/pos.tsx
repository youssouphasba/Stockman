import React, { useState, useCallback, useMemo, useEffect, useRef } from 'react';
import { useScrollToTop } from '@react-navigation/native';
import { useTranslation } from 'react-i18next';
import {
    View,
    Text,
    StyleSheet,
    ScrollView,
    FlatList,
    TouchableOpacity,
    TextInput,
    ActivityIndicator,
    Alert,
    useWindowDimensions,
    Modal,
    Platform,
    Image,
    Linking,
    } from 'react-native';
import Constants from 'expo-constants';
import DigitalReceiptModal from '../../components/DigitalReceiptModal';
import TapToPayModal, { type TapToPaySuccessPayload } from '../../components/TapToPayModal';
import { isTapToPayRegion } from '../../utils/tapToPay';
import { mergePosProductsOfflineState } from '../../services/offlineState';
import {
    findProductForScalePlu,
    normalizeScaleBarcodeConfig,
    parseScaleBarcode,
    type ScaleBarcodeConfig,
} from '../../utils/scaleBarcode';
import {
    normalizeThermalPrinterConfig,
    saleHasCashPayment,
    type ThermalPrinterConfig,
} from '../../utils/escpos';
import {
    isStockmanEscPosNativeAvailable,
    openCashDrawerMobile,
    printReceiptMobileThermal,
} from '../../utils/thermalPrinter';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useAuth } from '../../contexts/AuthContext';
import { useNetwork } from '../../hooks/useNetwork';
import BarcodeScanner from '../../components/BarcodeScanner';
import KeyboardAwareModal from '../../components/KeyboardAwareModal';
import {
    products as productsApi,
    sales as salesApi,
    fiscal as fiscalApi,
    tapToPay as tapToPayApi,
    type TapToPayStatus,
    customers as customersApi,
    stores as storesApi,
    ai as aiApi,
    tables,
    kitchen,
    restaurantOrders,
    userFeatures,
    RestaurantServiceMode,
    settings as settingsApi,
    orangeMoney as orangeMoneyApi,
    wave as waveApi,
    isWaveConnected,
    uploads,
    OrangeMoneyIntent,
    OrangeMoneyStatus,
    WaveIntent,
    WaveStatus,
    Product,
    Sale,
    Customer,
    Store,
    BasketSuggestion,
} from '../../services/api';
import { Spacing, BorderRadius, FontSize } from '../../constants/theme';
import { useTheme } from '../../contexts/ThemeContext';
import { formatCurrency, formatUserCurrency, getCurrencySymbol, formatNumber } from '../../utils/format';
import { getRestaurantServiceMode, isRestaurantBusiness } from '../../utils/business';
import { createScreenRefresh } from '../../utils/screenRefresh';
import {
    buildSaleMeasurementPayload,
    formatMeasurementQuantity,
    formatSaleQuantity,
    getAllowedSaleUnits,
    getInputStep,
    getQuickMeasurementPresets,
    isWeightedProduct,
    normalizeProductMeasurement,
} from '../../utils/measurement';

import { useSafeAreaInsets } from 'react-native-safe-area-context';
import ChangeCalculatorModal from '../../components/ChangeCalculatorModal';
import LineDiscountModal from '../../components/LineDiscountModal';
import DishCustomizationModal, { DishCustomizationResult, SelectedComboChoice, SelectedModifierChoice } from '../../components/DishCustomizationModal';
import SplitBillModal, { SplitPaymentEntry } from '../../components/SplitBillModal';
import QRCode from 'react-native-qrcode-svg';
import StaffPinSwitchModal from '../../components/StaffPinSwitchModal';
import { useDrawer } from '../../contexts/DrawerContext';
import { useAudioRecorder, requestRecordingPermissionsAsync, setAudioModeAsync, RecordingPresets } from 'expo-audio';
import * as FileSystem from 'expo-file-system/legacy';
import GuideTarget from '../../onboarding/GuideTarget';
import { useGuide } from '../../onboarding/GuideProvider';
import { getGuideRunState, guideSignal } from '../../onboarding/guideStore';
import KeyboardOverlay from '../../components/KeyboardOverlay';
import {
    hasMobileMoneyButton,
    isMobileMoneyRegion,
    mobileMoneyButtons,
    NO_MOBILE_MONEY_OPTIONS,
    type RestaurantPaymentOptions,
} from '../../../shared/restaurant';

export type CartItem = {
    cartKey: string;
    product: Product;
    variant_id?: string;
    variant_name?: string;
    variant_sku?: string;
    quantity: number;
    sold_quantity_input?: number;
    sold_unit?: string;
    measurement_type?: 'unit' | 'weight' | 'volume';
    pricing_unit?: string;
    discountType?: 'percentage' | 'fixed';
    discountValue?: number;
    item_notes?: string;
    selected_modifiers?: SelectedModifierChoice[];
    combo_choices?: SelectedComboChoice[];
    item_index?: number;
    persisted?: boolean;
};

export type POSSession = {
    id: string;
    cart: CartItem[];
    selectedCustomer: Customer | null;
    name: string;
};

export default function POSScreen() {
    const { user } = useAuth();
    return <POSWorkspace key={JSON.stringify([user?.user_id, user?.active_store_id])} />;
}

const POS_REFRESH_TTL_MS = 60_000;
const POS_PRODUCT_LIMIT = 500;
const INITIAL_PRODUCT_CARDS = 12;
// Clients affichés dans le sélecteur de la caisse : au-delà, la recherche trouve les autres.
const POS_CUSTOMER_RENDER_LIMIT = 50;

function POSWorkspace() {
    const { colors, glassStyle } = useTheme();
    const { t, i18n } = useTranslation();
    const router = useRouter();
    const { user, hasPermission, isOrgAdmin } = useAuth();
    const { isConnected } = useNetwork();
    const insets = useSafeAreaInsets();
    // Réappuyer sur l'onglet actif remonte en haut du catalogue.
    const productListRef = useRef<FlatList<any> | null>(null);
    useScrollToTop(productListRef);
    const { setDrawerContent } = useDrawer();
    const { width: screenWidth, height: screenHeight } = useWindowDimensions();
    const isMobile = screenWidth < 768;
    const isCompactPOS = isMobile && screenWidth <= 400;
    const styles = getStyles(colors, glassStyle, isMobile, screenWidth, isCompactPOS);
    const canWrite = hasPermission('pos', 'write');
    const [productList, setProductList] = useState<Product[]>([]);
    // Nombre total de produits de la boutique : s'il dépasse ceux chargés, la recherche interroge aussi le serveur.
    const [productTotal, setProductTotal] = useState(0);
    const [remoteSearchProducts, setRemoteSearchProducts] = useState<Product[]>([]);
    const [productsLoading, setProductsLoading] = useState(true);
    const [productLoadError, setProductLoadError] = useState<string | null>(null);
    const [refresh] = useState(() => createScreenRefresh<'products' | 'customers' | 'store' | 'settings' | 'tables'>(POS_REFRESH_TTL_MS));
    const wasConnected = useRef(isConnected);
    useEffect(() => {
        refresh.activate();
        return refresh.dispose;
    }, [refresh]);
    const [search, setSearch] = useState('');
    const [catalogViewMode, setCatalogViewMode] = useState<'grid' | 'list'>('grid');
    const guide = useGuide();
    const guideStepId = guide?.step?.id;
    const guideProductId = guide?.data.productId;
    const guideCatalogRefreshRef = useRef<string | null>(null);

    // Multi-sessions (Tabs)
    const [sessions, setSessions] = useState<POSSession[]>([
        { id: '1', cart: [], selectedCustomer: null, name: t('pos_screen.client_1') }
    ]);
    const [activeSessionId, setActiveSessionId] = useState('1');

    // Deriving current session data
    const activeSession = sessions.find(s => s.id === activeSessionId) || sessions[0];
    const cart = activeSession.cart;
    const selectedCustomer = activeSession.selectedCustomer;

    const [customerList, setCustomerList] = useState<Customer[]>([]);
    const createdCustomers = useRef<Customer[]>([]);
    const [customerSearch, setCustomerSearch] = useState('');
    const [showCustomerPickerModal, setShowCustomerPickerModal] = useState(false);
    const [checkoutLoading, setCheckoutLoading] = useState(false);
    const [trainingMode, setTrainingMode] = useState(false);
    const [isScannerVisible, setIsScannerVisible] = useState(false);
    const [gunMode, setGunMode] = useState(false);
    const [gunInput, setGunInput] = useState('');
    const [showReaderSetupModal, setShowReaderSetupModal] = useState(false);
    const [readerTestInput, setReaderTestInput] = useState('');
    const [readerTestLastCode, setReaderTestLastCode] = useState<string | null>(null);
    const [thermalPrinterConfig, setThermalPrinterConfig] = useState<ThermalPrinterConfig>(() =>
        normalizeThermalPrinterConfig(null),
    );
    const [tapToPayStatus, setTapToPayStatus] = useState<TapToPayStatus | null>(null);
    const [showTapToPayModal, setShowTapToPayModal] = useState(false);
    const [scaleBarcodeConfig, setScaleBarcodeConfig] = useState<ScaleBarcodeConfig>(() =>
        normalizeScaleBarcodeConfig(null, user?.currency),
    );
    const [lastScanBanner, setLastScanBanner] = useState<{
        tone: 'ok' | 'scale' | 'error';
        title: string;
        detail: string;
    } | null>(null);
    const scanBannerTimerRef = useRef<any>(null);
    const [continuousScan, setContinuousScan] = useState(false);
    const [showProductList, setShowProductList] = useState(!isMobile); // Hidden by default on mobile
    const [quantityDrafts, setQuantityDrafts] = useState<Record<string, string>>({});
    const lastPosScanRef = useRef<{ sku: string; time: number } | null>(null);
    // Voice to cart
    const [isVoiceRecording, setIsVoiceRecording] = useState(false);
    const [isVoiceProcessing, setIsVoiceProcessing] = useState(false);
    const [showVoiceModal, setShowVoiceModal] = useState(false);
    const [voiceAttempted, setVoiceAttempted] = useState(false);
    const [voiceTranscription, setVoiceTranscription] = useState('');
    const [voiceItems, setVoiceItems] = useState<any[]>([]);
    // Passages dictés qui correspondent à plusieurs produits : le commerçant choisit.
    const [voiceSuggestions, setVoiceSuggestions] = useState<any[]>([]);
    const [voiceChoices, setVoiceChoices] = useState<Record<number, string>>({});

    // Modals
    const [showCalculator, setShowCalculator] = useState(false);
    const [showDiscountModal, setShowDiscountModal] = useState(false);
    const [selectedCartItem, setSelectedCartItem] = useState<CartItem | null>(null);
    const [showWeightedModal, setShowWeightedModal] = useState(false);
    const [weightedDraftProduct, setWeightedDraftProduct] = useState<Product | null>(null);
    const [weightedEditingCartKey, setWeightedEditingCartKey] = useState<string | null>(null);
    const [weightedQuantityInput, setWeightedQuantityInput] = useState('1');
    const [weightedUnit, setWeightedUnit] = useState('g');

    // Quick Customer Creation
    const [showCustomerModal, setShowCustomerModal] = useState(false);
    const [newCustomerName, setNewCustomerName] = useState('');
    const [newCustomerPhone, setNewCustomerPhone] = useState('');
    const [createCustomerLoading, setCreateCustomerLoading] = useState(false);

    // Basket suggestions
    const [basketSuggestions, setBasketSuggestions] = useState<BasketSuggestion[]>([]);

    // Fetch basket suggestions when cart changes
    const suggestTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);
    useEffect(() => {
        if (cart.length === 0) {
            setBasketSuggestions([]);
            return;
        }
        if (suggestTimeout.current) clearTimeout(suggestTimeout.current);
        suggestTimeout.current = setTimeout(async () => {
            try {
                const pids = cart.map(c => c.product.product_id);
                const result = await aiApi.basketSuggestions(pids);
                // Filter out products already in cart
                const cartPids = new Set(pids);
                setBasketSuggestions((result.suggestions || []).filter(s => !cartPids.has(s.product_id)));
            } catch {
                // silent
            }
        }, 500);
        return () => { if (suggestTimeout.current) clearTimeout(suggestTimeout.current); };
    }, [cart]);

    // Digital Receipt
    const [showReceiptModal, setShowReceiptModal] = useState(false);
    const [lastSale, setLastSale] = useState<Sale | null>(null);
    const [currentStore, setCurrentStore] = useState<Store | null>(null);
    const [omStatus, setOmStatus] = useState<OrangeMoneyStatus | null>(null);
    const [omIntent, setOmIntent] = useState<OrangeMoneyIntent | null>(null);
    const [omLoading, setOmLoading] = useState(false);
    const [showMobileMoneyOptions, setShowMobileMoneyOptions] = useState(false);
    const [omSimulating, setOmSimulating] = useState(false);
    const omCompletedRef = useRef<string | null>(null);
    const [waveStatus, setWaveStatus] = useState<WaveStatus | null>(null);
    const [waveIntent, setWaveIntent] = useState<WaveIntent | null>(null);
    const [waveLoading, setWaveLoading] = useState(false);
    const waveCompletedRef = useRef<string | null>(null);
    // Wave/Orange Money : décision serveur (Sénégal + configurés), sinon aucun bouton.
    const [paymentOptions, setPaymentOptions] = useState<RestaurantPaymentOptions>(NO_MOBILE_MONEY_OPTIONS);
    // Déjà encaissé en règlements partiels sur la commande ouverte affichée.
    const [paidAmount, setPaidAmount] = useState(0);
    const omPendingPartialRef = useRef<SplitPaymentEntry[] | null>(null);
    const wavePendingPartialRef = useRef<SplitPaymentEntry[] | null>(null);
    // QR Wave seulement si Sénégal + interrupteur admin ouvert + clé connectée.
    const waveQrAllowed = isWaveConnected(waveStatus) && waveStatus?.wave_platform_enabled !== false && waveStatus?.mobile_money_available !== false;

    // Terminal selection (enterprise)
    const [selectedTerminal, setSelectedTerminal] = useState<string | null>(null);
    const [showTerminalModal, setShowTerminalModal] = useState(false);
    const terminalSelectedRef = useRef(false);
    const [storeLookupDone, setStoreLookupDone] = useState(false);

    // Restaurant / Fast-food mode
    const params = useLocalSearchParams<{ table_id?: string; open_nonce?: string }>();
    const [restaurantMode, setRestaurantMode] = useState(false);
    const [restaurantServiceMode, setRestaurantServiceMode] = useState<RestaurantServiceMode>('table');
    const [serviceType, setServiceType] = useState<'dine_in' | 'takeaway' | 'delivery'>('dine_in');
    const verifiedRestaurantMode = useRef<{ businessType: string | undefined; enabled: boolean; serviceMode: RestaurantServiceMode } | null>(null);
    const [tableList, setTableList] = useState<any[]>([]);
    const [selectedTable, setSelectedTable] = useState<any | null>(null);
    const [covers, setCovers] = useState(1);
    const [coversTouched, setCoversTouched] = useState(false);
    const [discountManagerPin, setDiscountManagerPin] = useState('');
    const [tipPercent, setTipPercent] = useState(0);
    const [serviceChargePercent, setServiceChargePercent] = useState(0);
    const [orderNotes, setOrderNotes] = useState('');
    const [showTableModal, setShowTableModal] = useState(false);
    const [showRestaurantOptions, setShowRestaurantOptions] = useState(false);
    const [openOrderId, setOpenOrderId] = useState<string | null>(null);
    const [openOrdersList, setOpenOrdersList] = useState<any[]>([]);
    const [showOpenOrdersModal, setShowOpenOrdersModal] = useState(false);
    const [loadingTableOrder, setLoadingTableOrder] = useState(false);
    const [customizingProduct, setCustomizingProduct] = useState<Product | null>(null);
    // Produit à variantes en attente de choix (taille, couleur…) avant ajout.
    const [variantPickerProduct, setVariantPickerProduct] = useState<Product | null>(null);
    const [showSplitBillModal, setShowSplitBillModal] = useState(false);
    const [showPreBillModal, setShowPreBillModal] = useState(false);
    const [showPinSwitchModal, setShowPinSwitchModal] = useState(false);
    const [hasStaffOperators, setHasStaffOperators] = useState(false);
    const [restaurantSettings, setRestaurantSettings] = useState<import('../../services/api').RestaurantServiceSettings | null>(null);
    const [mobileMoneyConfig, setMobileMoneyConfig] = useState<any>(null);
    const appliedServiceDefaultsRef = useRef(false);
    const [voidTargetItem, setVoidTargetItem] = useState<CartItem | null>(null);
    const [voidReason, setVoidReason] = useState('');
    const [voidManagerPin, setVoidManagerPin] = useState('');
    const handledTableParamRef = useRef<string | null>(null);

    // Register drawer menu items
    useFocusEffect(
        useCallback(() => {
            setDrawerContent(t('tabs.pos'), [
                { label: t('pos.voice_checkout', 'Checkout vocal'), icon: 'mic-outline', onPress: () => setShowVoiceModal(true) },
                { label: t('pos.associate_customer', 'Associer un client'), icon: 'person-add-outline', onPress: () => setShowCustomerModal(true) },
                ...(restaurantMode ? [{ label: t('pos.choose_table', 'Choisir une table'), icon: 'restaurant-outline', onPress: () => setShowTableModal(true) }] : []),
                { label: t('planner.title'), icon: 'calendar-outline', onPress: () => router.push('/(tabs)/planner' as any), plan: 'enterprise' as const },
                { label: t('pos.choose_terminal', 'Choisir un terminal'), icon: 'desktop-outline', onPress: () => setShowTerminalModal(true), plan: 'enterprise' as const },
            ]);
        }, [t, restaurantMode])
    );

    // Tax settings
    const [taxEnabled, setTaxEnabled] = useState(false);
    const [taxRate, setTaxRate] = useState(0);
    const [taxMode, setTaxMode] = useState<'ttc' | 'ht'>('ttc');
    const [taxSettingsStatus, setTaxSettingsStatus] = useState<'loading' | 'ready' | 'error'>('loading');
    const checkoutConfigReady = taxSettingsStatus === 'ready' && (!user?.active_store_id || storeLookupDone);

    const getProductionModeLabel = (product: Product) => {
        switch (product.production_mode) {
            case 'on_demand':
                return t('pos.production_mode_on_demand');
            case 'hybrid':
                return t('pos.production_mode_hybrid');
            default:
                return "A l'avance";
        }
    };

    const getProductionModeColor = (product: Product) => {
        switch (product.production_mode) {
            case 'on_demand':
                return colors.warning;
            case 'hybrid':
                return colors.info;
            default:
                return colors.success;
        }
    };

    const stockoutWarnMode = restaurantMode && restaurantSettings?.stockout_behavior === 'warn';
    const requiresFinishedStock = (product: Product) =>
        (product.production_mode || 'prepped') !== 'on_demand' && !stockoutWarnMode;

    const loadOpenOrders = useCallback(async () => {
        try {
            const orders = await restaurantOrders.listOpen();
            setOpenOrdersList(Array.isArray(orders) ? orders : []);
        } catch {
            // Ignored offline
        }
    }, []);

    const loadTables = useCallback((replace = false) => refresh.run('tables', async (isCurrent) => {
        try {
            const items = await tables.list();
            if (isCurrent()) setTableList(items);
            return true;
        } catch {
            return false;
        }
    }, { replace }), [refresh]);

    const loadProducts = useCallback((options?: { force?: boolean; replace?: boolean }) =>
        refresh.run('products', async (isCurrent) => {
            setProductsLoading(true);
            try {
                const features = await userFeatures.get().catch(() => null);
                if (!isCurrent()) return false;
                const cachedMode = verifiedRestaurantMode.current;
                const menuOnly = features
                    ? isRestaurantBusiness(features)
                    : (cachedMode && cachedMode.businessType === user?.business_type
                        ? cachedMode.enabled
                        : isRestaurantBusiness({ sector: user?.business_type }));
                const resolvedServiceMode = features
                    ? getRestaurantServiceMode(features)
                    : (cachedMode?.serviceMode || 'table');
                if (features) {
                    verifiedRestaurantMode.current = {
                        businessType: user?.business_type,
                        enabled: menuOnly,
                        serviceMode: resolvedServiceMode,
                    };
                }
                setRestaurantMode(menuOnly);
                setRestaurantServiceMode(resolvedServiceMode);
                if (typeof features?.has_staff_operators === 'boolean') {
                    setHasStaffOperators(features.has_staff_operators);
                }
                if (features?.mobile_money) setMobileMoneyConfig(features.mobile_money);
                if (features?.restaurant_settings) {
                    setRestaurantSettings(features.restaurant_settings);
                    if (!appliedServiceDefaultsRef.current && !selectedTable && !openOrderId) {
                        appliedServiceDefaultsRef.current = true;
                        setServiceType(features.restaurant_settings.default_order_type);
                        if (features.restaurant_settings.default_service_charge_percent > 0) {
                            setServiceChargePercent(features.restaurant_settings.default_service_charge_percent);
                        }
                    }
                } else if (resolvedServiceMode === 'counter') {
                    setServiceType((prev) => (prev === 'dine_in' && !selectedTable ? 'takeaway' : prev));
                }
                if (menuOnly) {
                    if (resolvedServiceMode !== 'counter') void loadTables(options?.replace);
                    void loadOpenOrders();
                }
                const response = await productsApi.list(undefined, 0, POS_PRODUCT_LIMIT, menuOnly ? true : undefined);
                if (!isCurrent()) return false;
                const items = await mergePosProductsOfflineState(response.items ?? response);
                if (!isCurrent()) return false;
                setProductList(items.filter((product) => product?.is_active !== false));
                setProductTotal(Number((response as any).total ?? items.length));
                setProductLoadError(null);
                return true;
            } catch (error) {
                if (isCurrent()) setProductLoadError(error instanceof Error ? error.message : t('pos.products_load_error', 'Impossible de charger les produits de cette boutique.'));
                return false;
            } finally {
                if (isCurrent()) setProductsLoading(false);
            }
        }, options), [loadTables, refresh, t, user?.business_type]);

    const loadCustomers = useCallback((replace = false) => refresh.run('customers', async (isCurrent) => {
        try {
            const before = createdCustomers.current.length;
            // Tous les clients, pas seulement la première page : sinon les clients au-delà sont introuvables à la caisse.
            const response = await customersApi.listAll(undefined, undefined, isCurrent);
            if (!isCurrent()) return false;
            const items = response.items;
            const ids = new Set(items.map((item) => item.customer_id));
            const justCreated = createdCustomers.current.slice(before).filter((item) => !ids.has(item.customer_id));
            setCustomerList([...items, ...justCreated]);
            return true;
        } catch {
            return false;
        }
    }, { replace }), [refresh]);

    const loadStore = useCallback(() => refresh.run('store', async (isCurrent) => {
        try {
            const stores = await storesApi.list();
            if (!isCurrent()) return false;
            const active = stores.find((store) => store.store_id === user?.active_store_id);
            if (active) {
                setCurrentStore(active);
                if (user?.plan === 'enterprise' && (active.terminals || []).length > 1 && !terminalSelectedRef.current) {
                    setShowTerminalModal(true);
                }
            }
            return true;
        } catch {
            return false;
        } finally {
            if (isCurrent()) setStoreLookupDone(true);
        }
    }), [refresh, user?.active_store_id, user?.plan]);

    const loadTaxSettings = useCallback((force = false) => refresh.run('settings', async (isCurrent) => {
        setTaxSettingsStatus((status) => status === 'ready' ? status : 'loading');
        try {
            const settings = await settingsApi.get();
            if (!isCurrent()) return false;
            setTaxEnabled(settings.tax_enabled ?? false);
            setTaxRate(settings.tax_rate ?? 0);
            setTaxMode(settings.tax_mode === 'ht' ? 'ht' : 'ttc');
            const parsedScale = normalizeScaleBarcodeConfig(settings.scale_barcode_config, user?.currency);
            setScaleBarcodeConfig(parsedScale);
            if (!terminalSelectedRef.current && parsedScale.default_scanner_gun) {
                setGunMode(true);
            }
            setThermalPrinterConfig(normalizeThermalPrinterConfig(settings.thermal_printer_config));
            setTaxSettingsStatus('ready');
            return true;
        } catch {
            if (isCurrent()) setTaxSettingsStatus((status) => status === 'ready' ? status : 'error');
            return false;
        }
    }, { force }), [refresh]);

    useFocusEffect(useCallback(() => {
        if (!isTapToPayRegion((user as any)?.country_code, (user as any)?.currency)) {
            setTapToPayStatus(null);
            return;
        }
        let cancelled = false;
        tapToPayApi.getStatus()
            .then((next) => { if (!cancelled) setTapToPayStatus(next); })
            .catch(() => { if (!cancelled) setTapToPayStatus(null); });
        return () => { cancelled = true; };
    }, [(user as any)?.country_code, (user as any)?.currency, user?.active_store_id]));

    useFocusEffect(useCallback(() => {
        if (guideStepId !== 'pos_pick') return;
        setSearch('');
        setShowProductList(true);
    }, [guideStepId]));

    useEffect(() => {
        if (guideStepId !== 'pos_pick' || !guideProductId || guideCatalogRefreshRef.current === guideProductId) return;
        if (productList.some((product) => product.product_id === guideProductId)) return;
        guideCatalogRefreshRef.current = guideProductId;
        void loadProducts({ force: true });
    }, [guideProductId, guideStepId, loadProducts, productList]);

    useFocusEffect(useCallback(() => {
        if (!user?.user_id) return;
        const reconnected = Boolean(isConnected && !wasConnected.current);
        wasConnected.current = isConnected;
        void loadProducts({ force: reconnected });
        void loadCustomers();
        void loadStore();
        void loadTaxSettings(reconnected);
        void orangeMoneyApi.status().then(setOmStatus).catch(() => null);
        void waveApi.status().then(setWaveStatus).catch(() => setWaveStatus(null));
        void restaurantOrders.paymentOptions().then(setPaymentOptions).catch(() => setPaymentOptions(NO_MOBILE_MONEY_OPTIONS));
    }, [isConnected, loadCustomers, loadProducts, loadStore, loadTaxSettings, user?.user_id]));

    const normalizeSearchText = (value: unknown) =>
        String(value || '')
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, ' ')
            .trim();

    // Gros catalogue : les produits au-delà de ceux chargés restent trouvables par la recherche du serveur.
    const catalogTruncated = productTotal > productList.length;
    useEffect(() => {
        const query = search.trim();
        if (!catalogTruncated || query.length < 2) {
            setRemoteSearchProducts([]);
            return;
        }
        let cancelled = false;
        const timer = setTimeout(() => {
            productsApi.list(undefined, 0, 50, restaurantMode ? true : undefined, query)
                .then((response) => mergePosProductsOfflineState(response.items ?? (response as any)))
                .then((items) => { if (!cancelled) setRemoteSearchProducts(items.filter((product) => product?.is_active !== false)); })
                .catch(() => { if (!cancelled) setRemoteSearchProducts([]); });
        }, 350);
        return () => { cancelled = true; clearTimeout(timer); };
    }, [catalogTruncated, restaurantMode, search]);

    const filteredProducts = useMemo(() => {
        const tokens = normalizeSearchText(search).split(' ').filter(Boolean);
        const loadedIds = new Set(productList.map((product) => product.product_id));
        const extraProducts = tokens.length > 0
            ? remoteSearchProducts.filter((product) => !loadedIds.has(product.product_id))
            : [];
        return productList
            .filter(p => {
                if (p.product_type === 'raw_material') return false;
                if (restaurantMode && !p.is_menu_item) return false;
                if (tokens.length === 0) return true;
                const haystack = normalizeSearchText([
                    p.name,
                    p.sku,
                    (p as any).barcode,
                    (p as any).category,
                    (p as any).category_name,
                    (p as any).description,
                ].filter(Boolean).join(' '));
                return tokens.every(token => haystack.includes(token));
            })
            .concat(extraProducts.filter((p) => p.product_type !== 'raw_material' && (!restaurantMode || p.is_menu_item)))
            .sort((a, b) => {
                const aAvailable = requiresFinishedStock(a) ? Number(a.quantity || 0) > 0 : true;
                const bAvailable = requiresFinishedStock(b) ? Number(b.quantity || 0) > 0 : true;
                if (aAvailable !== bAvailable) return aAvailable ? -1 : 1;
                return normalizeSearchText(a.name).localeCompare(normalizeSearchText(b.name));
            });
    }, [productList, remoteSearchProducts, restaurantMode, search]);

    const filteredCustomers = useMemo(() => {
        const normalizedSearch = normalizeSearchText(customerSearch);
        if (!normalizedSearch) return customerList;
        return customerList.filter(customer => {
            const haystack = normalizeSearchText([
                customer.name,
                customer.phone,
                customer.email,
            ].filter(Boolean).join(' '));
            return haystack.includes(normalizedSearch);
        });
    }, [customerList, customerSearch]);
    const shownCustomers = filteredCustomers.slice(0, POS_CUSTOMER_RENDER_LIMIT);
    const hiddenCustomerCount = filteredCustomers.length - shownCustomers.length;

    const getProductScanCodes = (product: Product) =>
        [
            product.sku,
            (product as any).barcode,
            ...((product.variants || [])
                .filter((variant) => variant.is_active !== false)
                .flatMap((variant) => [variant.sku, variant.barcode])),
        ]
            .map(code => String(code || '').trim())
            .filter(Boolean);

    const updateActiveSession = (updater: (s: POSSession) => POSSession) => {
        setSessions(prev => prev.map(s => s.id === activeSessionId ? updater(s) : s));
    };

    const setCartItems = (items: CartItem[]) => {
        updateActiveSession(s => ({
            ...s,
            cart: items,
        }));
    };

    const getProductQuantityInCart = (productId: string) =>
        cart
            .filter(item => item.product.product_id === productId && !item.persisted)
            .reduce((sum, item) => sum + Number(item.quantity || 0), 0);

    const closeWeightedModal = () => {
        setShowWeightedModal(false);
        setWeightedDraftProduct(null);
        setWeightedEditingCartKey(null);
        setWeightedQuantityInput('1');
        setWeightedUnit('g');
    };

    const openWeightedModal = (product: Product, existingItem?: CartItem) => {
        const normalizedProduct = normalizeProductMeasurement(product);
        setWeightedDraftProduct({ ...product, ...normalizedProduct });
        setWeightedEditingCartKey(existingItem?.cartKey || null);
        setWeightedQuantityInput(String(existingItem?.sold_quantity_input ?? existingItem?.quantity ?? 1));
        setWeightedUnit(existingItem?.sold_unit || normalizedProduct.pricing_unit || normalizedProduct.unit || 'g');
        setShowWeightedModal(true);
    };

    const hydrateCartFromOpenOrder = useCallback((order: any) => {
        setOpenOrderId(order.sale_id);
        setPaidAmount(Number(order.paid_amount || 0));
        if (order.covers) { setCovers(order.covers); setCoversTouched(true); }
        if (order.service_type === 'dine_in' || order.service_type === 'takeaway' || order.service_type === 'delivery') {
            setServiceType(order.service_type);
        }
        const activeItems = (order.items || [])
            .map((item: any, index: number) => ({ item, index }))
            .filter(({ item }: any) => !item.voided);
        setCartItems(activeItems.map(({ item, index }: any) => {
            const prod = productList.find(p => p.product_id === item.product_id);
            const itemPrice = item.selling_price ?? item.price ?? prod?.selling_price ?? 0;
            return {
                cartKey: `persisted_${order.sale_id}_${index}`,
                item_index: index,
                product: prod ? {
                    ...prod,
                    selling_price: itemPrice,
                    tax_rate: item.tax_rate ?? prod.tax_rate,
                    kitchen_station: item.station ?? prod.kitchen_station,
                    pricing_unit: item.pricing_unit ?? prod.pricing_unit,
                    measurement_type: item.measurement_type ?? prod.measurement_type,
                } : {
                    product_id: item.product_id,
                    name: item.product_name || t('common.article'),
                    selling_price: itemPrice,
                    tax_rate: item.tax_rate,
                    quantity: item.quantity ?? 0,
                    pricing_unit: item.pricing_unit,
                    measurement_type: item.measurement_type,
                    unit: t('products.default_unit'),
                    purchase_price: 0,
                    min_stock: 0,
                    max_stock: 0,
                    is_active: true,
                    product_type: 'standard',
                    kitchen_station: item.station || 'plat',
                } as Product,
                variant_id: item.variant_id || undefined,
                variant_name: item.variant_name || undefined,
                variant_sku: item.variant_sku || undefined,
                quantity: item.quantity || 1,
                sold_quantity_input: item.sold_quantity_input ?? item.quantity ?? 1,
                sold_unit: item.sold_unit,
                measurement_type: item.measurement_type,
                pricing_unit: item.pricing_unit,
                item_notes: item.item_notes || undefined,
                selected_modifiers: item.selected_modifiers || [],
                combo_choices: item.combo_choices || [],
                persisted: true,
            };
        }));
    }, [productList, setCartItems, t]);

    const loadOpenTableOrder = useCallback(async (table: any) => {
        if (!table?.table_id) {
            setOpenOrderId(null);
            setCartItems([]);
            return;
        }

        setLoadingTableOrder(true);
        try {
            const order = await restaurantOrders.getTableOrder(table.table_id);
            if (order?.sale_id) {
                hydrateCartFromOpenOrder(order);
            } else {
                setOpenOrderId(null);
                setCartItems([]);
            }
        } catch {
            setOpenOrderId(null);
            setCartItems([]);
        } finally {
            setLoadingTableOrder(false);
        }
    }, [hydrateCartFromOpenOrder, setCartItems]);

    useEffect(() => {
        const tableIdParam = typeof params?.table_id === 'string' ? params.table_id : null;
        const openNonce = typeof params?.open_nonce === 'string' ? params.open_nonce : '';
        const paramKey = tableIdParam ? `${tableIdParam}:${openNonce}` : null;
        if (!tableIdParam || !paramKey || tableList.length === 0 || handledTableParamRef.current === paramKey) return;
        const target = tableList.find((tb) => tb.table_id === tableIdParam);
        if (!target) return;
        handledTableParamRef.current = paramKey;
        setSelectedTable(target);
        setServiceType('dine_in');
        const coversParam = Number((params as any)?.covers);
        if (Number.isFinite(coversParam) && coversParam >= 1) setCovers(Math.floor(coversParam));
        else if (target.covers) setCovers(target.covers);
        void loadOpenTableOrder(target);
        router.setParams({ table_id: undefined, open_nonce: undefined, covers: undefined } as any);
    }, [params?.table_id, params?.open_nonce, (params as any)?.covers, tableList, loadOpenTableOrder, router]);

    const confirmWeightedSelection = () => {
        if (!weightedDraftProduct) return;

        const inputQty = parseFloat(String(weightedQuantityInput).replace(',', '.'));
        if (!inputQty || inputQty <= 0) {
            Alert.alert(t('common.error'), t('products.invalid_quantity'));
            return;
        }

        try {
            const product = normalizeProductMeasurement(weightedDraftProduct);
            const measurementPayload = buildSaleMeasurementPayload(product, inputQty, weightedUnit);
            const currentQtyInCart = cart
                .filter(item => item.product.product_id === product.product_id && !item.persisted && item.cartKey !== weightedEditingCartKey)
                .reduce((sum, item) => sum + (item.quantity || 0), 0);

            if (requiresFinishedStock(product) && currentQtyInCart + measurementPayload.quantity > product.quantity) {
                Alert.alert(
                    t('pos.insufficient_stock'),
                    t('pos.not_enough_stock_detail', {
                        qty: formatMeasurementQuantity(product.quantity, product.display_unit || product.unit),
                        unit: '',
                        name: product.name,
                    }),
                );
                return;
            }

            updateActiveSession(session => {
                if (weightedEditingCartKey) {
                    return {
                        ...session,
                        cart: session.cart.map(item =>
                            item.cartKey === weightedEditingCartKey
                                ? {
                                    ...item,
                                    quantity: measurementPayload.quantity,
                                    sold_quantity_input: measurementPayload.sold_quantity_input,
                                    sold_unit: measurementPayload.sold_unit,
                                    measurement_type: measurementPayload.measurement_type,
                                    pricing_unit: measurementPayload.pricing_unit,
                                }
                                : item
                        ),
                    };
                }

                return {
                    ...session,
                    cart: [
                        ...session.cart,
                        {
                            cartKey: `draft_${product.product_id}_${Date.now()}`,
                            product: { ...product, ...measurementPayload },
                            quantity: measurementPayload.quantity,
                            sold_quantity_input: measurementPayload.sold_quantity_input,
                            sold_unit: measurementPayload.sold_unit,
                            measurement_type: measurementPayload.measurement_type,
                            pricing_unit: measurementPayload.pricing_unit,
                            persisted: false,
                        },
                    ],
                };
            });

            closeWeightedModal();
            if (isMobile) setShowProductList(false);
            guideSignal('cart.added', { product_id: product.product_id });
        } catch (error: any) {
            Alert.alert(t('common.error'), error?.message || t('pos.add_quantity_error'));
        }
    };

    // Voice to cart recorder
    const voiceRecorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);

    const waitForVoiceRecordingUri = async () => {
        for (let attempt = 0; attempt < 8; attempt++) {
            const recorderStatus = typeof voiceRecorder.getStatus === 'function' ? voiceRecorder.getStatus() : null;
            const uri = recorderStatus?.url || voiceRecorder.uri;
            if (uri) return uri;
            await new Promise((resolve) => setTimeout(resolve, 120));
        }
        return null;
    };

    const readVoiceRecordingBase64 = async () => {
        for (let attempt = 0; attempt < 12; attempt++) {
            const recorderStatus = typeof voiceRecorder.getStatus === 'function' ? voiceRecorder.getStatus() : null;
            const candidateUris = [recorderStatus?.url, voiceRecorder.uri].filter(
                (value, index, array): value is string => Boolean(value) && array.indexOf(value) === index
            );

            for (const uri of candidateUris) {
                const fileInfo = await FileSystem.getInfoAsync(uri);
                if (!fileInfo.exists) {
                    continue;
                }
                if (typeof (fileInfo as any).size === 'number' && (fileInfo as any).size <= 0) {
                    continue;
                }

                const persistentUri = `${FileSystem.cacheDirectory}voice-to-cart-${Date.now()}-${attempt}.m4a`;

                try {
                    await FileSystem.copyAsync({ from: uri, to: persistentUri });
                    return await FileSystem.readAsStringAsync(persistentUri, {
                        encoding: FileSystem.EncodingType.Base64,
                    });
                } finally {
                    try {
                        const persistedInfo = await FileSystem.getInfoAsync(persistentUri);
                        if (persistedInfo.exists) {
                            await FileSystem.deleteAsync(persistentUri, { idempotent: true });
                        }
                    } catch {
                        // Ignore cleanup failures: the copied file is only a short-lived fallback.
                    }
                }
            }

            await new Promise((resolve) => setTimeout(resolve, 150));
        }

        throw new Error('No recording file');
    };

    const getVoiceToCartErrorMessage = (error: unknown) => {
        const rawMessage = error instanceof Error ? error.message.trim() : '';
        if (!rawMessage) {
            return t('pos.voice_failed', 'La reconnaissance vocale a échoué. Veuillez réessayer.');
        }
        const normalized = rawMessage.toLowerCase();
        if (normalized.includes('ai service not configured')) {
            return t('pos.voice_not_configured', 'Le service vocal n\'est pas configuré pour le moment.');
        }
        if (normalized.includes('audio_base64 required') || normalized.includes('no recording uri')) {
            return t('pos.voice_no_recording', 'Aucun enregistrement vocal exploitable n\'a été détecté. Veuillez réessayer.');
        }
        if (normalized.includes('transcription failed')) {
            return t('pos.voice_transcription_failed', 'La transcription vocale a échoué. Vérifiez votre connexion puis réessayez.');
        }
        if (normalized.includes('quota') || normalized.includes('limit') || normalized.includes('limite')) {
            return rawMessage;
        }
        if (normalized.includes('accès refusé') || normalized.includes('access denied') || normalized.includes('forbidden')) {
            return t('pos.voice_access_denied', 'Cette fonction vocale n\'est pas accessible pour ce compte actuellement.');
        }
        return rawMessage;
    };

    const startVoiceRecording = async () => {
        try {
            const { status } = await requestRecordingPermissionsAsync();
            if (status !== 'granted') {
                Alert.alert(
                    t('pos_screen.microphone_requis'),
                    t('pos_screen.stockman_a_besoin_d_acceder_a'),
                    [{ text: t('pos_screen.ok') }]
                );
                return;
            }
            await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
            await voiceRecorder.prepareToRecordAsync();
            await voiceRecorder.record();
            setIsVoiceRecording(true);
            setShowVoiceModal(true);
            setVoiceAttempted(false);
            setVoiceTranscription('');
            setVoiceItems([]);
            setVoiceSuggestions([]);
            setVoiceChoices({});
        } catch (err) {
            console.error('Voice recording start failed', err);
        }
    };

    const stopVoiceRecording = async () => {
        if (!isVoiceRecording) return;
        setIsVoiceRecording(false);
        setIsVoiceProcessing(true);
        try {
            await voiceRecorder.stop();
            const uri = await waitForVoiceRecordingUri();
            if (!uri) throw new Error('No recording URI');
            const base64 = await readVoiceRecordingBase64();
            const result = await aiApi.voiceToCart(base64, i18n.language, user?.active_store_id || undefined);
            setVoiceAttempted(true);
            setVoiceTranscription(result?.transcription || '');
            setVoiceItems(result?.items || []);
            setVoiceSuggestions((result?.suggestions || []).filter((group: any) => group?.options?.length > 0));
            setVoiceChoices({});
        } catch (err) {
            console.error('Voice to cart failed', err);
            Alert.alert(t('common.error'), getVoiceToCartErrorMessage(err));
            setShowVoiceModal(false);
        } finally {
            setIsVoiceProcessing(false);
            await setAudioModeAsync({ allowsRecording: false });
        }
    };

    const addVoiceItemsToCart = () => {
        const chosenItems = voiceSuggestions
            .map((group, index) => (group.options || []).find((option: any) => option.product_id === voiceChoices[index]))
            .filter(Boolean);
        for (const item of [...voiceItems, ...chosenItems]) {
            // Find the product in the loaded list, or fall back to the payload returned by voice-to-cart (large catalogs).
            const product =
                productList.find((p: Product) => p.product_id === item.product_id) ||
                (item.product as Product | undefined);
            if (!product) continue;
            // Add requested quantity
            for (let i = 0; i < item.quantity; i++) {
                addToCart(product);
            }
        }
        setShowVoiceModal(false);
        setVoiceAttempted(false);
        setVoiceItems([]);
        setVoiceSuggestions([]);
        setVoiceChoices({});
        setVoiceTranscription('');
    };

    const confirmCustomizedProduct = (result: DishCustomizationResult) => {
        const product = customizingProduct;
        setCustomizingProduct(null);
        if (!product) return;
        updateActiveSession(s => ({
            ...s,
            cart: [
                ...s.cart,
                {
                    cartKey: `draft_${product.product_id}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                    product: { ...product, selling_price: result.unitPrice },
                    quantity: 1,
                    item_notes: result.itemNotes,
                    selected_modifiers: result.selectedModifiers,
                    combo_choices: result.comboChoices,
                    persisted: false,
                },
            ],
        }));
        if (isMobile && !restaurantMode) setShowProductList(false);
        guideSignal('cart.added', { product_id: product.product_id });
    };

    // 86 depuis la caisse : marquer épuisé / remettre disponible sans quitter le service.
    const [toggling86Id, setToggling86Id] = useState<string | null>(null);
    const toggleDish86 = async (product: Product) => {
        if (toggling86Id) return;
        try {
            setToggling86Id(product.product_id);
            const res = await kitchen.toggle86(product.product_id, !product.is_sold_out);
            setProductList((prev) => prev.map((p) => (p.product_id === product.product_id ? { ...p, is_sold_out: res.is_sold_out } : p)));
            setRemoteSearchProducts((prev) => prev.map((p) => (p.product_id === product.product_id ? { ...p, is_sold_out: res.is_sold_out } : p)));
        } catch (error: any) {
            Alert.alert(t('common.error', 'Erreur'), error?.message || 'Impossible de modifier la disponibilité du plat.');
        } finally {
            setToggling86Id(null);
        }
    };
    const soldOutProducts = restaurantMode
        ? productList.filter((p) => p.is_menu_item !== false && p.is_sold_out)
        : [];

    const activeVariants = (product: Product) =>
        (product.variants || []).filter((variant) => variant.is_active !== false);
    const variantSellingPrice = (product: Product, variant: any) =>
        variant?.selling_price != null ? Number(variant.selling_price) : Number(product.selling_price || 0);

    const addToCart = (product: Product, variant?: any) => {
        if (stockoutWarnMode && (product.production_mode || 'prepped') !== 'on_demand' && Number(product.quantity || 0) <= 0) {
            Alert.alert('Rupture de stock', `« ${product.name} » est en rupture. Réglage « avertir sans bloquer » : l’ajout reste possible.`);
        }
        if (product?.is_sold_out) {
            Alert.alert('Plat épuisé', `« ${product.name} » a été marqué épuisé (86) par la cuisine.`);
            return;
        }
        if ((product.modifier_groups?.length || 0) > 0 || (product.combo_components?.length || 0) > 0) {
            setCustomizingProduct(product);
            return;
        }
        // Produit à variantes : le choix de la variante est obligatoire,
        // sinon le stock de la mauvaise taille serait décrémenté.
        if (!variant && activeVariants(product).length > 0) {
            setVariantPickerProduct(product);
            return;
        }
        if (isWeightedProduct(product)) {
            openWeightedModal(product);
            return;
        }

        // La ligne porte le prix et le stock de la variante choisie : les
        // contrôles de quantité existants deviennent ceux de la variante.
        const lineProduct = variant
            ? { ...product, selling_price: variantSellingPrice(product, variant), quantity: Number(variant.quantity || 0) }
            : product;
        updateActiveSession(s => {
            const existingInSession = s.cart.find(item =>
                item.product.product_id === product.product_id
                && (item.variant_id || null) === (variant?.variant_id || null)
                && !item.persisted);
            const currentQuantity = existingInSession?.quantity || 0;
            if (requiresFinishedStock(product) && currentQuantity + 1 > Number(lineProduct.quantity || 0)) {
                Alert.alert(t('pos.insufficient_stock'), t('pos.not_enough_stock_detail', {
                    qty: lineProduct.quantity,
                    unit: product.unit,
                    name: variant ? `${product.name} — ${variant.name}` : product.name,
                }));
                return s;
            }
            if (existingInSession) {
                return {
                    ...s,
                    cart: s.cart.map(item =>
                        item.cartKey === existingInSession.cartKey
                            ? { ...item, quantity: item.quantity + 1 }
                            : item
                    )
                };
            }
            return {
                ...s,
                cart: [...s.cart, {
                    cartKey: `draft_${product.product_id}_${Date.now()}`,
                    product: lineProduct,
                    variant_id: variant?.variant_id || undefined,
                    variant_name: variant?.name || undefined,
                    variant_sku: variant?.sku || undefined,
                    quantity: 1,
                    persisted: false,
                }]
            };
        });
        if (isMobile && !restaurantMode) setShowProductList(false);
        guideSignal('cart.added', { product_id: product.product_id });
    };

    const parseLocalizedFloat = (val: string) => {
        return parseFloat(val.replace(',', '.')) || 0;
    };

    const removeFromCart = (cartKey: string) => {
        const target = cart.find(item => item.cartKey === cartKey);
        if (target?.persisted) {
            Alert.alert(t('pos.open_order_locked_title', 'Commande ouverte'), t('pos.cart_locked_open_order', 'Cette ligne a déjà été envoyée. Ajoutez une nouvelle ligne pour compléter la commande.'));
            return;
        }
        updateActiveSession(s => ({
            ...s,
            cart: s.cart.filter(item => item.cartKey !== cartKey)
        }));
        setQuantityDrafts(prev => {
            const next = { ...prev };
            delete next[cartKey];
            return next;
        });
    };

    const updateQuantity = (cartKey: string, delta: number) => {
        const item = cart.find(i => i.cartKey === cartKey);
        if (!item) return;
        if (item.persisted) {
            Alert.alert(t('pos.open_order_locked_title', 'Commande ouverte'), t('pos.cart_locked_open_order', 'Cette ligne a déjà été envoyée. Ajoutez une nouvelle ligne pour compléter la commande.'));
            return;
        }
        if (isWeightedProduct(item.product) || item.sold_unit) {
            openWeightedModal(item.product, item);
            return;
        }

        const newQty = Math.max(1, item.quantity + delta);
        if (requiresFinishedStock(item.product) && newQty > item.product.quantity) {
            Alert.alert(t('pos.insufficient_stock'), t('pos.not_enough_stock_detail', { qty: item.product.quantity, unit: item.product.unit, name: item.product.name }));
            return;
        }

        updateActiveSession(s => ({
            ...s,
            cart: s.cart.map(i => i.cartKey === cartKey ? { ...i, quantity: newQty } : i)
        }));
    };

    const setQuantity = (cartKey: string, qty: number) => {
        const item = cart.find(i => i.cartKey === cartKey);
        if (!item) return;
        if (item.persisted) {
            Alert.alert(t('pos.open_order_locked_title', 'Commande ouverte'), t('pos.cart_locked_open_order', 'Cette ligne a déjà été envoyée. Ajoutez une nouvelle ligne pour compléter la commande.'));
            return;
        }
        if (isWeightedProduct(item.product) || item.sold_unit) {
            openWeightedModal(item.product, item);
            return;
        }
        const nextQuantity = Math.max(1, Math.floor(qty));
        if (requiresFinishedStock(item.product) && nextQuantity > item.product.quantity) {
            Alert.alert(t('pos.insufficient_stock'), t('pos.not_enough_stock_detail', { qty: item.product.quantity, unit: item.product.unit, name: item.product.name }));
            return;
        }
        updateActiveSession(s => ({
            ...s,
            cart: s.cart.map(i => i.cartKey === cartKey ? { ...i, quantity: nextQuantity } : i)
        }));
    };

    const commitQuantityDraft = (cartKey: string) => {
        const rawValue = quantityDrafts[cartKey];
        if (rawValue === undefined) return;
        const parsedValue = parseLocalizedFloat(rawValue);
        if (parsedValue > 0) {
            setQuantity(cartKey, parsedValue);
        }
        setQuantityDrafts(prev => {
            const next = { ...prev };
            delete next[cartKey];
            return next;
        });
    };

    const applyDiscount = (cartKey: string, type: 'percentage' | 'fixed', value: number) => {
        updateActiveSession(s => ({
            ...s,
            cart: s.cart.map(i => i.cartKey === cartKey ? { ...i, discountType: type, discountValue: value } : i)
        }));
    };

    const openLineDiscount = (item: CartItem) => {
        if (item.persisted) {
            Alert.alert(
                t('pos.open_order_locked_title', 'Commande ouverte'),
                t('pos.cart_locked_open_order', 'Cette ligne a déjà été envoyée. Ajoutez une nouvelle ligne pour compléter la commande.'),
            );
            return;
        }
        setSelectedCartItem(item);
        setShowDiscountModal(true);
    };

    // Restaurant : pas de sessions « Client n », la table/commande ouverte est
    // la session. On supprime réellement les sessions commerce (pas un masquage)
    // dès que le mode restaurant est connu, en gardant le panier actif.
    useEffect(() => {
        if (!restaurantMode) return;
        setSessions((prev) => {
            const active = prev.find((session) => session.id === activeSessionId) || prev[0];
            if (prev.length === 1 && active && active.name === '') return prev;
            return [{ id: active?.id || '1', cart: active?.cart || [], selectedCustomer: active?.selectedCustomer || null, name: '' }];
        });
        setActiveSessionId((prev) => prev);
    }, [restaurantMode]);

    const addSession = () => {
        if (restaurantMode) return;
        if (sessions.length >= 5) {
            Alert.alert(t('pos.max_sessions_reached'));
            return;
        }
        const newId = Date.now().toString();
        const newSession: POSSession = {
            id: newId,
            cart: [],
            selectedCustomer: null,
            name: `${t('pos.client')} ${sessions.length + 1}`
        };
        setSessions(prev => [...prev, newSession]);
        setActiveSessionId(newId);
    };

    const removeSession = (id: string) => {
        if (restaurantMode || sessions.length === 1) return;
        setSessions(prev => {
            const filtered = prev.filter(s => s.id !== id);
            if (id === activeSessionId) {
                setActiveSessionId(filtered[0].id);
            }
            return filtered;
        });
    };

    const total = useMemo(() => {
        return cart.reduce((acc, item) => {
            let itemPrice = item.product.selling_price;
            if (item.discountType === 'percentage' && item.discountValue) {
                itemPrice = itemPrice * (1 - item.discountValue / 100);
            } else if (item.discountType === 'fixed' && item.discountValue) {
                itemPrice = Math.max(0, itemPrice - item.discountValue);
            }
            return acc + (itemPrice * item.quantity);
        }, 0);
    }, [cart]);
    const hasLineLevelTax = cart.some(item => Math.max(0, Number(item.product.tax_rate ?? 0)) > 0);
    const effectiveTaxEnabled = taxEnabled || hasLineLevelTax;

    const taxSummary = useMemo(() => {
        const roundedTotal = Math.round(total * 100) / 100;
        const ratesUsed = new Set<number>();

        if (!effectiveTaxEnabled || cart.length === 0) {
            return {
                taxAmount: 0,
                htAmount: roundedTotal,
                taxableBase: roundedTotal,
                ratesUsed: [] as number[],
            };
        }

        let taxAmount = 0;
        for (const item of cart) {
            let unitPrice = item.product.selling_price;
            if (item.discountType === 'percentage' && item.discountValue) {
                unitPrice = unitPrice * (1 - item.discountValue / 100);
            } else if (item.discountType === 'fixed' && item.discountValue) {
                unitPrice = Math.max(0, unitPrice - item.discountValue);
            }
            const lineTotal = Math.round(unitPrice * item.quantity * 100) / 100;
            const lineTaxRate = Math.max(0, Number(item.product.tax_rate ?? taxRate ?? 0));
            if (lineTaxRate <= 0 || lineTotal <= 0) continue;
            ratesUsed.add(lineTaxRate);
            taxAmount += taxMode === 'ttc'
                ? lineTotal * lineTaxRate / (100 + lineTaxRate)
                : lineTotal * lineTaxRate / 100;
        }

        const roundedTaxAmount = Math.round(taxAmount * 100) / 100;
        return {
            taxAmount: roundedTaxAmount,
            htAmount: taxMode === 'ttc' ? Math.round((roundedTotal - roundedTaxAmount) * 100) / 100 : roundedTotal,
            taxableBase: taxMode === 'ht' ? Math.round((roundedTotal + roundedTaxAmount) * 100) / 100 : roundedTotal,
            ratesUsed: Array.from(ratesUsed).sort((a, b) => a - b),
        };
    }, [cart, effectiveTaxEnabled, taxMode, taxRate, total]);

    const calculateTaxAmount = () => taxSummary.taxAmount;
    const calculateHT = () => taxSummary.htAmount;
    const calculatePackagingFee = () => {
        const effectiveService = selectedTable ? 'dine_in' : serviceType;
        const fee = Number(restaurantSettings?.packaging_fee_amount || 0);
        if (!restaurantMode || effectiveService === 'dine_in' || fee <= 0) return 0;
        if (restaurantSettings?.packaging_fee_mode === 'per_item') {
            const qtyCount = cart.reduce((sum, it) => sum + Number(it.quantity || 1), 0);
            return Math.round(fee * qtyCount * 100) / 100;
        }
        return Math.round(fee * 100) / 100;
    };
    const calculateTipAmount = () => Math.round(taxSummary.taxableBase * tipPercent) / 100;
    const calculateServiceCharge = () => Math.round(taxSummary.taxableBase * serviceChargePercent) / 100;
    const calculateGrandTotal = () => {
        const base = taxSummary.taxableBase;
        return base + calculateTipAmount() + calculateServiceCharge() + calculatePackagingFee();
    };
    const taxLabel = taxSummary.ratesUsed.length === 1 ? `${t('pos.vat')} (${taxSummary.ratesUsed[0]}%)` : t('pos.vat');

    const hasLineDiscount = () => cart.some(item => (item.discountValue || 0) > 0);
    const isManagerActor = () => {
        const perms: any = (user as any)?.effective_permissions || (user as any)?.permissions || {};
        return (user as any)?.role !== 'staff' || perms.staff === 'write' || (user as any)?.staff_role_preset === 'manager';
    };
    const guardServiceRules = (action: 'checkout' | 'kitchen'): boolean => {
        if (!restaurantMode) return true;
        const effectiveOrderType = selectedTable ? 'dine_in' : serviceType;
        if (restaurantSettings?.require_covers && effectiveOrderType === 'dine_in' && !coversTouched && !openOrderId) {
            Alert.alert('Couverts obligatoires', 'Indiquez le nombre de couverts avant de continuer (réglage du service).');
            setShowRestaurantOptions(true);
            return false;
        }
        if (action === 'kitchen' && restaurantSettings?.payment_timing === 'before_prep') {
            Alert.alert('Encaissement à la commande', 'Votre réglage demande d’encaisser avant l’envoi en cuisine. Encaissez le client, la commande partira en cuisine.');
            return false;
        }
        if (action === 'checkout' && restaurantSettings?.payment_timing === 'after_meal' && selectedTable && !openOrderId) {
            Alert.alert('Encaissement en fin de repas', 'Envoyez d’abord la commande en cuisine : l’addition de la table s’encaisse en fin de repas.');
            return false;
        }
        if (restaurantSettings?.require_manager_pin_for_discount && hasLineDiscount() && !isManagerActor() && !/^\d{4,6}$/.test(discountManagerPin.trim())) {
            Alert.alert('PIN gérant requis', 'Saisissez le code PIN du gérant pour accorder cette remise (options de la commande).');
            setShowRestaurantOptions(true);
            return false;
        }
        return true;
    };

    const processCheckout = async (
        method: string,
        splitPayments?: SplitPaymentEntry[],
        opts?: { stripePaymentIntentId?: string },
    ) => {
        if (!guardServiceRules('checkout')) return;
        if (!checkoutConfigReady || checkoutLoading) return;
        const effectiveOrderType = selectedTable ? 'dine_in' : serviceType;
        if (
            restaurantMode
            && effectiveOrderType === 'delivery'
            && restaurantSettings?.require_delivery_customer
            && !selectedCustomer
        ) {
            const msg = 'Associez un client (nom / téléphone) avant d’encaisser une livraison.';
            if (Platform.OS === 'web') window.alert(msg);
            else Alert.alert('Client requis en livraison', msg);
            setShowCustomerModal(true);
            return;
        }
        if (openOrderId && cart.some(item => !item.persisted)) {
            const message = t('pos.send_pending_items_before_payment', 'Envoyez d\'abord les nouveaux articles en cuisine avant de clôturer cette commande.');
            if (Platform.OS === 'web') {
                window.alert(message);
            } else {
                Alert.alert(t('pos.open_order_locked_title', 'Commande ouverte'), message);
            }
            return;
        }

        try {
            setCheckoutLoading(true);
            const items = cart.map(item => {
                let unitPrice = item.product.selling_price;
                if (item.discountType === 'percentage' && item.discountValue) {
                    unitPrice = unitPrice * (1 - item.discountValue / 100);
                } else if (item.discountType === 'fixed' && item.discountValue) {
                    unitPrice = Math.max(0, unitPrice - item.discountValue);
                }
                const discount_amount = (item.product.selling_price - unitPrice) * item.quantity;

                return {
                    product_id: item.product.product_id,
                    variant_id: item.variant_id || undefined,
                    quantity: item.quantity,
                    price: Math.round(unitPrice * 100) / 100,
                    discount_amount: Math.round(discount_amount * 100) / 100,
                    station: item.product.kitchen_station || undefined,
                    item_notes: item.item_notes || undefined,
                    selected_modifiers: item.selected_modifiers || undefined,
                    combo_choices: item.combo_choices || undefined,
                    sold_quantity_input: item.sold_quantity_input,
                    sold_unit: item.sold_unit,
                };
            });

            const effectivePayments = splitPayments && splitPayments.length > 0 ? splitPayments : undefined;
            const effectiveMethod = effectivePayments?.[0]?.method || method;
            const sendDirectToKitchen = restaurantMode && !openOrderId && (restaurantServiceMode === 'counter' || !selectedTable);

            const result = openOrderId
                ? await restaurantOrders.finalize(openOrderId, {
                    payment_method: effectiveMethod,
                    payments: effectivePayments,
                    covers: restaurantMode && covers >= 1 ? covers : undefined,
                    tip_amount: calculateTipAmount(),
                    packaging_fee: calculatePackagingFee(),
                    service_charge_percent: serviceChargePercent,
                    manager_pin: discountManagerPin.trim() || undefined,
                    stripe_payment_intent_id: opts?.stripePaymentIntentId,
                })
                : await salesApi.create({
                    items,
                    payment_method: effectiveMethod,
                    payments: effectivePayments,
                    customer_id: selectedCustomer?.customer_id,
                    terminal_id: selectedTerminal || undefined,
                    table_id: selectedTable?.table_id,
                    covers: restaurantMode && covers >= 1 ? covers : undefined,
                    tip_amount: calculateTipAmount(),
                    packaging_fee: calculatePackagingFee(),
                    service_charge_percent: serviceChargePercent,
                    notes: orderNotes || undefined,
                    service_type: selectedTable ? 'dine_in' : serviceType,
                    kitchen_sent: sendDirectToKitchen || undefined,
                    manager_pin: discountManagerPin.trim() || undefined,
                    total_amount: calculateGrandTotal(),
                    is_training: Boolean(trainingMode || (guide?.running && guide?.step?.id === 'pos_pay')),
                    stripe_payment_intent_id: opts?.stripePaymentIntentId,
                });

            const nowIso = new Date().toISOString();
            const normalizedSale = {
                created_at: nowIso,
                sale_id: `offline-sale-${Date.now()}`,
                status: 'pending',
                item_count: items.length,
                ...(result as any),
                customer_name: selectedCustomer?.name || t('pos.anonymous_customer'),
                items: cart,
                is_offline: Boolean((result as any)?.offline_pending),
            } as Sale;

            if (method === 'credit') {
                if (Platform.OS === 'web') {
                    window.alert(t('pos.credit_success'));
                } else {
                    Alert.alert(t('common.success'), t('pos.credit_success'));
                }
            }

            setLastSale(normalizedSale);
            setShowReceiptModal(true);
            if (thermalPrinterConfig.enabled) {
                const openDrawer = thermalPrinterConfig.cash_drawer_enabled
                    && thermalPrinterConfig.cash_drawer_auto_open
                    && saleHasCashPayment(normalizedSale)
                    && isStockmanEscPosNativeAvailable();
                const autoPrint = thermalPrinterConfig.auto_print_receipt
                    && isStockmanEscPosNativeAvailable()
                    && (thermalPrinterConfig.connection_type === 'lan'
                        || thermalPrinterConfig.connection_type === 'bluetooth'
                        || thermalPrinterConfig.connection_type === 'ble');
                if (autoPrint) {
                    void printReceiptMobileThermal(normalizedSale, thermalPrinterConfig, {
                        businessName: currentStore?.receipt_business_name || currentStore?.name,
                        footer: currentStore?.receipt_footer,
                        currency: user?.currency || currentStore?.currency,
                        copyLabel: 'ORIGINAL',
                        fiscalSeq: (normalizedSale as any)?.fiscal_seq,
                        fiscalHashShort: (normalizedSale as any)?.fiscal_hash ? String((normalizedSale as any).fiscal_hash).slice(0, 12) : '',
                        isTraining: Boolean((normalizedSale as any)?.is_training),
                        openDrawer,
                    }).then(() => {
                        if (openDrawer) void fiscalApi.logCashDrawerOpen('sale', normalizedSale?.sale_id).catch(() => {});
                    }).catch(() => {});
                } else if (openDrawer) {
                    void openCashDrawerMobile(thermalPrinterConfig)
                        .then(() => fiscalApi.logCashDrawerOpen('sale', normalizedSale?.sale_id).catch(() => {}))
                        .catch(() => {});
                }
            }
            guideSignal('sale.completed', { sale_id: normalizedSale?.sale_id });

            updateActiveSession(s => ({
                ...s,
                cart: [],
                selectedCustomer: null
            }));
            setSelectedTable(null);
            handledTableParamRef.current = null;
            setOpenOrderId(null);
            setPaidAmount(0);
            setShowSplitBillModal(false);
            setCovers(1);
            setCoversTouched(false);
            setDiscountManagerPin('');
            setTipPercent(0);
            setServiceChargePercent(restaurantSettings?.default_service_charge_percent || 0);
            setOrderNotes('');
            if (restaurantSettings?.default_order_type) {
                setServiceType(restaurantSettings.default_order_type);
            } else if (restaurantServiceMode === 'counter') {
                setServiceType('takeaway');
            }
            void loadCustomers(true);
            void loadOpenOrders();
            await loadProducts({ replace: true });
        } catch (error: any) {
            if (Platform.OS === 'web') {
                window.alert(error.message || t('pos.error_save_sale'));
            } else {
                Alert.alert(t('common.error'), error.message || t('pos.error_save_sale'));
            }
        } finally {
            setCheckoutLoading(false);
        }
    };

    // Règlement partiel : encaisser une ou plusieurs parts, table ouverte,
    // reste dû renvoyé par le serveur. Soldé = clôture par le serveur.
    const handlePartialPayments = async (payments: SplitPaymentEntry[]) => {
        if (!checkoutConfigReady || checkoutLoading || payments.length === 0) return;
        if (payments.some((payment) => payment.method === 'credit') && !selectedCustomer) {
            const msg = "Ardoise : associez un client avant d'encaisser cette part.";
            if (Platform.OS === 'web') window.alert(msg);
            else Alert.alert('Ardoise', msg);
            setShowCustomerModal(true);
            return;
        }
        if (openOrderId && cart.some((item) => !item.persisted)) {
            const message = t('pos.send_pending_items_before_payment', "Envoyez d'abord les nouveaux articles en cuisine avant de clôturer cette commande.");
            if (Platform.OS === 'web') window.alert(message);
            else Alert.alert(t('pos.open_order_locked_title', 'Commande ouverte'), message);
            return;
        }
        try {
            setCheckoutLoading(true);
            let saleId = openOrderId;
            if (!saleId) {
                const items = cart.map((item) => {
                    let unitPrice = item.product.selling_price;
                    if (item.discountType === 'percentage' && item.discountValue) {
                        unitPrice = unitPrice * (1 - item.discountValue / 100);
                    } else if (item.discountType === 'fixed' && item.discountValue) {
                        unitPrice = Math.max(0, unitPrice - item.discountValue);
                    }
                    return {
                        product_id: item.product.product_id,
                        variant_id: item.variant_id || undefined,
                        quantity: item.quantity,
                        price: Math.round(unitPrice * 100) / 100,
                        discount_amount: Math.round((item.product.selling_price - unitPrice) * item.quantity * 100) / 100,
                        station: item.product.kitchen_station || undefined,
                        item_notes: item.item_notes || undefined,
                        selected_modifiers: item.selected_modifiers || undefined,
                        combo_choices: item.combo_choices || undefined,
                    };
                });
                const opened = await restaurantOrders.openOrder({
                    table_id: selectedTable?.table_id,
                    covers: restaurantMode && covers >= 1 ? covers : undefined,
                    items,
                    notes: orderNotes || undefined,
                    service_type: selectedTable ? 'dine_in' : serviceType,
                    total_amount: calculateGrandTotal(),
                });
                saleId = opened.sale_id;
                setOpenOrderId(saleId);
                hydrateCartFromOpenOrder(opened);
            }
            const result = await restaurantOrders.partialPayments(saleId as string, {
                payments,
                covers: restaurantMode && covers >= 1 ? covers : undefined,
                tip_amount: calculateTipAmount(),
                packaging_fee: calculatePackagingFee(),
                service_charge_percent: serviceChargePercent,
            });
            setShowSplitBillModal(false);
            if (result?.status === 'completed') {
                setPaidAmount(0);
                setOpenOrderId(null);
                setSelectedTable(null);
                handledTableParamRef.current = null;
                updateActiveSession((session) => ({ ...session, cart: [], selectedCustomer: null }));
                setLastSale({ ...(result as any), items: cart } as Sale);
                setShowReceiptModal(true);
            } else {
                const remaining = Number(result?.remaining_due ?? Math.max(0, calculateGrandTotal() - Number(result?.paid_amount || 0)));
                setPaidAmount(Number(result?.paid_amount || 0));
                hydrateCartFromOpenOrder(result);
                const msg = `Part encaissée. Reste dû : ${formatUserCurrency(remaining, user)}. La table reste ouverte.`;
                if (Platform.OS === 'web') window.alert(msg);
                else Alert.alert('Règlement partiel', msg);
            }
            void loadOpenOrders();
            if (selectedTable) void loadTables(true);
        } catch (error: any) {
            if (Platform.OS === 'web') window.alert(error.message || t('pos.error_save_sale'));
            else Alert.alert(t('common.error'), error.message || t('pos.error_save_sale'));
        } finally {
            setCheckoutLoading(false);
        }
    };

    const handleOpenOrangeMoneyQr = async (amountOverride?: number) => {
        if (!checkoutConfigReady || cart.length === 0 || omLoading || checkoutLoading) return;
        const amount = Math.round(
            amountOverride ??
            (restaurantMode
                ? Math.max(0, calculateGrandTotal() - paidAmount)
                : (taxMode === 'ht' && effectiveTaxEnabled ? total + calculateTaxAmount() : total))
        );
        if (amount <= 0) return;
        setOmLoading(true);
        omCompletedRef.current = null;
        try {
            const intent = await orangeMoneyApi.createPosQr({
                amount,
                store_name: currentStore?.name || 'Caisse Stockman',
            });
            setOmIntent(intent);
        } catch (err: any) {
            const msg = err?.message || 'Impossible de générer le QR code Orange Money.';
            if (Platform.OS === 'web') window.alert(msg);
            else Alert.alert('Orange Money', msg);
        } finally {
            setOmLoading(false);
        }
    };

    const handleSimulateOrangeMoneyQr = async () => {
        if (!omIntent || omIntent.environment !== 'sandbox' || omSimulating) return;
        setOmSimulating(true);
        try {
            const res = await orangeMoneyApi.simulateSandboxPayment(omIntent.payment_ref, 'SUCCESS');
            setOmIntent(res.payment);
            if (res.payment.status === 'paid' && omCompletedRef.current !== res.payment.payment_ref) {
                omCompletedRef.current = res.payment.payment_ref;
                setOmIntent(null);
                if (omPendingPartialRef.current) {
                    const pending = omPendingPartialRef.current;
                    omPendingPartialRef.current = null;
                    await handlePartialPayments(pending);
                } else {
                    await handleCheckout('orange_money');
                }
            }
        } catch (err: any) {
            const msg = err?.message || 'Échec de la simulation Orange Money.';
            if (Platform.OS === 'web') window.alert(msg);
            else Alert.alert('Orange Money', msg);
        } finally {
            setOmSimulating(false);
        }
    };

    useEffect(() => {
        if (!omIntent || omIntent.status !== 'pending') return undefined;
        let cancelled = false;
        const timer = setInterval(async () => {
            try {
                const updated = await orangeMoneyApi.getPaymentStatus(omIntent.payment_ref);
                if (cancelled) return;
                setOmIntent(updated);
                if (updated.status === 'paid' && omCompletedRef.current !== updated.payment_ref) {
                    omCompletedRef.current = updated.payment_ref;
                    setOmIntent(null);
                    if (omPendingPartialRef.current) {
                        const pending = omPendingPartialRef.current;
                        omPendingPartialRef.current = null;
                        await handlePartialPayments(pending);
                    } else {
                        await handleCheckout('orange_money');
                    }
                }
            } catch {
                // Retry next interval
            }
        }, 3000);
        return () => {
            cancelled = true;
            clearInterval(timer);
        };
    }, [omIntent?.payment_ref, omIntent?.status]);

    const handleOpenWaveQr = async (amountOverride?: number) => {
        if (!checkoutConfigReady || cart.length === 0 || waveLoading || checkoutLoading) return;
        const amount = Math.round(
            amountOverride ??
            (restaurantMode
                ? Math.max(0, calculateGrandTotal() - paidAmount)
                : (taxMode === 'ht' && effectiveTaxEnabled ? total + calculateTaxAmount() : total))
        );
        if (amount <= 0) return;
        setWaveLoading(true);
        waveCompletedRef.current = null;
        try {
            const intent = await waveApi.createPosQr({
                amount,
                store_name: currentStore?.name || 'Caisse Stockman',
            });
            setWaveIntent(intent);
        } catch (err: any) {
            wavePendingPartialRef.current = null;
            const msg = err?.message || 'Impossible de générer le QR code Wave.';
            if (Platform.OS === 'web') window.alert(msg);
            else Alert.alert('Wave', msg);
        } finally {
            setWaveLoading(false);
        }
    };

    useEffect(() => {
        if (!waveIntent || waveIntent.status !== 'pending') return undefined;
        let cancelled = false;
        const timer = setInterval(async () => {
            try {
                const updated = await waveApi.getPaymentStatus(waveIntent.payment_ref);
                if (cancelled) return;
                setWaveIntent(updated);
                if (updated.status === 'paid' && waveCompletedRef.current !== updated.payment_ref) {
                    waveCompletedRef.current = updated.payment_ref;
                    setWaveIntent(null);
                    if (wavePendingPartialRef.current) {
                        const pending = wavePendingPartialRef.current;
                        wavePendingPartialRef.current = null;
                        await handlePartialPayments(pending);
                    } else {
                        await handleCheckout('wave');
                    }
                }
            } catch {
                // Retry next interval
            }
        }, 3000);
        return () => {
            cancelled = true;
            clearInterval(timer);
        };
    }, [waveIntent?.payment_ref, waveIntent?.status]);

    const handleCheckout = async (method: string) => {
        if (!checkoutConfigReady || cart.length === 0) return;

        if (method === 'credit' && !selectedCustomer) {
            if (Platform.OS === 'web') {
                window.alert(t('pos.select_customer_credit'));
            } else {
                Alert.alert(t('common.error'), t('pos.select_customer_credit'));
            }
            return;
        }

        if (method === 'credit' && selectedCustomer) {
            const newDebt = selectedCustomer.current_debt + total;
            if (Platform.OS === 'web') {
                if (window.confirm(
                    `${t('pos.credit_confirmation_title')}\n\n` +
                    `${t('pos.old_debt')} : ${formatNumber(selectedCustomer.current_debt)} ${getCurrencySymbol(user?.currency)}\n` +
                    `${t('pos.new_amount')} : ${formatNumber(total)} ${getCurrencySymbol(user?.currency)}\n` +
                    `----------------\n` +
                    `${t('pos.new_debt')} : ${formatNumber(newDebt)} ${getCurrencySymbol(user?.currency)}\n\n` +
                    `${t('pos.confirm_credit_sale')}`
                )) {
                    processCheckout(method);
                }
            } else {
                Alert.alert(
                    t('pos.credit_confirmation_title'),
                    `${t('pos.old_debt')} : ${formatNumber(selectedCustomer.current_debt)} ${getCurrencySymbol(user?.currency)}\n` +
                    `${t('pos.new_amount')} : ${formatNumber(total)} ${getCurrencySymbol(user?.currency)}\n` +
                    `----------------\n` +
                    `${t('pos.new_debt')} : ${formatNumber(newDebt)} ${getCurrencySymbol(user?.currency)}\n\n` +
                    `${t('pos.confirm_credit_sale')}`,
                    [
                        { text: t('common.cancel'), style: 'cancel' },
                        { text: t('common.confirm'), onPress: () => processCheckout(method) }
                    ]
                );
            }
            return;
        }

        processCheckout(method);
    };

    const handleTableSelect = async (table: any | null) => {
        setSelectedTable(table);
        setShowTableModal(false);
        if (!table?.table_id) {
            setOpenOrderId(null);
            setCartItems([]);
            setCovers(1);
            return;
        }
        await loadOpenTableOrder(table);
    };

    const handleSendRestaurantOrder = async () => {
        if (!guardServiceRules('kitchen')) return;
        const draftItems = cart.filter(item => !item.persisted);
        if (draftItems.length === 0) {
            Alert.alert(
                t('pos.open_order_locked_title'),
                openOrderId ? t('pos.no_new_items_to_send') : t('pos.add_item_before_kitchen')
            );
            return;
        }

        try {
            setCheckoutLoading(true);
            const payloadItems = draftItems.map(item => {
                let unitPrice = item.product.selling_price;
                if (item.discountType === 'percentage' && item.discountValue) {
                    unitPrice = unitPrice * (1 - item.discountValue / 100);
                } else if (item.discountType === 'fixed' && item.discountValue) {
                    unitPrice = Math.max(0, unitPrice - item.discountValue);
                }
                const discountAmount = (item.product.selling_price - unitPrice) * item.quantity;
                return {
                    product_id: item.product.product_id,
                    variant_id: item.variant_id || undefined,
                    quantity: item.quantity,
                    price: Math.round(unitPrice * 100) / 100,
                    discount_amount: Math.round(discountAmount * 100) / 100,
                    station: item.product.kitchen_station || undefined,
                    item_notes: item.item_notes || undefined,
                    selected_modifiers: item.selected_modifiers || undefined,
                    combo_choices: item.combo_choices || undefined,
                    sold_quantity_input: item.sold_quantity_input,
                    sold_unit: item.sold_unit,
                };
            });

            let targetSaleId = openOrderId;
            let queuedOffline = false;
            if (openOrderId) {
                const addRes = await restaurantOrders.addItems(openOrderId, payloadItems, discountManagerPin.trim() || undefined);
                if (addRes?.offline_pending) queuedOffline = true;
            } else {
                const order = await restaurantOrders.openOrder({
                    table_id: selectedTable?.table_id,
                    table_name: selectedTable?.name,
                    covers,
                    items: payloadItems,
                    notes: orderNotes || undefined,
                    service_type: selectedTable ? 'dine_in' : serviceType,
                    kitchen_sent: true,
                    manager_pin: discountManagerPin.trim() || undefined,
                    total_amount: payloadItems.reduce((sum, it) => sum + Number(it.price || 0) * Number(it.quantity || 1), 0),
                });
                targetSaleId = order.sale_id;
                if (order?.offline_pending) {
                    queuedOffline = true;
                } else {
                    setOpenOrderId(order.sale_id);
                }
            }

            let kitchenFailed = false;
            if (targetSaleId && !queuedOffline) {
                try {
                    await kitchen.sendToKitchen(targetSaleId);
                } catch {
                    kitchenFailed = true;
                }
            }

            void loadOpenOrders();
            if (selectedTable?.table_id) {
                const refreshedTables = await tables.list().catch(() => tableList);
                setTableList(refreshedTables);
                if (!queuedOffline) {
                    await loadOpenTableOrder(selectedTable);
                } else {
                    setCartItems([]);
                }
            } else {
                setCartItems([]);
                setOpenOrderId(null);
            }

            if (queuedOffline) {
                Alert.alert(
                    'Commande enregistrée hors-ligne',
                    'Elle sera transmise automatiquement en cuisine dès le retour du réseau.'
                );
            } else if (kitchenFailed && targetSaleId) {
                Alert.alert(
                    'Envoi cuisine interrompu',
                    'La commande est enregistrée mais n’a pas encore été reçue par la cuisine. Vérifiez le réseau et réessayez.',
                    [
                        { text: 'Plus tard', style: 'cancel' },
                        {
                            text: 'Réessayer l’envoi cuisine',
                            onPress: () => {
                                void kitchen.sendToKitchen(targetSaleId!).catch((retryErr: any) => {
                                    Alert.alert(t('common.error'), retryErr?.message || 'Nouvel échec de l’envoi cuisine.');
                                });
                            },
                        },
                    ]
                );
            }
        } catch (error: any) {
            Alert.alert(t('common.error'), error.message || t('pos.kitchen_send_error', 'Erreur lors de l\'envoi en cuisine'));
        } finally {
            setCheckoutLoading(false);
        }
    };

    const openPosScanner = () => {
        lastPosScanRef.current = null;
        setContinuousScan(false);
        setIsScannerVisible(true);
    };

    const openReaderSetupModal = () => {
        setReaderTestInput('');
        setReaderTestLastCode(null);
        setShowReaderSetupModal(true);
    };

    const openBluetoothSettings = () => {
        if (Platform.OS === 'android') {
            Linking.sendIntent('android.settings.BLUETOOTH_SETTINGS').catch(() => {
                Linking.openSettings().catch(() => {
                    Alert.alert('Paramètres', 'Ouvrez les réglages Bluetooth de votre téléphone pour appairer votre lecteur.');
                });
            });
            return;
        }
        Linking.openSettings().catch(() => {
            Alert.alert('Paramètres', 'Ouvrez les réglages Bluetooth de votre téléphone pour appairer votre lecteur.');
        });
    };

    const showScanBanner = (tone: 'ok' | 'scale' | 'error', title: string, detail: string) => {
        setLastScanBanner({ tone, title, detail });
        if (scanBannerTimerRef.current) clearTimeout(scanBannerTimerRef.current);
        scanBannerTimerRef.current = setTimeout(() => setLastScanBanner(null), 4000);
    };

    const addScaleProductToCart = (product: Product, parsed: ReturnType<typeof parseScaleBarcode>, variant?: any) => {
        if (!parsed) return;
        const normalizedProduct = normalizeProductMeasurement(product);
        const basePrice = variant ? variantSellingPrice(product, variant) : Number(product.selling_price || 0);
        const availableStock = variant ? Number(variant.quantity || 0) : Number(product.quantity || 0);

        if (parsed.mode === 'weight') {
            try {
                const targetUnit = parsed.unit === 'g' ? 'g' : 'kg';
                const payload = buildSaleMeasurementPayload(normalizedProduct, parsed.value, targetUnit);
                if (requiresFinishedStock(product) && payload.quantity > availableStock) {
                    showScanBanner('error', product.name, `Stock insuffisant (${formatMeasurementQuantity(availableStock, normalizedProduct.pricing_unit)}).`);
                    return;
                }
                const lineProduct: Product = { ...product, ...normalizedProduct, selling_price: basePrice, quantity: availableStock };
                const labelPrice = Math.round(basePrice * payload.quantity * 100) / 100;
                updateActiveSession((s) => ({
                    ...s,
                    cart: [...s.cart, {
                        cartKey: `scale_${product.product_id}_${Date.now()}`,
                        product: lineProduct,
                        variant_id: variant?.variant_id || undefined,
                        variant_name: variant?.name || undefined,
                        variant_sku: variant?.sku || undefined,
                        quantity: payload.quantity,
                        sold_quantity_input: payload.sold_quantity_input,
                        sold_unit: payload.sold_unit,
                        measurement_type: payload.measurement_type,
                        pricing_unit: payload.pricing_unit,
                        item_notes: `Balance PLU ${parsed.plu}`,
                        persisted: false,
                    }],
                }));
                showScanBanner('scale', variant ? `${product.name} — ${variant.name}` : product.name, `${formatMeasurementQuantity(parsed.value, targetUnit)} · ${formatUserCurrency(labelPrice, user)}`);
                if (isMobile && !restaurantMode && !gunMode) setShowProductList(false);
            } catch {
                showScanBanner('error', product.name, 'Unité incompatible avec cette fiche produit.');
            }
            return;
        }

        const decodedPrice = parsed.value;
        if (isWeightedProduct(normalizedProduct) && basePrice > 0) {
            const estQty = Math.max(0.001, Math.round((decodedPrice / basePrice) * 1000) / 1000);
            const exactUnitPrice = Math.round((decodedPrice / estQty) * 100) / 100;
            const lineProduct: Product = { ...product, ...normalizedProduct, selling_price: exactUnitPrice, quantity: availableStock };
            updateActiveSession((s) => ({
                ...s,
                cart: [...s.cart, {
                    cartKey: `scale_${product.product_id}_${Date.now()}`,
                    product: lineProduct,
                    variant_id: variant?.variant_id || undefined,
                    variant_name: variant?.name || undefined,
                    variant_sku: variant?.sku || undefined,
                    quantity: estQty,
                    sold_quantity_input: estQty,
                    sold_unit: normalizedProduct.pricing_unit || normalizedProduct.unit || 'kg',
                    measurement_type: normalizedProduct.measurement_type,
                    pricing_unit: normalizedProduct.pricing_unit,
                    item_notes: `Étiquette balance (PLU ${parsed.plu})`,
                    persisted: false,
                }],
            }));
            showScanBanner('scale', variant ? `${product.name} — ${variant.name}` : product.name, `Prix ${formatUserCurrency(decodedPrice, user)} (~${formatMeasurementQuantity(estQty, normalizedProduct.pricing_unit)})`);
            return;
        }

        const lineProduct: Product = { ...product, ...normalizedProduct, selling_price: decodedPrice, quantity: availableStock };
        updateActiveSession((s) => ({
            ...s,
            cart: [...s.cart, {
                cartKey: `scale_${product.product_id}_${Date.now()}`,
                product: lineProduct,
                variant_id: variant?.variant_id || undefined,
                variant_name: variant?.name || undefined,
                variant_sku: variant?.sku || undefined,
                quantity: 1,
                item_notes: `Étiquette balance (PLU ${parsed.plu})`,
                persisted: false,
            }],
        }));
        showScanBanner('scale', variant ? `${product.name} — ${variant.name}` : product.name, `Prix ${formatUserCurrency(decodedPrice, user)}`);
    };

    const handleBarcodeScanned = (sku: string) => {
        const now = Date.now();
        const code = String(sku || '').trim();
        if (!code) return;
        const lastScan = lastPosScanRef.current;
        if (lastScan?.sku === code && now - lastScan.time < 1200) return;
        lastPosScanRef.current = { sku: code, time: now };
        if (!continuousScan) setIsScannerVisible(false);

        const matches = productList.filter(product => getProductScanCodes(product).includes(code));
        if (matches.length > 0) {
            resolveScannedProducts(code, matches);
            return;
        }

        const parsedScale = parseScaleBarcode(code, scaleBarcodeConfig, user?.currency);
        if (parsedScale) {
            const hit = findProductForScalePlu(productList, parsedScale);
            if (hit?.ambiguous) {
                showScanBanner('error', `PLU ${parsedScale.plu} ambigu`, 'Plusieurs produits partagent ce code PLU.');
                return;
            }
            if (hit?.product) {
                addScaleProductToCart(hit.product, parsedScale, hit.variant);
                return;
            }
        }

        if (catalogTruncated) {
            const query = parsedScale ? parsedScale.plu_normalized : code;
            productsApi.list(undefined, 0, 20, restaurantMode ? true : undefined, query)
                .then((response) => mergePosProductsOfflineState(response.items ?? (response as any)))
                .then((items) => {
                    const active = items.filter((product) => product?.is_active !== false);
                    const exact = active.filter((product) => getProductScanCodes(product).includes(code));
                    if (exact.length > 0) {
                        resolveScannedProducts(code, exact);
                        return;
                    }
                    if (parsedScale) {
                        const hit = findProductForScalePlu(active, parsedScale);
                        if (hit?.product && !hit.ambiguous) {
                            addScaleProductToCart(hit.product, parsedScale, hit.variant);
                            return;
                        }
                    }
                    resolveScannedProducts(code, []);
                })
                .catch(() => resolveScannedProducts(code, []));
            return;
        }
        resolveScannedProducts(code, []);
    };

    const resolveScannedProducts = (sku: string, matches: Product[]) => {
        if (matches.length === 1) {
            const product = matches[0];
            const variant = activeVariants(product).find(
                (entry) => entry.sku === sku || entry.barcode === sku,
            );
            const availableStock = variant ? Number(variant.quantity || 0) : Number(product.quantity || 0);
            if (!requiresFinishedStock(product) || availableStock > 0) {
                addToCart(product, variant);
                const price = variant ? variantSellingPrice(product, variant) : Number(product.selling_price || 0);
                showScanBanner('ok', variant ? `${product.name} — ${variant.name}` : product.name, `+1 · ${formatUserCurrency(price, user)}`);
            } else {
                showScanBanner('error', product.name, t('pos.out_of_stock_title'));
            }
        } else if (matches.length > 1) {
            showScanBanner('error', 'Code dupliqué', t('pos.duplicate_barcode_msg', 'Plusieurs produits utilisent ce code-barres.'));
        } else {
            showScanBanner('error', 'Produit introuvable', `Code ${sku} non reconnu.`);
        }
    };

    const handleCreateCustomer = async () => {
        if (!newCustomerName.trim()) {
            Alert.alert(t('common.error'), t('pos.customer_name_required'));
            return;
        }

        try {
            setCreateCustomerLoading(true);
            const newCustomer = await customersApi.create({
                name: newCustomerName,
                phone: newCustomerPhone,
            });
            createdCustomers.current.push(newCustomer);
            setCustomerList(prev => prev.some((customer) => customer.customer_id === newCustomer.customer_id) ? prev : [...prev, newCustomer]);
            updateActiveSession(s => ({ ...s, selectedCustomer: newCustomer }));
            setShowCustomerModal(false);
            setNewCustomerName('');
            setNewCustomerPhone('');
            if (getGuideRunState() === 'running') {
                guideSignal('customer.created', { customer_id: newCustomer.customer_id });
            } else if (Platform.OS === 'web') {
                window.alert(t('pos.customer_created'));
            } else {
                Alert.alert(t('common.success'), t('pos.customer_created'));
            }
        } catch (error) {
            if (Platform.OS === 'web') {
                window.alert(t('pos.customer_create_error'));
            } else {
                Alert.alert(t('common.error'), t('pos.customer_create_error'));
            }
        } finally {
            setCreateCustomerLoading(false);
        }
    };

    const guidingProduct = guideStepId === 'pos_products' || guideStepId === 'pos_pick';
    const guideProductIndex = guidingProduct
        ? filteredProducts.findIndex((product) =>
            product.product_id === guideProductId && (!requiresFinishedStock(product) || product.quantity > 0))
        : -1;
    const visibleProducts = guideProductIndex > 0
        ? [filteredProducts[guideProductIndex], ...filteredProducts.slice(0, guideProductIndex), ...filteredProducts.slice(guideProductIndex + 1)]
        : filteredProducts;
    const renderProduct = ({ item: product, index }: { item: Product; index: number }) => {
        const isSoldOut = Boolean(product.is_sold_out);
        const unavailable = isSoldOut || (requiresFinishedStock(product) && product.quantity <= 0);
        const rawImage = product.image || (Array.isArray((product as any).images) ? (product as any).images[0] : null);
        const imageUri = rawImage ? (uploads.getFullUrl(rawImage) || rawImage) : null;
        const inCartQty = getProductQuantityInCart(product.product_id);
        const isGrid = catalogViewMode === 'grid';
        const stockLabel = isSoldOut
            ? 'Épuisé (86)'
            : requiresFinishedStock(product)
                ? formatMeasurementQuantity(product.quantity, product.display_unit || product.unit)
                : t('pos.cmd_prefix');
        const stockBg = isSoldOut ? colors.danger : requiresFinishedStock(product) ? (product.quantity === 0 ? colors.danger : colors.success) : colors.info;

        const card = (
            <TouchableOpacity
                style={[
                    isGrid ? styles.productCardGrid : styles.productCardList,
                    unavailable && { opacity: 0.45 },
                ]}
                onPress={() => addToCart(product)}
                onLongPress={() => { if (restaurantMode) void toggleDish86(product); }}
                disabled={unavailable && !isSoldOut}
            >
                {isGrid ? (
                    <>
                        <View style={styles.productImageBoxGrid}>
                            {imageUri ? (
                                <Image source={{ uri: imageUri }} style={styles.productImageGrid} resizeMode="cover" />
                            ) : (
                                <Ionicons name={restaurantMode ? 'restaurant-outline' : 'cube-outline'} size={30} color={colors.textMuted} />
                            )}
                            <View style={[styles.stockBadge, { backgroundColor: stockBg }]}>
                                <Text style={styles.stockText} numberOfLines={1} ellipsizeMode="tail">{stockLabel}</Text>
                            </View>
                            {inCartQty > 0 && (
                                <View style={styles.productInCartOverlayBadge}>
                                    <Text style={styles.productInCartOverlayText} numberOfLines={1}>×{formatNumber(inCartQty)}</Text>
                                </View>
                            )}
                        </View>
                        <View style={styles.productCardBodyGrid}>
                            <Text style={styles.productNameGrid} numberOfLines={2} ellipsizeMode="tail">{product.name}</Text>
                            {activeVariants(product).length > 0 && (
                                <Text style={{ fontSize: 10, fontWeight: '700', color: colors.textMuted, textTransform: 'uppercase' }} numberOfLines={1}>
                                    {t('pos.variants_count', '{{count}} variantes', { count: activeVariants(product).length })}
                                </Text>
                            )}
                            {restaurantMode && (
                                <>
                                    <View style={[styles.modeBadge, { backgroundColor: getProductionModeColor(product) + '20' }]}>
                                        <Text style={[styles.modeBadgeText, { color: getProductionModeColor(product) }]} numberOfLines={1} ellipsizeMode="tail">
                                            {getProductionModeLabel(product)}
                                        </Text>
                                    </View>
                                    <TouchableOpacity
                                        onPress={() => void toggleDish86(product)}
                                        disabled={toggling86Id === product.product_id}
                                        style={{
                                            marginTop: 4, alignSelf: 'flex-start', paddingHorizontal: 8, paddingVertical: 3,
                                            borderRadius: 999, borderWidth: 1,
                                            borderColor: isSoldOut ? colors.success + '70' : colors.danger + '55',
                                            backgroundColor: isSoldOut ? colors.success + '18' : colors.danger + '12',
                                        }}
                                    >
                                        <Text style={{ fontSize: 10, fontWeight: '800', color: isSoldOut ? colors.success : colors.danger }}>
                                            {isSoldOut ? 'Épuisé · Remettre' : 'Épuisé (86)'}
                                        </Text>
                                    </TouchableOpacity>
                                </>
                            )}
                            <Text style={styles.productPrice} numberOfLines={1} ellipsizeMode="tail">
                                {formatUserCurrency(product.selling_price, user)}
                                {isWeightedProduct(product) ? ` / ${formatMeasurementQuantity(1, product.pricing_unit || product.unit).split(' ')[1]}` : ''}
                            </Text>
                        </View>
                    </>
                ) : (
                    <>
                        <View style={styles.productThumbBoxList}>
                            {imageUri ? (
                                <Image source={{ uri: imageUri }} style={styles.productThumbList} resizeMode="cover" />
                            ) : (
                                <Ionicons name={restaurantMode ? 'restaurant-outline' : 'cube-outline'} size={24} color={colors.textMuted} />
                            )}
                        </View>
                        <View style={{ flex: 1, minWidth: 0 }}>
                            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                                <Text style={[styles.productNameGrid, { flex: 1 }]} numberOfLines={2} ellipsizeMode="tail">{product.name}</Text>
                                <View style={[styles.stockBadgeInline, { backgroundColor: stockBg }]}>
                                    <Text style={styles.stockText} numberOfLines={1} ellipsizeMode="tail">{stockLabel}</Text>
                                </View>
                            </View>
                            {activeVariants(product).length > 0 && (
                                <Text style={{ fontSize: 10, fontWeight: '700', color: colors.textMuted, textTransform: 'uppercase' }}>
                                    {t('pos.variants_count', '{{count}} variantes', { count: activeVariants(product).length })}
                                </Text>
                            )}
                            {inCartQty > 0 && (
                                <View style={styles.productInCartBadge}>
                                    <Text style={styles.productInCartBadgeText} numberOfLines={1} ellipsizeMode="tail">{t('pos_screen.in_cart', { qty: formatNumber(inCartQty) })}</Text>
                                </View>
                            )}
                            {restaurantMode && (
                                <>
                                    <View style={[styles.modeBadge, { backgroundColor: getProductionModeColor(product) + '20' }]}>
                                        <Text style={[styles.modeBadgeText, { color: getProductionModeColor(product) }]} numberOfLines={1} ellipsizeMode="tail">
                                            {getProductionModeLabel(product)}
                                        </Text>
                                    </View>
                                    <Text style={styles.productMetaText} numberOfLines={1}>
                                        {product.kitchen_station || t('pos.station_default')}{product.linked_recipe_id ? ` · ${t('pos.recipe_linked')}` : ''}
                                    </Text>
                                    <TouchableOpacity
                                        onPress={() => void toggleDish86(product)}
                                        disabled={toggling86Id === product.product_id}
                                        style={{
                                            marginTop: 4, alignSelf: 'flex-start', paddingHorizontal: 8, paddingVertical: 4,
                                            borderRadius: 999, borderWidth: 1,
                                            borderColor: isSoldOut ? colors.success + '70' : colors.danger + '55',
                                            backgroundColor: isSoldOut ? colors.success + '18' : colors.danger + '12',
                                        }}
                                    >
                                        <Text style={{ fontSize: 10, fontWeight: '800', color: isSoldOut ? colors.success : colors.danger }}>
                                            {isSoldOut ? 'Épuisé · Remettre' : 'Marquer épuisé (86)'}
                                        </Text>
                                    </TouchableOpacity>
                                </>
                            )}
                            <Text style={[styles.productPrice, { marginTop: 2 }]} numberOfLines={1} ellipsizeMode="tail">
                                {formatUserCurrency(product.selling_price, user)}
                                {isWeightedProduct(product) ? ` / ${formatMeasurementQuantity(1, product.pricing_unit || product.unit).split(' ')[1]}` : ''}
                            </Text>
                        </View>
                    </>
                )}
            </TouchableOpacity>
        );
        return guidingProduct && !unavailable ? (
            <GuideTarget
                id={`pos.product.${product.product_id}`}
                alias={index === 0 ? 'pos.firstProduct' : undefined}
                style={{ flex: 1 }}
            >
                {card}
            </GuideTarget>
        ) : card;
    };
    const productListEmpty = (
        <View style={styles.posProductEmptyState}>
            {productsLoading && productList.length === 0 ? (
                <>
                    <ActivityIndicator color={colors.primary} />
                    <Text style={styles.posProductEmptyText}>{t('pos.products_loading')}</Text>
                </>
            ) : productLoadError && productList.length === 0 ? (
                <>
                    <Ionicons name="warning-outline" size={28} color={colors.warning || colors.danger} />
                    <Text style={styles.posProductEmptyTitle}>{t('common.error')}</Text>
                    <Text style={styles.posProductEmptyText}>{productLoadError}</Text>
                    {!guidingProduct && (
                        <TouchableOpacity style={styles.posProductRetryButton} onPress={() => void loadProducts({ force: true })}>
                            <Text style={styles.posProductRetryText}>{t('common.retry')}</Text>
                        </TouchableOpacity>
                    )}
                </>
            ) : (
                <>
                    <Ionicons name="cube-outline" size={28} color={colors.textMuted} />
                    <Text style={styles.posProductEmptyTitle}>{t('pos.no_products_title', 'Aucun produit')}</Text>
                    {!search.trim() && <Text style={styles.posProductEmptyText}>{t('pos.no_products_for_store', 'Aucun produit actif n’est disponible dans cette boutique.')}</Text>}
                </>
            )}
        </View>
    );
    const paymentDisabled = !canWrite || !checkoutConfigReady || checkoutLoading || cart.length === 0;
    // Checkout bar — rendered inside rightPanel on tablet, pinned below on mobile
    const checkoutBar = (
        <View style={isMobile ? styles.checkoutBar : styles.checkoutSection}>
            {/* Basket Suggestions */}
            {basketSuggestions.length > 0 && (
                <View style={[styles.suggestionsRow, { borderTopColor: colors.divider }]}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginBottom: 6 }}>
                        <Ionicons name="sparkles" size={13} color={colors.primary} />
                        <Text style={{ fontSize: 11, color: colors.primary, fontWeight: '700' }}>{t('pos.suggestions_title')}</Text>
                    </View>
                    <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                        {basketSuggestions.map(s => {
                            const prod = productList.find(p => p.product_id === s.product_id);
                            return (
                                <TouchableOpacity
                                    key={s.product_id}
                                    style={[styles.suggestionChip, { backgroundColor: colors.primary + '10', borderColor: colors.primary + '30' }]}
                                    onPress={() => prod && addToCart(prod)}
                                >
                                    <Text style={{ fontSize: 11, color: colors.text, fontWeight: '600' }} numberOfLines={1}>{s.name}</Text>
                                    <Text style={{ fontSize: 10, color: colors.textMuted }}>{formatUserCurrency(s.selling_price, user)}</Text>
                                    <Ionicons name="add-circle" size={16} color={colors.primary} />
                                </TouchableOpacity>
                            );
                        })}
                    </ScrollView>
                </View>
            )}

            {restaurantMode && (
                <View style={{ marginBottom: 8, gap: 6 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                        {[
                            { key: 'dine_in' as const, label: 'Sur place' },
                            { key: 'takeaway' as const, label: 'À emporter' },
                            { key: 'delivery' as const, label: 'Livraison' },
                        ].map((mode) => {
                            const active = serviceType === mode.key;
                            return (
                                <TouchableOpacity
                                    key={mode.key}
                                    onPress={() => {
                                        setServiceType(mode.key);
                                        if (mode.key !== 'dine_in' && selectedTable && !openOrderId) setSelectedTable(null);
                                    }}
                                    style={{
                                        flex: 1,
                                        paddingVertical: 7,
                                        borderRadius: 10,
                                        borderWidth: 1,
                                        alignItems: 'center',
                                        borderColor: active ? colors.primary : colors.divider,
                                        backgroundColor: active ? colors.primary + '20' : colors.card,
                                    }}
                                >
                                    <Text style={{ color: active ? colors.primary : colors.textSecondary, fontSize: 11, fontWeight: '700' }}>
                                        {mode.label}
                                    </Text>
                                </TouchableOpacity>
                            );
                        })}
                        {openOrdersList.length > 0 && (
                            <TouchableOpacity
                                onPress={() => { void loadOpenOrders(); setShowOpenOrdersModal(true); }}
                                style={{ paddingHorizontal: 10, paddingVertical: 7, borderRadius: 10, backgroundColor: colors.warning + '22', borderWidth: 1, borderColor: colors.warning + '50' }}
                            >
                                <Text style={{ color: colors.warning, fontSize: 11, fontWeight: '800' }}>
                                    En cours ({openOrdersList.length})
                                </Text>
                            </TouchableOpacity>
                        )}
                        {(user?.role === 'staff' || hasStaffOperators) && (
                            <TouchableOpacity
                                onPress={() => setShowPinSwitchModal(true)}
                                style={{ paddingHorizontal: 9, paddingVertical: 7, borderRadius: 10, backgroundColor: colors.primary + '18', borderWidth: 1, borderColor: colors.primary + '45', flexDirection: 'row', alignItems: 'center', gap: 4 }}
                            >
                                <Ionicons name="keypad-outline" size={13} color={colors.primary} />
                                <Text style={{ color: colors.primary, fontSize: 11, fontWeight: '800' }} numberOfLines={1}>
                                    {user?.name?.split(' ')[0] || 'PIN'}
                                </Text>
                            </TouchableOpacity>
                        )}
                    </View>
                    <TouchableOpacity
                        style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 12, backgroundColor: colors.card, borderRadius: 12 }}
                        onPress={() => setShowRestaurantOptions(!showRestaurantOptions)}
                    >
                        <Text style={{ color: colors.text, fontWeight: '600', fontSize: 14 }}>
                            {selectedTable
                                ? `${selectedTable.name} · ${covers} couv.`
                                : restaurantServiceMode === 'counter'
                                    ? 'Options commande (notes, emballage, frais)'
                                    : t('pos.restaurant_options')}
                        </Text>
                        <Ionicons name={showRestaurantOptions ? 'chevron-up' : 'chevron-down'} size={16} color={colors.textMuted} />
                    </TouchableOpacity>

                    {showRestaurantOptions && (
                        <View style={{ backgroundColor: colors.card, borderRadius: 12, padding: 12, gap: 10 }}>
                            {/* Table */}
                            {restaurantServiceMode !== 'counter' && (
                            <TouchableOpacity
                                style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}
                                onPress={() => setShowTableModal(true)}
                            >
                                <Text style={{ color: colors.textMuted, fontSize: 13 }}>{t('pos.table_label', 'Table')}</Text>
                                <Text style={{ color: selectedTable ? colors.primary : colors.textMuted, fontSize: 13, fontWeight: '600' }}>
                                    {selectedTable ? selectedTable.name : t('pos.select_table')}
                                </Text>
                            </TouchableOpacity>
                            )}

                            {loadingTableOrder && (
                                <Text style={{ color: colors.primary, fontSize: 11 }}>{t('pos.loading_open_order', 'Chargement de la commande ouverte...')}</Text>
                            )}
                            {openOrderId && (
                                <Text style={{ color: colors.warning, fontSize: 11, fontWeight: '600' }}>{t('pos.open_order_linked', 'Commande ouverte liée à cette table')}</Text>
                            )}

                            {/* Covers */}
                            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                                <Text style={{ color: colors.textMuted, fontSize: 13 }}>{t('restaurant.covers')}</Text>
                                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                                    <TouchableOpacity onPress={() => { setCoversTouched(true); setCovers(c => Math.max(1, c-1)); }} style={{ width: 28, height: 28, borderRadius: 8, backgroundColor: colors.divider, alignItems: 'center', justifyContent: 'center' }}>
                                        <Text style={{ color: colors.text, fontSize: 16 }}>-</Text>
                                    </TouchableOpacity>
                                    <Text style={{ color: colors.text, fontWeight: 'bold', fontSize: 16, minWidth: 24, textAlign: 'center' }}>{covers}</Text>
                                    <TouchableOpacity onPress={() => { setCoversTouched(true); setCovers(c => c+1); }} style={{ width: 28, height: 28, borderRadius: 8, backgroundColor: colors.divider, alignItems: 'center', justifyContent: 'center' }}>
                                        <Text style={{ color: colors.text, fontSize: 16 }}>+</Text>
                                    </TouchableOpacity>
                                </View>
                            </View>

                            {/* Service charge */}
                            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                                <Text style={{ color: colors.textMuted, fontSize: 13 }}>{t('restaurant.service_charge')}</Text>
                                <View style={{ flexDirection: 'row', gap: 6 }}>
                                    {[0, 5, 10, 15].map(p => (
                                        <TouchableOpacity
                                            key={p}
                                            onPress={() => setServiceChargePercent(p)}
                                            style={{ paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8, borderWidth: 1, borderColor: serviceChargePercent === p ? colors.primary : colors.divider, backgroundColor: serviceChargePercent === p ? colors.primary + '20' : 'transparent' }}
                                        >
                                            <Text style={{ color: serviceChargePercent === p ? colors.primary : colors.textMuted, fontSize: 11, fontWeight: '600' }}>{p}%</Text>
                                        </TouchableOpacity>
                                    ))}
                                </View>
                            </View>

                            {/* Tip */}
                            {restaurantSettings?.enable_tips !== false && (
                            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                                <Text style={{ color: colors.textMuted, fontSize: 13 }}>{t('pos.tip_label')}</Text>
                                <View style={{ flexDirection: 'row', gap: 6 }}>
                                    {[0, 5, 10, 15].map(p => (
                                        <TouchableOpacity
                                            key={p}
                                            onPress={() => setTipPercent(p)}
                                            style={{ paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8, borderWidth: 1, borderColor: tipPercent === p ? colors.primary : colors.divider, backgroundColor: tipPercent === p ? colors.primary + '20' : 'transparent' }}
                                        >
                                            <Text style={{ color: tipPercent === p ? colors.primary : colors.textMuted, fontSize: 11, fontWeight: '600' }}>{p}%</Text>
                                        </TouchableOpacity>
                                    ))}
                                </View>
                            </View>
                            )}

                            {/* Notes */}
                            <TextInput
                                value={orderNotes}
                                onChangeText={setOrderNotes}
                                placeholder={t('pos.kitchen_notes_placeholder')}
                                placeholderTextColor={colors.textMuted}
                                style={{ backgroundColor: colors.background, borderRadius: 10, padding: 10, color: colors.text, fontSize: 13 }}
                            />

                            {restaurantSettings?.require_manager_pin_for_discount && (
                                <TextInput
                                    value={discountManagerPin}
                                    onChangeText={(v) => setDiscountManagerPin(v.replace(/\D/g, '').slice(0, 6))}
                                    placeholder="PIN gérant pour remise (si remise accordée)"
                                    placeholderTextColor={colors.textMuted}
                                    keyboardType="number-pad"
                                    secureTextEntry
                                    style={{ backgroundColor: colors.background, borderRadius: 10, padding: 10, color: colors.text, fontSize: 13 }}
                                />
                            )}
                            {restaurantSettings?.payment_timing === 'before_prep' && (
                                <Text style={{ color: colors.warning, fontSize: 11, fontWeight: '600' }}>Encaissement à la commande : la cuisine démarre après paiement.</Text>
                            )}
                            {restaurantSettings?.payment_timing === 'after_meal' && (
                                <Text style={{ color: colors.warning, fontSize: 11, fontWeight: '600' }}>Encaissement en fin de repas : ouvrez l’addition de la table.</Text>
                            )}

                            {/* Total breakdown */}
                            {(serviceChargePercent > 0 || tipPercent > 0 || calculatePackagingFee() > 0) && (
                                <View style={{ borderTopWidth: 1, borderTopColor: colors.divider, paddingTop: 8, gap: 4 }}>
                                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 }}>
                                        {serviceChargePercent > 0 && <Text style={{ color: colors.textMuted, fontSize: 12 }}>{t('pos.service_label')} +{calculateServiceCharge()}</Text>}
                                        {tipPercent > 0 && <Text style={{ color: colors.textMuted, fontSize: 12 }}>{t('pos.tip_label')} +{calculateTipAmount()}</Text>}
                                        {calculatePackagingFee() > 0 && <Text style={{ color: colors.textMuted, fontSize: 12 }}>Emballage +{calculatePackagingFee()}</Text>}
                                    </View>
                                    <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                                        <Text style={{ color: colors.text, fontWeight: 'bold', fontSize: 14 }}>{t('pos.final_total')}</Text>
                                        <Text style={{ color: colors.primary, fontWeight: 'bold', fontSize: 14 }}>{calculateGrandTotal().toLocaleString()}</Text>
                                    </View>
                                </View>
                            )}
                        </View>
                    )}
                </View>
            )}

            {restaurantMode && restaurantServiceMode !== 'counter' && cart.filter(item => !item.persisted).length > 0 && (
                <TouchableOpacity
                    style={[styles.payButton, { backgroundColor: colors.secondary, marginBottom: 8 }, checkoutLoading && { opacity: 0.5 }]}
                    onPress={handleSendRestaurantOrder}
                    disabled={checkoutLoading}
                >
                    <Ionicons name="restaurant-outline" size={20} color="#fff" />
                    <Text style={styles.payButtonText}>{openOrderId ? t('pos.add_to_open_order', 'Ajouter à la commande') : t('pos.send_to_kitchen', 'Envoyer en cuisine')}</Text>
                </TouchableOpacity>
            )}
            {restaurantMode && cart.length > 0 && (
                <View style={{ flexDirection: 'row', gap: 8, marginBottom: 8 }}>
                    {openOrderId && (
                        <TouchableOpacity
                            style={[styles.payButton, { backgroundColor: colors.glass, borderWidth: 1, borderColor: colors.divider }]}
                            onPress={() => setShowPreBillModal(true)}
                        >
                            <Ionicons name="document-text-outline" size={18} color={colors.text} />
                            <Text style={[styles.payButtonText, { color: colors.text }]}>Addition</Text>
                        </TouchableOpacity>
                    )}
                    <TouchableOpacity
                        style={[styles.payButton, { backgroundColor: colors.info }, paymentDisabled && { opacity: 0.5 }]}
                        onPress={() => setShowSplitBillModal(true)}
                        disabled={paymentDisabled}
                    >
                        <Ionicons name="people-outline" size={18} color="#fff" />
                        <Text style={styles.payButtonText}>Partager</Text>
                    </TouchableOpacity>
                </View>
            )}

            {taxSettingsStatus === 'ready' && effectiveTaxEnabled && cart.length > 0 && (
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: Spacing.md, paddingVertical: 4 }}>
                    <Text style={{ fontSize: 12, color: colors.textMuted }}>
                        {taxMode === 'ttc' ? 'HT' : t('pos.total')} : {formatUserCurrency(calculateHT(), user)}
                    </Text>
                    <Text style={{ fontSize: 12, color: colors.warning, fontWeight: '600' }}>
                        {taxLabel} : {formatUserCurrency(calculateTaxAmount(), user)}
                    </Text>
                </View>
            )}

            {trainingMode && (
                <View style={{ marginHorizontal: Spacing.md, marginBottom: 6, paddingVertical: 6, paddingHorizontal: 10, borderRadius: 10, borderWidth: 1, borderStyle: 'dashed', borderColor: colors.danger, backgroundColor: colors.danger + '18' }}>
                    <Text style={{ color: colors.danger, fontSize: 11, fontWeight: '800', textAlign: 'center' }}>
                        MODE FORMATION — TICKETS FACTICES (HORS COMPTABILITÉ)
                    </Text>
                </View>
            )}
            {gunMode && !restaurantMode && (
                <View style={{ marginHorizontal: Spacing.md, marginBottom: 6, paddingVertical: 6, paddingHorizontal: 10, borderRadius: 10, borderWidth: 1, borderColor: '#10b98166', backgroundColor: '#10b98118', flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <Ionicons name="barcode-outline" size={16} color="#10b981" />
                    <TextInput
                        value={gunInput}
                        onChangeText={setGunInput}
                        autoFocus
                        blurOnSubmit={false}
                        showSoftInputOnFocus={false}
                        placeholder="Prêt pour lecteur Bluetooth / USB…"
                        placeholderTextColor={colors.textMuted}
                        onSubmitEditing={() => {
                            const scanned = gunInput.trim();
                            setGunInput('');
                            if (scanned) handleBarcodeScanned(scanned);
                        }}
                        style={{ flex: 1, color: colors.text, fontSize: 12, fontWeight: '700', paddingVertical: 2 }}
                    />
                    <TouchableOpacity
                        onPress={openReaderSetupModal}
                        accessibilityLabel="Configurer ou tester le lecteur"
                        style={{ padding: 2 }}
                    >
                        <Ionicons name="help-circle-outline" size={18} color={colors.textMuted} />
                    </TouchableOpacity>
                    <TouchableOpacity onPress={() => { setGunMode(false); setGunInput(''); }}>
                        <Ionicons name="close-circle" size={18} color={colors.textMuted} />
                    </TouchableOpacity>
                </View>
            )}
            {lastScanBanner && (
                <View
                    style={{
                        marginHorizontal: Spacing.md,
                        marginBottom: 6,
                        paddingVertical: 7,
                        paddingHorizontal: 10,
                        borderRadius: 10,
                        borderWidth: 1,
                        borderColor: lastScanBanner.tone === 'scale' ? '#14b8a666' : lastScanBanner.tone === 'ok' ? '#10b98166' : '#f59e0b66',
                        backgroundColor: lastScanBanner.tone === 'scale' ? '#14b8a620' : lastScanBanner.tone === 'ok' ? '#10b98118' : '#f59e0b18',
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 8,
                    }}
                >
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}>
                        <Ionicons
                            name={lastScanBanner.tone === 'scale' ? 'scale-outline' : lastScanBanner.tone === 'ok' ? 'checkmark-circle' : 'alert-circle'}
                            size={16}
                            color={lastScanBanner.tone === 'scale' ? '#14b8a6' : lastScanBanner.tone === 'ok' ? '#10b981' : '#f59e0b'}
                        />
                        <Text style={{ color: colors.text, fontSize: 11, fontWeight: '800', flex: 1 }} numberOfLines={1}>
                            {lastScanBanner.tone === 'scale' ? '[Balance] ' : ''}{lastScanBanner.title} · {lastScanBanner.detail}
                        </Text>
                    </View>
                    <TouchableOpacity onPress={() => setLastScanBanner(null)}>
                        <Ionicons name="close" size={16} color={colors.textMuted} />
                    </TouchableOpacity>
                </View>
            )}
            <View style={styles.totalRow}>
                <TouchableOpacity
                    onPress={() => {
                        const next = !trainingMode;
                        setTrainingMode(next);
                        void fiscalApi.setTrainingMode(next).catch(() => {});
                    }}
                    style={{
                        marginRight: 8,
                        paddingHorizontal: 8,
                        paddingVertical: 5,
                        borderRadius: 8,
                        borderWidth: 1,
                        borderColor: trainingMode ? colors.danger : colors.divider,
                        backgroundColor: trainingMode ? colors.danger + '22' : colors.glass,
                    }}
                >
                    <Text style={{ fontSize: 10, fontWeight: '800', color: trainingMode ? colors.danger : colors.textMuted }}>
                        {trainingMode ? 'Formation ON' : 'Formation'}
                    </Text>
                </TouchableOpacity>
                {thermalPrinterConfig.cash_drawer_enabled && (
                    <TouchableOpacity
                        onPress={() => {
                            void openCashDrawerMobile(thermalPrinterConfig)
                                .then(() => {
                                    void fiscalApi.logCashDrawerOpen('manual').catch(() => {});
                                    showScanBanner('ok', 'Tiroir-caisse', 'Impulsion envoyée (JET).');
                                })
                                .catch((err: any) => showScanBanner('error', 'Tiroir-caisse', err?.message || 'Indisponible.'));
                        }}
                        style={{
                            marginRight: 8,
                            paddingHorizontal: 8,
                            paddingVertical: 5,
                            borderRadius: 8,
                            borderWidth: 1,
                            borderColor: '#f59e0b55',
                            backgroundColor: '#f59e0b18',
                        }}
                    >
                        <Text style={{ fontSize: 10, fontWeight: '800', color: '#f59e0b' }}>Tiroir</Text>
                    </TouchableOpacity>
                )}
                <Text style={styles.totalLabel}>{taxSettingsStatus === 'ready' && effectiveTaxEnabled ? 'TTC' : t('pos.total')}</Text>
                <Text style={styles.totalAmount}>{taxSettingsStatus !== 'ready' && cart.length > 0 ? '—' : formatUserCurrency(restaurantMode ? calculateGrandTotal() : (taxMode === 'ht' && effectiveTaxEnabled ? total + calculateTaxAmount() : total), user)}</Text>
                <TouchableOpacity
                    onPress={() => setShowCalculator(true)}
                    style={{ marginLeft: 8, padding: 6, borderRadius: 8, backgroundColor: colors.info + '20' }}
                    disabled={!checkoutConfigReady || cart.length === 0}
                >
                    <Ionicons name="calculator-outline" size={22} color={colors.info} />
                </TouchableOpacity>
            </View>

            {restaurantMode && paidAmount > 0 && cart.length > 0 && (
                <Text style={{ color: colors.warning, fontWeight: '800', fontSize: 13, paddingHorizontal: Spacing.md, paddingVertical: 4 }}>
                    Déjà encaissé : {formatUserCurrency(paidAmount, user)} · Reste dû : {formatUserCurrency(Math.max(0, calculateGrandTotal() - paidAmount), user)}
                </Text>
            )}

            {!checkoutConfigReady && cart.length > 0 && (
                <View style={styles.checkoutNotice}>
                    {taxSettingsStatus !== 'error' && <ActivityIndicator size="small" color={colors.primary} />}
                    <Text style={styles.checkoutNoticeText}>
                        {t(taxSettingsStatus === 'error' ? 'pos.checkout_settings_unavailable' : 'pos.checkout_settings_loading')}
                    </Text>
                    {taxSettingsStatus === 'error' && !guideStepId && (
                        <TouchableOpacity accessibilityRole="button" onPress={() => void loadTaxSettings(true)}>
                            <Text style={{ color: colors.primary }}>{t('common.retry')}</Text>
                        </TouchableOpacity>
                    )}
                </View>
            )}
            {/* Wave / Orange Money : uniquement Sénégal + configurés par le
                propriétaire (décision serveur, double garde paymentOptions
                et mobileMoneyButtons). Sinon aucun bouton. */}
            {showMobileMoneyOptions && (hasMobileMoneyButton(paymentOptions) || waveQrAllowed) && (() => {
                const mmFlags = mobileMoneyButtons({
                    countryCode: (user as any)?.country_code,
                    currency: (user as any)?.currency,
                    serverConfig: mobileMoneyConfig,
                    waveConfigured: omStatus?.wave_configured,
                    waveQrConfigured: waveQrAllowed,
                    orangeMoneyConfigured: omStatus?.orange_money_configured,
                    orangeQrConfigured: omStatus?.merchant_code_configured,
                });
                if (!mmFlags.any) return null;
                // QR Wave : décision serveur (Sénégal + admin + clé connectée) ;
                // repli sur le statut Wave tant que payment-options ne le dit pas.
                const useWaveQr = (paymentOptions.wave.qr_available ?? waveQrAllowed) && mmFlags.waveQr;
                const showWave = (paymentOptions.wave.available && mmFlags.wave) || useWaveQr;
                const useOrangeQr = paymentOptions.orange_money.qr_available && mmFlags.orangeQr;
                const showOrange = useOrangeQr || (paymentOptions.orange_money.available && mmFlags.orangeMoney);
                return (
                    <View style={{ marginBottom: 8, flexDirection: 'row', gap: 8 }}>
                        {showWave && (
                            <TouchableOpacity
                                style={[styles.payButton, { backgroundColor: '#1DC3FF', flex: 1 }, (paymentDisabled || (useWaveQr && waveLoading)) && { opacity: 0.5 }]}
                                onPress={() => {
                                    setShowMobileMoneyOptions(false);
                                    if (useWaveQr) {
                                        void handleOpenWaveQr();
                                    } else {
                                        if (paymentOptions.wave.link) void Linking.openURL(paymentOptions.wave.link);
                                        handleCheckout('wave');
                                    }
                                }}
                                disabled={paymentDisabled || (useWaveQr && waveLoading)}
                            >
                                {useWaveQr && waveLoading ? (
                                    <ActivityIndicator size="small" color="#06202E" />
                                ) : (
                                    <Ionicons name={useWaveQr ? 'qr-code-outline' : 'wallet-outline'} size={18} color="#06202E" />
                                )}
                                <Text style={[styles.payButtonText, { color: '#06202E' }]} numberOfLines={1}>
                                    {useWaveQr ? 'Wave (QR)' : 'Wave'}
                                </Text>
                            </TouchableOpacity>
                        )}
                        {showOrange && (
                            <TouchableOpacity
                                style={[styles.payButton, { backgroundColor: '#FF7900', flex: 1 }, (paymentDisabled || omLoading) && { opacity: 0.5 }]}
                                onPress={() => {
                                    setShowMobileMoneyOptions(false);
                                    if (useOrangeQr) {
                                        void handleOpenOrangeMoneyQr();
                                    } else {
                                        handleCheckout('orange_money');
                                    }
                                }}
                                disabled={paymentDisabled || (useOrangeQr && omLoading)}
                            >
                                {useOrangeQr && omLoading ? (
                                    <ActivityIndicator size="small" color="#fff" />
                                ) : (
                                    <Ionicons name={useOrangeQr ? 'qr-code-outline' : 'phone-portrait-outline'} size={18} color="#fff" />
                                )}
                                <Text style={styles.payButtonText} numberOfLines={1}>
                                    {useOrangeQr ? 'Orange Money (QR)' : 'Orange Money'}
                                </Text>
                            </TouchableOpacity>
                        )}
                    </View>
                );
            })()}
            <View style={styles.paymentMethods}>
                <GuideTarget id="pos.payCash" style={{ flex: 1 }}>
                <TouchableOpacity
                    style={[styles.payButton, { backgroundColor: colors.success }, paymentDisabled && { opacity: 0.5 }]}
                    onPress={() => {
                        if (restaurantMode) {
                            setShowCalculator(true);
                        } else {
                            handleCheckout('cash');
                        }
                    }}
                    disabled={paymentDisabled}
                >
                    <Ionicons name="cash-outline" size={20} color="#fff" />
                    <Text style={styles.payButtonText}>{t('pos.payment_cash')}</Text>
                </TouchableOpacity>
                </GuideTarget>

                {tapToPayStatus?.eligible && (
                <TouchableOpacity
                    style={[styles.payButton, { backgroundColor: '#2563EB' }, paymentDisabled && { opacity: 0.5 }]}
                    onPress={() => {
                        if (!guardServiceRules('checkout')) return;
                        if (trainingMode) {
                            Alert.alert('Mode formation actif', 'Désactivez le mode formation pour encaisser par carte sans contact.');
                            return;
                        }
                        if (!tapToPayStatus.ready) {
                            Alert.alert(
                                'Tap to Pay NFC à configurer',
                                tapToPayStatus.reason_message,
                                [
                                    { text: 'Plus tard', style: 'cancel' },
                                    { text: 'Ouvrir Réglages', onPress: () => router.push('/(tabs)/settings' as any) },
                                ],
                            );
                            return;
                        }
                        const dueAmount = restaurantMode
                            ? Math.max(0, calculateGrandTotal() - paidAmount)
                            : (taxMode === 'ht' && effectiveTaxEnabled ? total + calculateTaxAmount() : total);
                        if (dueAmount < (tapToPayStatus.min_amount_eur || 0.5)) {
                            Alert.alert('Montant minimum', 'Le montant minimum pour un encaissement sans contact est de 0,50 €.');
                            return;
                        }
                        setShowTapToPayModal(true);
                    }}
                    disabled={paymentDisabled}
                >
                    <Ionicons name="wifi-outline" size={18} color="#fff" style={{ transform: [{ rotate: '90deg' }] }} />
                    <Text style={styles.payButtonText} numberOfLines={1}>Sans contact</Text>
                </TouchableOpacity>
                )}

                {(() => {
                    const hasConfiguredMm = (hasMobileMoneyButton(paymentOptions) || waveQrAllowed) && mobileMoneyButtons({ countryCode: (user as any)?.country_code, currency: (user as any)?.currency, serverConfig: mobileMoneyConfig, waveConfigured: omStatus?.wave_configured, waveQrConfigured: waveQrAllowed, orangeMoneyConfigured: omStatus?.orange_money_configured, orangeQrConfigured: omStatus?.merchant_code_configured }).any;
                    if (hasConfiguredMm || isMobileMoneyRegion((user as any)?.country_code, (user as any)?.currency)) {
                        return (
                            <TouchableOpacity
                                style={[styles.payButton, { backgroundColor: colors.primary }, paymentDisabled && { opacity: 0.5 }]}
                                onPress={() => {
                                    if (hasConfiguredMm) {
                                        setShowMobileMoneyOptions(prev => !prev);
                                    } else {
                                        handleCheckout('mobile_money');
                                    }
                                }}
                                disabled={paymentDisabled}
                            >
                                <Ionicons name="phone-portrait-outline" size={20} color="#fff" />
                                <Text style={styles.payButtonText}>{t('pos.payment_mobile')}</Text>
                                {hasConfiguredMm ? <Ionicons name={showMobileMoneyOptions ? 'chevron-down-outline' : 'chevron-up-outline'} size={16} color="#fff" /> : null}
                            </TouchableOpacity>
                        );
                    }
                    return (
                        <TouchableOpacity
                            style={[styles.payButton, { backgroundColor: colors.primary }, paymentDisabled && { opacity: 0.5 }]}
                            onPress={() => handleCheckout('card')}
                            disabled={paymentDisabled}
                        >
                            <Ionicons name="card-outline" size={20} color="#fff" />
                            <Text style={styles.payButtonText} numberOfLines={1}>Carte / CB</Text>
                        </TouchableOpacity>
                    );
                })()}

                <TouchableOpacity
                    style={[styles.payButton, { backgroundColor: colors.warning }, paymentDisabled && { opacity: 0.5 }]}
                    onPress={() => handleCheckout('credit')}
                    disabled={paymentDisabled}
                >
                    <Ionicons name="time-outline" size={20} color="#fff" />
                    <Text style={styles.payButtonText}>{restaurantMode ? 'Ardoise' : t('pos.payment_credit')}</Text>
                </TouchableOpacity>
            </View>
        </View>
    );

    return (
        <>
            <KeyboardOverlay style={{ flex: 1 }}>
                <LinearGradient colors={[colors.bgDark, colors.bgMid, colors.bgLight]} style={styles.container}>
                    <View style={[styles.content, { paddingTop: insets.top, paddingBottom: isMobile ? 0 : insets.bottom }]}>

                {/* 1. Session Tabs (Commerce uniquement : en restauration, la table/commande est la session) */}
                {!restaurantMode && (
                    <View style={styles.tabsContainer}>
                        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.sessionScroll}>
                            {sessions.map(s => (
                                <TouchableOpacity
                                    key={s.id}
                                    style={[styles.sessionTab, activeSessionId === s.id && styles.activeSessionTab]}
                                    onPress={() => {
                                        setActiveSessionId(s.id);
                                        if (isMobile) setShowProductList(false);
                                    }}
                                >
                                    <Text style={[styles.sessionTabText, activeSessionId === s.id && styles.activeSessionTabText]}>
                                        {s.name} {s.cart.length > 0 ? `(${s.cart.length})` : ''}
                                    </Text>
                                    {sessions.length > 1 && (
                                        <TouchableOpacity onPress={() => removeSession(s.id)} style={{ paddingLeft: 8 }}>
                                            <Ionicons name="close-circle" size={16} color={activeSessionId === s.id ? '#fff' : colors.textMuted} />
                                        </TouchableOpacity>
                                    )}
                                </TouchableOpacity>
                            ))}
                            <TouchableOpacity style={styles.addSessionBtn} onPress={addSession}>
                                <Ionicons name="add" size={20} color={colors.primary} />
                            </TouchableOpacity>
                        </ScrollView>
                    </View>
                )}

                <View style={{ flex: 1, flexDirection: isMobile ? 'column' : 'row' }}>
                    {/* Left Side: Product Selection (Modal or Panel) */}
                    {(showProductList || !isMobile) && (
                        <View style={[styles.leftPanel, isMobile && [styles.mobileProductPanel, { paddingTop: insets.top, paddingBottom: insets.bottom }]]}>
                            {restaurantMode && (
                                <View style={{
                                    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8,
                                    marginHorizontal: Spacing.md, marginTop: Spacing.sm, marginBottom: 4,
                                    paddingHorizontal: 10, paddingVertical: 7, borderRadius: BorderRadius.md,
                                    borderWidth: 1, borderColor: colors.primary + '40', backgroundColor: colors.primary + '12',
                                }}>
                                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}>
                                        <Ionicons name="restaurant-outline" size={14} color={colors.primary} />
                                        <Text style={{ color: colors.text, fontSize: 12, fontWeight: '700' }} numberOfLines={1}>
                                            {selectedTable
                                                ? `${selectedTable.name} · ${covers} couv. · Sur place`
                                                : serviceType === 'takeaway'
                                                    ? 'À emporter'
                                                    : serviceType === 'delivery'
                                                        ? 'Livraison'
                                                        : 'Sur place (sans table)'}
                                        </Text>
                                    </View>
                                    {selectedTable && (
                                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                                            <TouchableOpacity
                                                onPress={() => setCovers((c) => Math.max(1, c - 1))}
                                                style={{ width: 24, height: 24, borderRadius: 12, backgroundColor: colors.glass, alignItems: 'center', justifyContent: 'center' }}
                                            >
                                                <Text style={{ color: colors.text, fontWeight: '900' }}>−</Text>
                                            </TouchableOpacity>
                                            <Text style={{ color: colors.text, fontSize: 12, fontWeight: '800' }}>{covers}</Text>
                                            <TouchableOpacity
                                                onPress={() => setCovers((c) => c + 1)}
                                                style={{ width: 24, height: 24, borderRadius: 12, backgroundColor: colors.glass, alignItems: 'center', justifyContent: 'center' }}
                                            >
                                                <Text style={{ color: colors.text, fontWeight: '900' }}>+</Text>
                                            </TouchableOpacity>
                                        </View>
                                    )}
                                </View>
                            )}
                            {soldOutProducts.length > 0 && (
                                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, paddingHorizontal: Spacing.md, paddingVertical: 4 }}>
                                    <Text style={{ color: colors.danger, fontSize: 11, fontWeight: '800', alignSelf: 'center' }}>
                                        Épuisés ({soldOutProducts.length}) :
                                    </Text>
                                    {soldOutProducts.map((dish) => (
                                        <TouchableOpacity
                                            key={dish.product_id}
                                            onPress={() => void toggleDish86(dish)}
                                            disabled={toggling86Id === dish.product_id}
                                            style={{ paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999, borderWidth: 1, borderColor: colors.danger + '60', backgroundColor: colors.danger + '14' }}
                                        >
                                            <Text style={{ color: colors.danger, fontSize: 11, fontWeight: '700' }}>{dish.name} · remettre</Text>
                                        </TouchableOpacity>
                                    ))}
                                </ScrollView>
                            )}
                            <View style={styles.searchContainer}>
                                <View style={styles.searchBar}>
                                    <Ionicons name="search" size={20} color={colors.textMuted} />
                                    <TextInput
                                        style={styles.searchInput}
                                        placeholder={restaurantMode ? 'Rechercher un plat, une boisson...' : t('pos.search_placeholder')}
                                        placeholderTextColor={colors.textMuted}
                                        value={search}
                                        onChangeText={setSearch}
                                    />
                                </View>
                                {!restaurantMode && (
                                    <TouchableOpacity
                                        style={styles.scanButton}
                                        onPress={openPosScanner}
                                    >
                                        <Ionicons name="barcode-outline" size={24} color="#fff" />
                                        {isMobile && <Text style={styles.scanButtonText}>{t('pos_screen.scanner')}</Text>}
                                    </TouchableOpacity>
                                )}
                                <TouchableOpacity
                                    style={styles.viewToggleBtn}
                                    onPress={() => setCatalogViewMode((m) => (m === 'grid' ? 'list' : 'grid'))}
                                    accessibilityRole="button"
                                    accessibilityLabel={catalogViewMode === 'grid' ? 'Afficher en liste' : 'Afficher en grille'}
                                >
                                    <Ionicons
                                        name={catalogViewMode === 'grid' ? 'list-outline' : 'grid-outline'}
                                        size={20}
                                        color={colors.text}
                                    />
                                </TouchableOpacity>
                                {isMobile && (
                                    <TouchableOpacity style={styles.closePanelBtn} onPress={() => setShowProductList(false)}>
                                        <Ionicons name="close" size={28} color={colors.text} />
                                    </TouchableOpacity>
                                )}
                            </View>

                            <FlatList
                                ref={productListRef}
                                key={`${guidingProduct ? 'guide' : 'catalog'}-${catalogViewMode === 'grid' ? (isMobile ? 2 : 3) : 1}`}
                                data={visibleProducts}
                                numColumns={catalogViewMode === 'grid' ? (isMobile ? 2 : 3) : 1}
                                columnWrapperStyle={catalogViewMode === 'grid' ? { gap: Spacing.sm } : undefined}
                                keyExtractor={(product) => product.product_id}
                                renderItem={renderProduct}
                                contentContainerStyle={styles.productGrid}
                                ListEmptyComponent={productListEmpty}
                                initialNumToRender={INITIAL_PRODUCT_CARDS}
                                keyboardShouldPersistTaps="handled"
                            />
                            {isMobile && restaurantMode && (
                                <TouchableOpacity
                                    onPress={() => setShowProductList(false)}
                                    style={{
                                        marginHorizontal: Spacing.md,
                                        marginTop: Spacing.xs,
                                        marginBottom: Spacing.sm,
                                        backgroundColor: colors.primary,
                                        borderRadius: BorderRadius.lg,
                                        paddingVertical: 14,
                                        paddingHorizontal: 16,
                                        flexDirection: 'row',
                                        alignItems: 'center',
                                        justifyContent: 'space-between',
                                    }}
                                >
                                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                                        <Ionicons name="receipt-outline" size={18} color="#fff" />
                                        <Text style={{ color: '#fff', fontWeight: '800', fontSize: FontSize.sm }}>
                                            Voir l’addition ({cart.reduce((sum, it) => sum + (it.quantity || 1), 0)} plat{cart.reduce((sum, it) => sum + (it.quantity || 1), 0) > 1 ? 's' : ''})
                                        </Text>
                                    </View>
                                    <Text style={{ color: '#fff', fontWeight: '900', fontSize: FontSize.md }}>
                                        {formatUserCurrency(total, user)}
                                    </Text>
                                </TouchableOpacity>
                            )}
                        </View>
                    )}

                    {/* Right Side: Cart */}
                    {(!showProductList || !isMobile) && (
                        <View style={styles.rightPanel}>
                            <View style={styles.cartHeader}>
                                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1, flexWrap: 'wrap' }}>
                                    <Text style={styles.cartTitle}>
                                        {restaurantMode
                                            ? (selectedTable ? `Addition · ${selectedTable.name}` : restaurantServiceMode === 'counter' ? 'Commande comptoir' : 'Addition')
                                            : t('pos.cart_title')}
                                    </Text>
                                </View>
                                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                                    <TouchableOpacity onPress={() => updateActiveSession(s => ({ ...s, cart: openOrderId ? s.cart.filter(item => item.persisted) : [] }))}>
                                        <Text style={styles.clearCart}>{t('pos.clear_cart')}</Text>
                                    </TouchableOpacity>
                                </View>
                            </View>
                            {restaurantMode && (
                                <View style={{
                                    flexDirection: 'row',
                                    alignItems: 'center',
                                    justifyContent: 'space-between',
                                    gap: 8,
                                    marginBottom: 8,
                                    paddingHorizontal: 10,
                                    paddingVertical: 7,
                                    borderRadius: BorderRadius.md,
                                    borderWidth: 1,
                                    borderColor: colors.primary + '40',
                                    backgroundColor: colors.primary + '12',
                                }}>
                                    <TouchableOpacity
                                        onPress={() => setShowRestaurantOptions((v) => !v)}
                                        style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}
                                    >
                                        <Ionicons name="restaurant-outline" size={14} color={colors.primary} />
                                        <Text style={{ color: colors.text, fontSize: 12, fontWeight: '700' }} numberOfLines={1}>
                                            {selectedTable
                                                ? `${selectedTable.name} · ${covers} couv.`
                                                : serviceType === 'takeaway'
                                                    ? 'À emporter'
                                                    : serviceType === 'delivery'
                                                        ? 'Livraison'
                                                        : 'Sur place (sans table)'}
                                        </Text>
                                    </TouchableOpacity>
                                    {selectedTable && (
                                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                                            <TouchableOpacity
                                                onPress={() => setCovers((c) => Math.max(1, c - 1))}
                                                style={{ width: 24, height: 24, borderRadius: 12, backgroundColor: colors.glass, alignItems: 'center', justifyContent: 'center' }}
                                            >
                                                <Text style={{ color: colors.text, fontWeight: '900' }}>−</Text>
                                            </TouchableOpacity>
                                            <Text style={{ color: colors.text, fontSize: 12, fontWeight: '800' }}>{covers}</Text>
                                            <TouchableOpacity
                                                onPress={() => setCovers((c) => c + 1)}
                                                style={{ width: 24, height: 24, borderRadius: 12, backgroundColor: colors.glass, alignItems: 'center', justifyContent: 'center' }}
                                            >
                                                <Text style={{ color: colors.text, fontWeight: '900' }}>+</Text>
                                            </TouchableOpacity>
                                        </View>
                                    )}
                                </View>
                            )}

                            {isCompactPOS && cart.length > 0 ? (
                                <View style={styles.compactCustomerSelector}>
                                    <GuideTarget id="pos.addCustomer">
                                        <TouchableOpacity style={styles.addCustomerBtn} onPress={() => setShowCustomerModal(true)}>
                                            <Ionicons name="person-add" size={14} color={colors.primary} />
                                        </TouchableOpacity>
                                    </GuideTarget>
                                    <TouchableOpacity
                                        style={styles.compactCustomerSelectorButton}
                                        onPress={() => setShowCustomerPickerModal(true)}
                                    >
                                        <Ionicons name="person-outline" size={16} color={colors.textMuted} />
                                        <Text style={styles.compactCustomerText} numberOfLines={1}>
                                            {selectedCustomer?.name || t('pos.anonymous_customer')}
                                        </Text>
                                        <Ionicons name="chevron-down" size={16} color={colors.textMuted} />
                                    </TouchableOpacity>
                                </View>
                            ) : (
                                <View style={styles.customerSelector}>
                                    <View style={styles.customerHeader}>
                                        <GuideTarget id="pos.addCustomer">
                                            <TouchableOpacity style={styles.addCustomerBtn} onPress={() => setShowCustomerModal(true)}>
                                                <Ionicons name="person-add" size={14} color={colors.primary} />
                                            </TouchableOpacity>
                                        </GuideTarget>
                                        <Ionicons name="people-outline" size={16} color={colors.textMuted} />
                                        <TextInput
                                            style={styles.customerSearchInput}
                                            placeholder={t('pos.search_customer')}
                                            placeholderTextColor={colors.textMuted}
                                            value={customerSearch}
                                            onChangeText={setCustomerSearch}
                                        />
                                    </View>
                                    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.customerScroll} contentContainerStyle={styles.customerScrollContent}>
                                        <TouchableOpacity
                                            style={[styles.customerBadge, !selectedCustomer && styles.customerBadgeActive]}
                                            onPress={() => updateActiveSession(s => ({ ...s, selectedCustomer: null }))}
                                        >
                                            <Text style={[styles.customerBadgeText, !selectedCustomer && styles.customerBadgeTextActive]}>{t('pos.anonymous_customer')}</Text>
                                        </TouchableOpacity>
                                        {shownCustomers.map(customer => (
                                                <TouchableOpacity
                                                    key={customer.customer_id}
                                                    style={[styles.customerBadge, selectedCustomer?.customer_id === customer.customer_id && styles.customerBadgeActive]}
                                                    onPress={() => updateActiveSession(s => ({ ...s, selectedCustomer: customer }))}
                                                >
                                                    <Text style={[styles.customerBadgeText, selectedCustomer?.customer_id === customer.customer_id && styles.customerBadgeTextActive]}>{customer.name}</Text>
                                                </TouchableOpacity>
                                            ))}
                                    </ScrollView>
                                </View>
                            )}

                            <ScrollView style={styles.cartItems}>
                                {cart.length === 0 ? (
                                    <View style={styles.emptyCart}>
                                        <Ionicons name={restaurantMode ? 'restaurant-outline' : 'cart-outline'} size={48} color={colors.textMuted} />
                                        <Text style={styles.emptyText}>{restaurantMode ? 'Addition vide' : t('pos.empty_cart')}</Text>
                                        <Text style={styles.emptyCartHint}>
                                            {restaurantMode
                                                ? 'Ouvrez la carte pour sélectionner des plats, boissons ou formules.'
                                                : t('pos.empty_cart_hint', "Commencez par ajouter des produits au panier pour réaliser une vente.")}
                                        </Text>
                                        <View style={styles.emptyCartActions}>
                                            {isMobile && (
                                                <TouchableOpacity style={styles.emptyCartAction} onPress={() => setShowProductList(true)}>
                                                    <Ionicons name={restaurantMode ? 'restaurant-outline' : 'grid-outline'} size={18} color={colors.primary} />
                                                    <Text style={styles.emptyCartActionText}>{restaurantMode ? 'Ouvrir la carte' : t('pos.browse_products', 'Parcourir les produits')}</Text>
                                                </TouchableOpacity>
                                            )}
                                            <TouchableOpacity style={styles.emptyCartAction} onPress={startVoiceRecording}>
                                                <Ionicons name="mic-outline" size={18} color={colors.primary} />
                                                <Text style={styles.emptyCartActionText}>{t('pos.voice_checkout', 'Caisse vocale')}</Text>
                                            </TouchableOpacity>
                                        </View>
                                    </View>
                                ) : (
                                    cart.map(item => (
                                        <View key={item.cartKey} style={styles.cartItem}>
                                            <TouchableOpacity
                                                style={{ flex: 1 }}
                                                onPress={() => openLineDiscount(item)}
                                            >
                                                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                                                    <Text style={styles.cartItemName} numberOfLines={1}>{item.product.name}{item.variant_name ? ` — ${item.variant_name}` : ''}</Text>
                                                    {restaurantMode && (
                                                        <View style={{
                                                            paddingHorizontal: 6,
                                                            paddingVertical: 2,
                                                            borderRadius: 999,
                                                            backgroundColor: item.persisted ? colors.success + '22' : colors.warning + '22',
                                                        }}>
                                                            <Text style={{ fontSize: 9, fontWeight: '800', color: item.persisted ? colors.success : colors.warning }}>
                                                                {item.persisted ? 'EN CUISINE' : 'À ENVOYER'}
                                                            </Text>
                                                        </View>
                                                    )}
                                                </View>
                                                <View style={styles.cartLineActions}>
                                                    <TouchableOpacity
                                                        style={[styles.discountLineBtn, item.persisted && styles.discountLineBtnDisabled]}
                                                        onPress={() => openLineDiscount(item)}
                                                        disabled={item.persisted}
                                                    >
                                                        <Ionicons name="pricetag-outline" size={14} color={item.persisted ? colors.textMuted : colors.primary} />
                                                        <Text style={[styles.discountLineBtnText, item.persisted && styles.discountLineBtnTextDisabled]}>{t('pos.discount')}</Text>
                                                    </TouchableOpacity>
                                                    {(item.discountValue || 0) > 0 && (
                                                        <View style={styles.discountAppliedBadge}>
                                                            <Text style={styles.discountAppliedBadgeText}>
                                                                -{item.discountType === 'percentage' ? `${item.discountValue}%` : formatUserCurrency(item.discountValue || 0, user)}
                                                            </Text>
                                                        </View>
                                                    )}
                                                </View>
                                                <Text style={styles.cartItemPrice}>
                                                    {formatUserCurrency(item.product.selling_price, user)} × {formatSaleQuantity(item)}
                                                </Text>
                                                {item.item_notes && (
                                                    <Text style={{ fontSize: 10, color: colors.warning, marginTop: 2 }}>{t('pos_screen.note')} {item.item_notes}</Text>
                                                )}
                                            </TouchableOpacity>
                                            <View style={styles.qtyContainer}>
                                                <TouchableOpacity 
                                                    onPress={() => updateQuantity(item.cartKey, -1)} 
                                                    style={{ padding: 8, minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' }}
                                                >
                                                    <Ionicons name="remove-circle-outline" size={28} color={item.persisted ? colors.textMuted : colors.danger} />
                                                </TouchableOpacity>

                                                {(isWeightedProduct(item.product) || item.sold_unit) ? (
                                                    <TouchableOpacity
                                                        onPress={() => openWeightedModal(item.product, item)}
                                                        style={{ minWidth: 40, alignItems: 'center' }}
                                                    >
                                                        <Text style={styles.qtyText}>{formatSaleQuantity(item)}</Text>
                                                    </TouchableOpacity>
                                                ) : (
                                                    <TextInput
                                                        style={styles.qtyInput}
                                                        value={quantityDrafts[item.cartKey] ?? String(item.quantity)}
                                                        onChangeText={(val) => setQuantityDrafts(prev => ({ ...prev, [item.cartKey]: val }))}
                                                        onBlur={() => commitQuantityDraft(item.cartKey)}
                                                        onSubmitEditing={() => commitQuantityDraft(item.cartKey)}
                                                        keyboardType="numeric"
                                                        editable={!item.persisted}
                                                    />
                                                )}

                                                <TouchableOpacity 
                                                    onPress={() => updateQuantity(item.cartKey, 1)} 
                                                    style={{ padding: 8, minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' }}
                                                >
                                                    <Ionicons name="add-circle-outline" size={28} color={item.persisted ? colors.textMuted : colors.success} />
                                                </TouchableOpacity>
                                            </View>
                                            <TouchableOpacity
                                                onPress={() => {
                                                    if (item.persisted && openOrderId && typeof item.item_index === 'number') {
                                                        setVoidReason('');
                                                        setVoidTargetItem(item);
                                                    } else {
                                                        removeFromCart(item.cartKey);
                                                    }
                                                }}
                                                style={styles.removeLineBtn}
                                            >
                                                <Ionicons
                                                    name={item.persisted ? 'close-circle-outline' : 'trash-outline'}
                                                    size={20}
                                                    color={colors.danger}
                                                />
                                            </TouchableOpacity>
                                        </View>
                                    ))
                                )}
                            </ScrollView>

                            {!isMobile && checkoutBar}
                        </View>
                    )}
                </View>

            </View>

                    {isMobile && !showProductList && (
                        <View>
                            {/* Mobile Quick Actions Bar */}
                            <View style={styles.mobileFloatingActions}>
                                <GuideTarget id="pos.productsButton" style={{ flex: 1 }}>
                                <TouchableOpacity
                                    style={[styles.mobileFloatingAction, { backgroundColor: colors.primary }]}
                                    onPress={() => setShowProductList(true)}
                                >
                                    <Ionicons name={restaurantMode ? 'book-outline' : 'grid'} size={20} color="#fff" />
                                    <Text style={styles.mobileFloatingActionText} numberOfLines={1} ellipsizeMode="tail">{restaurantMode ? 'Carte' : t('pos.products_btn', 'Produits')}</Text>
                                </TouchableOpacity>
                                </GuideTarget>
                                {!restaurantMode && (
                                    <TouchableOpacity
                                        style={[styles.mobileFloatingAction, { backgroundColor: gunMode ? '#10b981' : colors.info }]}
                                        onPress={openPosScanner}
                                        onLongPress={() => setGunMode((v) => !v)}
                                    >
                                        <Ionicons name="barcode" size={18} color="#fff" />
                                        <Text style={styles.mobileFloatingActionText} numberOfLines={1} ellipsizeMode="tail">{t('pos.scanner_btn', 'Scanner')}</Text>
                                    </TouchableOpacity>
                                )}
                                {!restaurantMode && (
                                    <TouchableOpacity
                                        style={[styles.mobileFloatingAction, { backgroundColor: gunMode ? '#0d9488' : colors.glass, borderWidth: 1, borderColor: gunMode ? '#14b8a6' : colors.divider }]}
                                        onPress={() => {
                                            if (gunMode) {
                                                setGunMode(false);
                                                setGunInput('');
                                            } else {
                                                openReaderSetupModal();
                                            }
                                        }}
                                    >
                                        <Ionicons name="hardware-chip-outline" size={18} color={gunMode ? '#fff' : colors.text} />
                                        <Text style={[styles.mobileFloatingActionText, { color: gunMode ? '#fff' : colors.text }]} numberOfLines={1} ellipsizeMode="tail">Lecteur</Text>
                                    </TouchableOpacity>
                                )}
                                <TouchableOpacity
                                    style={[styles.mobileFloatingAction, { backgroundColor: colors.secondary }]}
                                    onPress={startVoiceRecording}
                                >
                                    <Ionicons name="mic" size={18} color="#fff" />
                                    <Text style={styles.mobileFloatingActionText} numberOfLines={1} ellipsizeMode="tail">{t('pos.voice_btn', 'Vocal')}</Text>
                                </TouchableOpacity>
                            </View>
                            <View style={[styles.checkoutBar, { paddingBottom: Math.max(insets.bottom, Spacing.md) }]}>
                                {checkoutBar}
                            </View>
                        </View>
                    )}
                </LinearGradient>
            </KeyboardOverlay>


        {/* Modals */}



            <ChangeCalculatorModal
                visible={showCalculator}
                onClose={() => setShowCalculator(false)}
                totalAmount={restaurantMode ? Math.max(0, calculateGrandTotal() - paidAmount) : (taxMode === 'ht' && effectiveTaxEnabled ? total + calculateTaxAmount() : total)}
                onConfirm={(_received) => {
                    setShowCalculator(false);
                    void handleCheckout('cash');
                }}
            />

            {showReaderSetupModal && (
                <KeyboardAwareModal
                    visible={showReaderSetupModal}
                    onClose={() => setShowReaderSetupModal(false)}
                    backgroundColor={colors.bgMid}
                    borderColor={colors.glassBorder}
                    maxHeightRatio={0.85}
                >
                    <View style={styles.modalHeader}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
                            <Ionicons name="hardware-chip-outline" size={22} color="#10b981" />
                            <Text style={[styles.modalTitle, { flex: 1 }]} numberOfLines={2}>
                                Connecter un lecteur (Bluetooth / USB)
                            </Text>
                        </View>
                        <TouchableOpacity onPress={() => setShowReaderSetupModal(false)} hitSlop={8}>
                            <Ionicons name="close" size={24} color={colors.text} />
                        </TouchableOpacity>
                    </View>

                    <View style={{ gap: 12 }}>
                        <View style={{ padding: 12, borderRadius: BorderRadius.md, borderWidth: 1, borderColor: colors.glassBorder, backgroundColor: colors.background, gap: 10 }}>
                            <View style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-start' }}>
                                <Ionicons name="link-outline" size={18} color={colors.info} style={{ marginTop: 2 }} />
                                <Text style={{ flex: 1, color: colors.text, fontSize: 13, lineHeight: 19 }}>
                                    <Text style={{ fontWeight: '700' }}>En USB (OTG) : </Text>
                                    branchez le lecteur sur le téléphone, il est prêt immédiatement.
                                </Text>
                            </View>
                            <View style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-start' }}>
                                <Ionicons name="bluetooth-outline" size={18} color={colors.primary} style={{ marginTop: 2 }} />
                                <Text style={{ flex: 1, color: colors.text, fontSize: 13, lineHeight: 19 }}>
                                    <Text style={{ fontWeight: '700' }}>En Bluetooth : </Text>
                                    appairez le lecteur en mode clavier (HID) dans les réglages Bluetooth du téléphone.
                                </Text>
                            </View>
                            <TouchableOpacity
                                onPress={openBluetoothSettings}
                                style={{
                                    marginTop: 2,
                                    flexDirection: 'row',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    gap: 8,
                                    paddingVertical: 10,
                                    paddingHorizontal: 14,
                                    borderRadius: BorderRadius.md,
                                    borderWidth: 1,
                                    borderColor: colors.primary + '66',
                                    backgroundColor: colors.primary + '18',
                                }}
                            >
                                <Ionicons name="bluetooth-outline" size={18} color={colors.primary} />
                                <Text style={{ color: colors.primary, fontSize: 13, fontWeight: '700' }}>
                                    Ouvrir le Bluetooth du téléphone
                                </Text>
                            </TouchableOpacity>
                        </View>

                        <View style={{ padding: 12, borderRadius: BorderRadius.md, borderWidth: 1, borderColor: colors.glassBorder, backgroundColor: colors.background, gap: 8 }}>
                            <Text style={{ color: colors.textSecondary, fontSize: 12, fontWeight: '700' }}>
                                Tester votre lecteur
                            </Text>
                            <TextInput
                                value={readerTestInput}
                                onChangeText={setReaderTestInput}
                                autoFocus
                                blurOnSubmit={false}
                                showSoftInputOnFocus={false}
                                placeholder="Bipez un code-barres ici pour vérifier…"
                                placeholderTextColor={colors.textMuted}
                                onSubmitEditing={() => {
                                    const code = readerTestInput.trim();
                                    setReaderTestInput('');
                                    if (code) setReaderTestLastCode(code);
                                }}
                                style={{
                                    backgroundColor: colors.bgMid,
                                    borderRadius: BorderRadius.sm,
                                    borderWidth: 1,
                                    borderColor: readerTestLastCode ? '#10b981' : colors.divider,
                                    paddingHorizontal: 12,
                                    paddingVertical: 10,
                                    color: colors.text,
                                    fontSize: 13,
                                    fontWeight: '600',
                                }}
                            />
                            {readerTestLastCode && (
                                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 6, paddingHorizontal: 10, borderRadius: BorderRadius.sm, backgroundColor: '#10b98120', borderWidth: 1, borderColor: '#10b98166' }}>
                                    <Ionicons name="checkmark-circle" size={16} color="#10b981" />
                                    <Text style={{ color: '#10b981', fontSize: 12, fontWeight: '700', flex: 1 }} numberOfLines={1}>
                                        Lecteur détecté : {readerTestLastCode}
                                    </Text>
                                </View>
                            )}
                        </View>

                        <TouchableOpacity
                            style={[styles.createBtn, { backgroundColor: '#0d9488', marginTop: 4 }]}
                            onPress={() => {
                                setShowReaderSetupModal(false);
                                setGunMode(true);
                                setGunInput('');
                            }}
                        >
                            <Text style={styles.createBtnText}>Activer le mode lecteur</Text>
                        </TouchableOpacity>

                        <TouchableOpacity
                            onPress={() => {
                                setShowReaderSetupModal(false);
                                openPosScanner();
                            }}
                            style={{
                                flexDirection: 'row',
                                alignItems: 'center',
                                justifyContent: 'center',
                                gap: 8,
                                paddingVertical: 11,
                                paddingHorizontal: 14,
                                borderRadius: BorderRadius.md,
                                borderWidth: 1,
                                borderColor: colors.divider,
                                backgroundColor: colors.glass,
                            }}
                        >
                            <Ionicons name="camera-outline" size={18} color={colors.text} />
                            <Text style={{ color: colors.text, fontSize: 13, fontWeight: '700' }}>
                                Scanner avec la caméra à la place
                            </Text>
                        </TouchableOpacity>
                    </View>
                </KeyboardAwareModal>
            )}

            {showDiscountModal && selectedCartItem && (
                <LineDiscountModal
                    visible={showDiscountModal}
                    onClose={() => setShowDiscountModal(false)}
                    productName={selectedCartItem.product.name}
                    currentPrice={selectedCartItem.product.selling_price}
                    onApply={(type, value) => applyDiscount(selectedCartItem.cartKey, type, value)}
                />
            )}

            {showWeightedModal && <KeyboardAwareModal
                visible={showWeightedModal}
                onClose={closeWeightedModal}
                backgroundColor={colors.bgMid}
                borderColor={colors.glassBorder}
                maxHeightRatio={0.82}
            >
                        <View style={styles.modalHeader}>
                            <Text style={styles.modalTitle}>{t('pos_screen.quantite_a_vendre')}</Text>
                            <TouchableOpacity onPress={closeWeightedModal}>
                                <Ionicons name="close" size={24} color={colors.text} />
                            </TouchableOpacity>
                        </View>
                        {weightedDraftProduct && (
                            <>
                                <Text style={[styles.formLabel, { marginBottom: 4 }]}>{weightedDraftProduct.name}</Text>
                                <Text style={{ color: colors.textMuted, fontSize: 12, marginBottom: 12 }}>
                                    {t('pos_screen.prix')} {formatUserCurrency(weightedDraftProduct.selling_price, user)} / {formatMeasurementQuantity(1, weightedDraftProduct.pricing_unit || weightedDraftProduct.unit).split(' ')[1]} {t('pos_screen.stock')} {formatMeasurementQuantity(weightedDraftProduct.quantity, weightedDraftProduct.display_unit || weightedDraftProduct.unit)}
                                </Text>

                                <View style={styles.formGroup}>
                                    <Text style={styles.formLabel}>{t('pos_screen.quantite')}</Text>
                                    <TextInput
                                        style={styles.formInput}
                                        value={weightedQuantityInput}
                                        onChangeText={setWeightedQuantityInput}
                                        keyboardType={Platform.OS === 'ios' ? 'decimal-pad' : 'numeric'}
                                        placeholder="250"
                                    />
                                </View>

                                <View style={styles.formGroup}>
                                    <Text style={styles.formLabel}>{t('pos_screen.unite')}</Text>
                                    <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                                        {getAllowedSaleUnits(weightedDraftProduct).map(unit => (
                                            <TouchableOpacity
                                                key={unit}
                                                onPress={() => setWeightedUnit(unit)}
                                                style={{
                                                    paddingHorizontal: 12,
                                                    paddingVertical: 8,
                                                    backgroundColor: weightedUnit === unit ? colors.primary : colors.glass,
                                                    borderRadius: 20,
                                                    marginRight: 8,
                                                    borderWidth: 1,
                                                    borderColor: weightedUnit === unit ? colors.primary : colors.glassBorder,
                                                }}
                                            >
                                                <Text style={{ color: weightedUnit === unit ? '#fff' : colors.text, fontWeight: '600' }}>
                                                    {formatMeasurementQuantity(1, unit).split(' ')[1]}
                                                </Text>
                                            </TouchableOpacity>
                                        ))}
                                    </ScrollView>
                                </View>

                                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 16 }}>
                                    {getQuickMeasurementPresets(weightedDraftProduct).map(preset => (
                                        <TouchableOpacity
                                            key={`${preset.unit}_${preset.quantity}`}
                                            onPress={() => {
                                                setWeightedQuantityInput(String(preset.quantity));
                                                setWeightedUnit(preset.unit);
                                            }}
                                            style={{
                                                paddingHorizontal: 12,
                                                paddingVertical: 8,
                                                borderRadius: 16,
                                                backgroundColor: colors.primary + '15',
                                                borderWidth: 1,
                                                borderColor: colors.primary + '35',
                                            }}
                                        >
                                            <Text style={{ color: colors.primary, fontWeight: '700', fontSize: 12 }}>{preset.label}</Text>
                                        </TouchableOpacity>
                                    ))}
                                </View>

                                <Text style={{ color: colors.textMuted, fontSize: 12, marginBottom: 16 }}>
                                    {t('pos_screen.pas_conseille')} {formatMeasurementQuantity(getInputStep(weightedDraftProduct, weightedUnit), weightedUnit)}
                                </Text>

                                <TouchableOpacity 
                                    style={styles.createBtn} 
                                    onPress={() => {
                                        // Final safety check for decimal input
                                        const cleanVal = weightedQuantityInput.replace(',', '.');
                                        confirmWeightedSelection(); 
                                    }}
                                >
                                    <Text style={styles.createBtnText}>
                                        {weightedEditingCartKey ? t('pos.update_line') : t('pos.add_to_cart')}
                                    </Text>
                                </TouchableOpacity>
                            </>
                        )}
            </KeyboardAwareModal>}

            <DigitalReceiptModal
                visible={showReceiptModal}
                onClose={() => {
                    setShowReceiptModal(false);
                    setLastSale(null);
                }}
                sale={lastSale}
                store={currentStore}
                printerConfig={thermalPrinterConfig}
            />

            <TapToPayModal
                visible={showTapToPayModal}
                amount={
                    restaurantMode
                        ? Math.max(0, calculateGrandTotal() - paidAmount)
                        : (taxMode === 'ht' && effectiveTaxEnabled ? total + calculateTaxAmount() : total)
                }
                storeName={currentStore?.name || null}
                livemode={tapToPayStatus?.livemode ?? null}
                onClose={() => setShowTapToPayModal(false)}
                onSuccess={(payload: TapToPaySuccessPayload) => {
                    setShowTapToPayModal(false);
                    void processCheckout('card', undefined, { stripePaymentIntentId: payload.paymentIntentId });
                }}
            />

            <Modal
                visible={!!omIntent}
                transparent
                animationType="fade"
                onRequestClose={() => setOmIntent(null)}
            >
                <View style={styles.modalOverlay}>
                    <View style={[styles.modalContent, { paddingBottom: insets.bottom + 16, gap: 14 }]}>
                        <View style={styles.modalHeader}>
                            <Text style={styles.modalTitle}>
                                Orange Money · {omIntent ? `${omIntent.amount.toLocaleString()} ${omIntent.currency}` : ''}
                            </Text>
                            <TouchableOpacity onPress={() => setOmIntent(null)}>
                                <Ionicons name="close" size={24} color={colors.text} />
                            </TouchableOpacity>
                        </View>

                        <View style={{ backgroundColor: '#fff', borderRadius: 16, padding: 16, alignItems: 'center', gap: 8 }}>
                            {omIntent?.qr_code ? (
                                <Image
                                    source={{ uri: `data:image/png;base64,${omIntent.qr_code}` }}
                                    style={{ width: 210, height: 210 }}
                                    resizeMode="contain"
                                />
                            ) : (
                                <Text style={{ color: '#64748b' }}>QR Code indisponible</Text>
                            )}
                            {omIntent?.merchant_code && (
                                <Text style={{ color: '#334155', fontSize: 12, fontWeight: '600' }}>
                                    Code marchand : {omIntent.merchant_code}
                                </Text>
                            )}
                        </View>

                        <Text style={{ color: colors.textMuted, fontSize: 12, textAlign: 'center' }}>
                            {omIntent?.status === 'pending'
                                ? 'Faites scanner ce QR code par le client. La vente sera validée automatiquement.'
                                : `Statut : ${omIntent?.status || ''}`}
                        </Text>

                        {(omIntent?.deep_links?.MAXIT || omIntent?.deep_link) && (
                            <TouchableOpacity
                                style={[styles.payButton, { backgroundColor: '#FF7900', flex: undefined }]}
                                onPress={() => {
                                    const url = omIntent.deep_links?.MAXIT || omIntent.deep_link;
                                    if (url) void Linking.openURL(url);
                                }}
                            >
                                <Ionicons name="open-outline" size={18} color="#fff" />
                                <Text style={styles.payButtonText}>Ouvrir Max It / Orange Money</Text>
                            </TouchableOpacity>
                        )}

                        {omIntent?.environment === 'sandbox' && omIntent?.status === 'pending' && (
                            <TouchableOpacity
                                style={[styles.payButton, { backgroundColor: '#d97706', flex: undefined }, omSimulating && { opacity: 0.5 }]}
                                onPress={() => void handleSimulateOrangeMoneyQr()}
                                disabled={omSimulating}
                            >
                                <Text style={styles.payButtonText}>
                                    {omSimulating ? 'Simulation en cours...' : 'Simuler encaissement (Sandbox)'}
                                </Text>
                            </TouchableOpacity>
                        )}
                    </View>
                </View>
            </Modal>

            <Modal
                visible={!!waveIntent}
                transparent
                animationType="fade"
                onRequestClose={() => { wavePendingPartialRef.current = null; setWaveIntent(null); }}
            >
                <View style={styles.modalOverlay}>
                    <View style={[styles.modalContent, { paddingBottom: insets.bottom + 16, gap: 14 }]}>
                        <View style={styles.modalHeader}>
                            <Text style={styles.modalTitle}>
                                Wave · {waveIntent ? `${waveIntent.amount.toLocaleString()} ${waveIntent.currency}` : ''}
                            </Text>
                            <TouchableOpacity onPress={() => { wavePendingPartialRef.current = null; setWaveIntent(null); }}>
                                <Ionicons name="close" size={24} color={colors.text} />
                            </TouchableOpacity>
                        </View>

                        <View style={{ backgroundColor: '#fff', borderRadius: 16, padding: 16, alignItems: 'center', gap: 8 }}>
                            {waveIntent?.qr_code || waveIntent?.deep_link ? (
                                <QRCode value={(waveIntent.qr_code || waveIntent.deep_link) as string} size={210} />
                            ) : (
                                <Text style={{ color: '#64748b' }}>QR Code indisponible</Text>
                            )}
                            <Text style={{ color: '#334155', fontSize: 12, fontWeight: '600' }}>
                                Montant déjà rempli dans Wave
                            </Text>
                        </View>

                        <Text style={{ color: colors.textMuted, fontSize: 12, textAlign: 'center' }}>
                            {waveIntent?.status === 'pending'
                                ? 'Faites scanner ce QR code par le client. La vente sera validée automatiquement.'
                                : waveIntent?.status === 'expired'
                                    ? 'Ce QR code a expiré. Fermez puis relancez le paiement Wave.'
                                    : `Statut : ${waveIntent?.status || ''}`}
                            {waveIntent?.expires_at && waveIntent.status === 'pending'
                                ? ` Expire à ${new Date(waveIntent.expires_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.`
                                : ''}
                        </Text>

                        {(waveIntent?.deep_link || waveIntent?.qr_code) && waveIntent?.status === 'pending' && (
                            <TouchableOpacity
                                style={[styles.payButton, { backgroundColor: '#1DC3FF', flex: undefined }]}
                                onPress={() => {
                                    const url = waveIntent.deep_link || waveIntent.qr_code;
                                    if (url) void Linking.openURL(url);
                                }}
                            >
                                <Ionicons name="open-outline" size={18} color="#06202E" />
                                <Text style={[styles.payButtonText, { color: '#06202E' }]}>Ouvrir Wave</Text>
                            </TouchableOpacity>
                        )}
                    </View>
                </View>
            </Modal>

            <BarcodeScanner
                visible={isScannerVisible}
                onClose={() => setIsScannerVisible(false)}
                continuous={continuousScan}
                onToggleContinuous={() => setContinuousScan(!continuousScan)}
                onScanned={handleBarcodeScanned}
            />

            {/* Voice to Cart Modal */}
            {showVoiceModal && (
                <Modal visible={showVoiceModal} animationType="slide" transparent onRequestClose={() => { if (!isVoiceProcessing) setShowVoiceModal(false); }}>
                    <KeyboardOverlay style={styles.modalOverlay}>
                        <View style={[styles.modalContent, { paddingBottom: insets.bottom + 16 }]}>
                            <View style={styles.modalHeader}>
                                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                                    <Ionicons name="mic" size={20} color={colors.primary} />
                                    <Text style={styles.modalTitle}>{t('pos_screen.caisse_vocale')}</Text>
                                </View>
                                <TouchableOpacity onPress={() => { if (!isVoiceProcessing) { setShowVoiceModal(false); setVoiceAttempted(false); setVoiceItems([]); setVoiceSuggestions([]); setVoiceChoices({}); } }}>
                                    <Ionicons name="close" size={24} color={colors.text} />
                                </TouchableOpacity>
                            </View>

                            {/* Recording state */}
                            {isVoiceRecording && (
                                <View style={{ alignItems: 'center', paddingVertical: 32 }}>
                                    <View style={{ width: 72, height: 72, borderRadius: 36, backgroundColor: '#ef444420', borderWidth: 2, borderColor: colors.danger, alignItems: 'center', justifyContent: 'center', marginBottom: 16 }}>
                                        <Ionicons name="mic" size={36} color={colors.danger} />
                                    </View>
                                    <Text style={{ fontSize: 15, fontWeight: '700', color: colors.text, marginBottom: 6 }}>{t('pos_screen.parlez_maintenant')}</Text>
                                    <Text style={{ fontSize: 12, color: colors.textMuted, textAlign: 'center', marginBottom: 20 }}>{t('pos_screen.exemple_2_coca_1_pain_trois')}</Text>
                                    <TouchableOpacity
                                        onPress={stopVoiceRecording}
                                        style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 24, paddingVertical: 12, backgroundColor: '#ef444420', borderRadius: 14, borderWidth: 1.5, borderColor: colors.danger }}
                                    >
                                        <Ionicons name="stop" size={18} color={colors.danger} />
                                        <Text style={{ fontSize: 14, fontWeight: '800', color: colors.danger }}>{t('pos_screen.arreter_l_enregistrement')}</Text>
                                    </TouchableOpacity>
                                </View>
                            )}

                            {/* Processing state */}
                            {isVoiceProcessing && (
                                <View style={{ alignItems: 'center', paddingVertical: 32 }}>
                                    <ActivityIndicator size="large" color={colors.primary} style={{ marginBottom: 16 }} />
                                    <Text style={{ fontSize: 14, fontWeight: '600', color: colors.textSecondary }}>{t('pos_screen.reconnaissance_en_cours')}</Text>
                                </View>
                            )}

                            {/* Results */}
                            {!isVoiceRecording && !isVoiceProcessing && (voiceAttempted || voiceTranscription !== '' || voiceItems.length > 0 || voiceSuggestions.length > 0) && (
                                <ScrollView style={{ maxHeight: 460 }} contentContainerStyle={{ paddingHorizontal: 4, paddingBottom: 4 }} keyboardShouldPersistTaps="handled">
                                    {voiceTranscription !== '' && (
                                        <View style={{ backgroundColor: colors.glass, borderRadius: 12, padding: 12, marginBottom: 16 }}>
                                            <Text style={{ fontSize: 10, fontWeight: '800', color: colors.textMuted, textTransform: 'uppercase', marginBottom: 4 }}>{t('pos_screen.vous_avez_dit')}</Text>
                                            <Text style={{ fontSize: 13, color: colors.text, fontStyle: 'italic' }}>"{voiceTranscription}"</Text>
                                        </View>
                                    )}

                                    {voiceItems.length > 0 || voiceSuggestions.length > 0 ? (
                                        <>
                                            {voiceItems.length > 0 && (
                                            <>
                                            <Text style={{ fontSize: 11, fontWeight: '800', color: colors.textMuted, textTransform: 'uppercase', marginBottom: 10 }}>
                                                {t('pos_screen.recognized_count', { count: voiceItems.length })}
                                            </Text>
                                            {voiceItems.map((item, i) => (
                                                <View key={i} style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.divider }}>
                                                    <View style={{ flex: 1 }}>
                                                        <Text style={{ fontSize: 14, fontWeight: '700', color: colors.text }} numberOfLines={1}>{item.name}</Text>
                                                        <Text style={{ fontSize: 11, color: colors.textMuted }} numberOfLines={1}>{formatCurrency(item.unit_price)} · {t('common.stock', 'stock')} : {item.stock_available}</Text>
                                                    </View>
                                                    <View style={{ backgroundColor: colors.primary + '20', borderRadius: 8, paddingHorizontal: 10, paddingVertical: 4 }}>
                                                        <Text style={{ fontSize: 14, fontWeight: '900', color: colors.primary }}>×{item.quantity}</Text>
                                                    </View>
                                                </View>
                                            ))}
                                            </>
                                            )}
                                            {voiceSuggestions.map((group, groupIndex) => (
                                                <View key={`suggestion-${groupIndex}`} style={{ marginTop: voiceItems.length > 0 || groupIndex > 0 ? 18 : 0 }}>
                                                    <Text style={{ fontSize: 13, fontWeight: '800', color: colors.text, marginBottom: 2 }}>
                                                        {t('pos.voice_choose_title', 'Pour « {{said}} », quel produit ?', { said: group.said })}
                                                    </Text>
                                                    <Text style={{ fontSize: 11, color: colors.textMuted, marginBottom: 8 }}>
                                                        {t('pos.voice_choose_hint', 'Touchez le bon produit pour l’ajouter.')}
                                                    </Text>
                                                    {(group.options || []).map((option: any) => {
                                                        const selected = voiceChoices[groupIndex] === option.product_id;
                                                        return (
                                                            <TouchableOpacity
                                                                key={option.product_id}
                                                                onPress={() => setVoiceChoices((prev) => {
                                                                    const next = { ...prev };
                                                                    if (selected) delete next[groupIndex];
                                                                    else next[groupIndex] = option.product_id;
                                                                    return next;
                                                                })}
                                                                style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, paddingHorizontal: 12, marginBottom: 8, borderRadius: 12, borderWidth: 1, borderColor: selected ? colors.primary : colors.divider, backgroundColor: selected ? colors.primary + '20' : 'transparent' }}
                                                            >
                                                                <Ionicons name={selected ? 'checkmark-circle' : 'ellipse-outline'} size={20} color={selected ? colors.primary : colors.textMuted} />
                                                                <View style={{ flex: 1 }}>
                                                                    <Text style={{ fontSize: 14, fontWeight: '700', color: colors.text }} numberOfLines={2}>{option.name}</Text>
                                                                    <Text style={{ fontSize: 11, color: colors.textMuted }} numberOfLines={1}>{formatCurrency(option.unit_price)} · {t('common.stock', 'stock')} : {option.stock_available}</Text>
                                                                </View>
                                                                <Text style={{ fontSize: 14, fontWeight: '900', color: selected ? colors.primary : colors.textMuted }}>×{option.quantity}</Text>
                                                            </TouchableOpacity>
                                                        );
                                                    })}
                                                </View>
                                            ))}
                                            <TouchableOpacity
                                                onPress={addVoiceItemsToCart}
                                                disabled={voiceItems.length === 0 && Object.keys(voiceChoices).length === 0}
                                                style={{ marginTop: 20, backgroundColor: colors.primary, borderRadius: 14, paddingVertical: 14, alignItems: 'center', opacity: voiceItems.length === 0 && Object.keys(voiceChoices).length === 0 ? 0.4 : 1 }}
                                            >
                                                <Text style={{ fontSize: 15, fontWeight: '900', color: '#fff' }}>{t('pos_screen.ajouter_au_panier')}</Text>
                                            </TouchableOpacity>
                                        </>
                                    ) : (
                                        <View style={{ alignItems: 'center', paddingVertical: 20 }}>
                                            <Ionicons name="search-outline" size={36} color={colors.textMuted} style={{ marginBottom: 10 }} />
                                            <Text style={{ fontSize: 13, color: colors.textMuted, textAlign: 'center' }}>{t('pos_screen.aucun_produit_reconnu_dans_votre_catalogue')}</Text>
                                            <Text style={{ fontSize: 11, color: colors.textMuted, textAlign: 'center', marginTop: 6 }}>{t('pos_screen.dites_le_nom_du_produit_tel')}</Text>
                                            <TouchableOpacity onPress={startVoiceRecording} style={{ marginTop: 16, flexDirection: 'row', gap: 6, alignItems: 'center' }}>
                                                <Ionicons name="mic-outline" size={16} color={colors.primary} />
                                                <Text style={{ fontSize: 13, fontWeight: '700', color: colors.primary }}>{t('pos_screen.reessayer')}</Text>
                                            </TouchableOpacity>
                                        </View>
                                    )}
                                </ScrollView>
                            )}

                            {/* Initial state — not yet recording */}
                            {!isVoiceRecording && !isVoiceProcessing && !voiceAttempted && voiceTranscription === '' && voiceItems.length === 0 && voiceSuggestions.length === 0 && (
                                <View style={{ alignItems: 'center', paddingVertical: 32 }}>
                                    <View style={{ width: 72, height: 72, borderRadius: 36, backgroundColor: colors.primary + '20', borderWidth: 2, borderColor: colors.primary, alignItems: 'center', justifyContent: 'center', marginBottom: 16 }}>
                                        <Ionicons name="mic-outline" size={36} color={colors.primary} />
                                    </View>
                                    <Text style={{ fontSize: 15, fontWeight: '700', color: colors.text, marginBottom: 6 }}>{t('pos_screen.caisse_vocale')}</Text>
                                    <Text style={{ fontSize: 12, color: colors.textMuted, textAlign: 'center', marginBottom: 20, paddingHorizontal: 20 }}>
                                        {t('pos_screen.dictez_vos_produits_et_quantites_ex')}
                                    </Text>
                                    <TouchableOpacity
                                        onPress={startVoiceRecording}
                                        style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 24, paddingVertical: 12, backgroundColor: colors.primary, borderRadius: 14 }}
                                    >
                                        <Ionicons name="mic" size={18} color="#fff" />
                                        <Text style={{ fontSize: 14, fontWeight: '800', color: '#fff' }}>{t('pos_screen.commencer_l_enregistrement')}</Text>
                                    </TouchableOpacity>
                                </View>
                            )}
                        </View>
                    </KeyboardOverlay>
                </Modal>
            )}

            {showCustomerModal && <KeyboardAwareModal
                visible={showCustomerModal}
                onClose={() => setShowCustomerModal(false)}
                backgroundColor={colors.bgMid}
                borderColor={colors.glassBorder}
                maxHeightRatio={0.72}
                guideHost="customerForm"
            >
                        <View style={styles.modalHeader}>
                            <Text style={styles.modalTitle}>{t('pos.new_customer_title')}</Text>
                            <TouchableOpacity onPress={() => setShowCustomerModal(false)}>
                                <Ionicons name="close" size={24} color={colors.text} />
                            </TouchableOpacity>
                        </View>
                        <View style={styles.formGroup}>
                            <Text style={styles.formLabel}>{t('pos.customer_name_label')}</Text>
                            <GuideTarget id="customer.name" value={newCustomerName}>
                                <TextInput
                                    style={[styles.formInput, styles.customerFormInput]}
                                    value={newCustomerName}
                                    onChangeText={setNewCustomerName}
                                    placeholder={t('pos.customer_name_placeholder')}
                                    placeholderTextColor="#6B7280"
                                />
                            </GuideTarget>
                        </View>
                        <View style={styles.formGroup}>
                            <Text style={styles.formLabel}>{t('pos.customer_phone_label')}</Text>
                            <TextInput
                                style={[styles.formInput, styles.customerFormInput]}
                                value={newCustomerPhone}
                                onChangeText={setNewCustomerPhone}
                                placeholder={t('pos.customer_phone_placeholder')}
                                placeholderTextColor="#6B7280"
                                keyboardType="phone-pad"
                            />
                        </View>
                        <GuideTarget id="customer.save">
                            <TouchableOpacity style={styles.createBtn} onPress={handleCreateCustomer} disabled={createCustomerLoading}>
                                {createCustomerLoading ? <ActivityIndicator color="#fff" /> : <Text style={styles.createBtnText}>{t('pos.create_customer_btn')}</Text>}
                            </TouchableOpacity>
                        </GuideTarget>
            </KeyboardAwareModal>}

            {showCustomerPickerModal && <KeyboardAwareModal
                visible={showCustomerPickerModal}
                onClose={() => setShowCustomerPickerModal(false)}
                backgroundColor={colors.bgMid}
                borderColor={colors.glassBorder}
                maxHeightRatio={0.78}
            >
                        <View style={styles.modalHeader}>
                            <Text style={styles.modalTitle}>{t('pos.associate_customer', 'Associer un client')}</Text>
                            <TouchableOpacity onPress={() => setShowCustomerPickerModal(false)}>
                                <Ionicons name="close" size={24} color={colors.text} />
                            </TouchableOpacity>
                        </View>
                        <View style={styles.customerPickerHeader}>
                            <Ionicons name="search-outline" size={16} color={colors.textMuted} />
                            <TextInput
                                style={styles.customerPickerSearchInput}
                                placeholder={t('pos.search_customer')}
                                placeholderTextColor={colors.textMuted}
                                value={customerSearch}
                                onChangeText={setCustomerSearch}
                            />
                        </View>
                        <ScrollView style={styles.customerPickerList} keyboardShouldPersistTaps="handled">
                            <TouchableOpacity
                                style={[styles.customerPickerRow, !selectedCustomer && styles.customerPickerRowActive]}
                                onPress={() => {
                                    updateActiveSession(s => ({ ...s, selectedCustomer: null }));
                                    setShowCustomerPickerModal(false);
                                }}
                            >
                                <View style={styles.customerPickerIdentity}>
                                    <Ionicons name="person-outline" size={16} color={!selectedCustomer ? colors.primary : colors.textMuted} />
                                    <Text style={[styles.customerPickerName, !selectedCustomer && styles.customerPickerNameActive]}>
                                        {t('pos.anonymous_customer')}
                                    </Text>
                                </View>
                                {!selectedCustomer ? <Ionicons name="checkmark-circle" size={18} color={colors.primary} /> : null}
                            </TouchableOpacity>
                            {shownCustomers.map(customer => {
                                const isSelected = selectedCustomer?.customer_id === customer.customer_id;
                                return (
                                    <TouchableOpacity
                                        key={customer.customer_id}
                                        style={[styles.customerPickerRow, isSelected && styles.customerPickerRowActive]}
                                        onPress={() => {
                                            updateActiveSession(s => ({ ...s, selectedCustomer: customer }));
                                            setShowCustomerPickerModal(false);
                                        }}
                                    >
                                        <View style={styles.customerPickerIdentity}>
                                            <Ionicons name="person-circle-outline" size={18} color={isSelected ? colors.primary : colors.textMuted} />
                                            <View style={styles.customerPickerTextBlock}>
                                                <Text style={[styles.customerPickerName, isSelected && styles.customerPickerNameActive]} numberOfLines={1}>
                                                    {customer.name}
                                                </Text>
                                                {customer.phone ? (
                                                    <Text style={styles.customerPickerMeta} numberOfLines={1}>
                                                        {customer.phone}
                                                    </Text>
                                                ) : null}
                                            </View>
                                        </View>
                                        {isSelected ? <Ionicons name="checkmark-circle" size={18} color={colors.primary} /> : null}
                                    </TouchableOpacity>
                                );
                            })}
                            {hiddenCustomerCount > 0 ? (
                                <Text style={[styles.customerPickerEmptyText, { textAlign: 'center', paddingVertical: Spacing.md }]}>
                                    {t('pos.more_customers_hint', { count: hiddenCustomerCount, defaultValue: `Encore ${hiddenCustomerCount} clients : tapez un nom ou un numéro pour les trouver.` })}
                                </Text>
                            ) : null}
                            {filteredCustomers.length === 0 ? (
                                <View style={styles.customerPickerEmpty}>
                                    <Ionicons name="people-outline" size={24} color={colors.textMuted} />
                                    <Text style={styles.customerPickerEmptyText}>{t('crm.no_customer_found')}</Text>
                                </View>
                            ) : null}
                        </ScrollView>
            </KeyboardAwareModal>}

            {showTableModal && <Modal visible={showTableModal} animationType="slide" transparent>
                <KeyboardOverlay style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' }}>
                    <View style={{ backgroundColor: colors.card, borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 20, maxHeight: '60%' }}>
                        <Text style={{ fontSize: 18, fontWeight: 'bold', color: colors.text, marginBottom: 16 }}>{t('pos.select_table')}</Text>
                        <FlatList
                            data={[{ table_id: '', name: t('pos.no_table'), capacity: 0, status: 'free' }, ...tableList]}
                            keyExtractor={item => item.table_id || 'none'}
                            renderItem={({ item }) => (
                                <TouchableOpacity
                                    style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 14, borderRadius: 12, borderWidth: 1, borderColor: selectedTable?.table_id === item.table_id ? colors.primary : colors.divider, backgroundColor: selectedTable?.table_id === item.table_id ? colors.primary + '15' : 'transparent', marginBottom: 6 }}
                                    onPress={() => { handleTableSelect(item.table_id ? item : null); }}
                                >
                                    <Text style={{ color: colors.text, fontWeight: '600', flex: 1 }} numberOfLines={1}>{item.name}</Text>
                                    {item.capacity > 0 && <Text style={{ color: colors.textMuted, fontSize: 12 }}>{item.capacity} {t('pos_screen.pers')}</Text>}
                                </TouchableOpacity>
                            )}
                        />
                        <TouchableOpacity onPress={() => setShowTableModal(false)} style={{ padding: 14, borderRadius: 12, backgroundColor: colors.divider, alignItems: 'center', marginTop: 8 }}>
                            <Text style={{ color: colors.text, fontWeight: '600' }}>{t('pos.cancel_action')}</Text>
                        </TouchableOpacity>
                    </View>
                </KeyboardOverlay>
            </Modal>}

            {variantPickerProduct && (
                <Modal visible transparent animationType="slide" onRequestClose={() => setVariantPickerProduct(null)}>
                    <KeyboardOverlay style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' }}>
                        <View style={{ backgroundColor: colors.card, borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 20, maxHeight: '75%' }}>
                            <Text style={{ fontSize: 18, fontWeight: 'bold', color: colors.text }}>
                                {variantPickerProduct.name}
                            </Text>
                            <Text style={{ fontSize: 12, color: colors.textMuted, marginBottom: 14 }}>
                                {t('pos.choose_variant', 'Choisissez la variante vendue.')}
                            </Text>
                            <FlatList
                                data={activeVariants(variantPickerProduct)}
                                keyExtractor={(variant) => variant.variant_id || variant.name}
                                renderItem={({ item: variant }) => {
                                    const stock = Number(variant.quantity || 0);
                                    const disabled = requiresFinishedStock(variantPickerProduct) && stock <= 0;
                                    const inCartQty = cart
                                        .filter((item) => item.variant_id === variant.variant_id && !item.persisted)
                                        .reduce((sum, item) => sum + (item.quantity || 0), 0);
                                    return (
                                        <TouchableOpacity
                                            disabled={disabled}
                                            style={{
                                                flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
                                                padding: 14, borderRadius: 12, borderWidth: 1, borderColor: colors.divider,
                                                marginBottom: 8, opacity: disabled ? 0.4 : 1,
                                            }}
                                            onPress={() => {
                                                addToCart(variantPickerProduct, variant);
                                                setVariantPickerProduct(null);
                                            }}
                                        >
                                            <View style={{ flex: 1 }}>
                                                <Text style={{ color: colors.text, fontWeight: '700' }}>{variant.name}</Text>
                                                <Text style={{ color: colors.textMuted, fontSize: 12 }}>
                                                    {disabled
                                                        ? t('pos.variant_out_of_stock', 'Rupture de stock')
                                                        : t('pos.variant_stock', '{{count}} en stock', { count: stock })}
                                                    {inCartQty > 0 ? ` · ${t('pos_screen.in_cart', { qty: inCartQty })}` : ''}
                                                </Text>
                                            </View>
                                            <Text style={{ color: colors.primary, fontWeight: '800' }}>
                                                {formatUserCurrency(variantSellingPrice(variantPickerProduct, variant), user)}
                                            </Text>
                                        </TouchableOpacity>
                                    );
                                }}
                            />
                            <TouchableOpacity
                                onPress={() => setVariantPickerProduct(null)}
                                style={{ padding: 14, borderRadius: 12, backgroundColor: colors.divider, alignItems: 'center', marginTop: 8 }}
                            >
                                <Text style={{ color: colors.text, fontWeight: '600' }}>{t('common.cancel', 'Annuler')}</Text>
                            </TouchableOpacity>
                        </View>
                    </KeyboardOverlay>
                </Modal>
            )}

            <DishCustomizationModal
                visible={Boolean(customizingProduct)}
                product={customizingProduct}
                allProducts={productList}
                onClose={() => setCustomizingProduct(null)}
                onConfirm={confirmCustomizedProduct}
            />

            <StaffPinSwitchModal
                visible={showPinSwitchModal}
                onClose={() => setShowPinSwitchModal(false)}
                onSwitched={(opName) => Alert.alert('Opérateur actif', `Connecté en tant que ${opName}.`)}
            />

            <SplitBillModal
                visible={showSplitBillModal}
                totalAmount={restaurantMode ? calculateGrandTotal() : (taxMode === 'ht' && effectiveTaxEnabled ? total + calculateTaxAmount() : total)}
                paidAmount={paidAmount}
                covers={covers}
                cart={cart}
                loading={checkoutLoading}
                paymentOptions={{ ...paymentOptions, wave: { ...paymentOptions.wave, qr_available: paymentOptions.wave.qr_available ?? waveQrAllowed } }}
                onClose={() => setShowSplitBillModal(false)}
                onConfirm={(payments) => {
                    if (restaurantMode) void handlePartialPayments(payments);
                    else void processCheckout(payments[0]?.method || 'cash', payments);
                }}
                onOrangeMoneyQr={(payments) => {
                    omPendingPartialRef.current = payments;
                    setShowSplitBillModal(false);
                    void handleOpenOrangeMoneyQr(payments.reduce((sum, payment) => sum + payment.amount, 0));
                }}
                onWaveQr={(payments) => {
                    wavePendingPartialRef.current = payments;
                    setShowSplitBillModal(false);
                    void handleOpenWaveQr(payments.reduce((sum, payment) => sum + payment.amount, 0));
                }}
            />

            {showOpenOrdersModal && (
                <Modal visible transparent animationType="slide" onRequestClose={() => setShowOpenOrdersModal(false)}>
                    <KeyboardOverlay style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' }}>
                        <View style={{ backgroundColor: colors.card, borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 20, maxHeight: '70%' }}>
                            <Text style={{ fontSize: 18, fontWeight: 'bold', color: colors.text, marginBottom: 12 }}>Commandes en cours</Text>
                            <FlatList
                                data={openOrdersList}
                                keyExtractor={(item) => item.sale_id}
                                renderItem={({ item }) => (
                                    <TouchableOpacity
                                        style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 14, borderRadius: 12, borderWidth: 1, borderColor: colors.divider, marginBottom: 8 }}
                                        onPress={() => {
                                            setShowOpenOrdersModal(false);
                                            const matchedTable = item.table_id ? tableList.find((tb) => tb.table_id === item.table_id) || null : null;
                                            setSelectedTable(matchedTable);
                                            hydrateCartFromOpenOrder(item);
                                        }}
                                    >
                                        <View style={{ flex: 1 }}>
                                            <Text style={{ color: colors.text, fontWeight: '700' }}>
                                                {item.daily_order_number ? `#${String(item.daily_order_number).padStart(2, '0')} · ` : ''}
                                                {item.table_name || (item.service_type === 'delivery' ? 'Livraison' : 'Comptoir / À emporter')}
                                            </Text>
                                            <Text style={{ color: colors.textMuted, fontSize: 12 }}>
                                                {(item.items || []).filter((i: any) => !i.voided).length} article(s)
                                                {Number(item.paid_amount || 0) > 0 ? ` · reste dû ${formatUserCurrency(Number(item.remaining_due ?? 0), user)}` : ''}
                                            </Text>
                                        </View>
                                        <Text style={{ color: colors.primary, fontWeight: '800' }}>
                                            {formatUserCurrency(item.total_amount || item.current_amount || 0, user)}
                                        </Text>
                                    </TouchableOpacity>
                                )}
                            />
                            <TouchableOpacity onPress={() => setShowOpenOrdersModal(false)} style={{ padding: 14, borderRadius: 12, backgroundColor: colors.divider, alignItems: 'center', marginTop: 8 }}>
                                <Text style={{ color: colors.text, fontWeight: '600' }}>Fermer</Text>
                            </TouchableOpacity>
                        </View>
                    </KeyboardOverlay>
                </Modal>
            )}

            {showPreBillModal && (
                <Modal visible transparent animationType="fade" onRequestClose={() => setShowPreBillModal(false)}>
                    <KeyboardOverlay style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'center', padding: 20 }}>
                        <View style={{ backgroundColor: colors.bgMid, borderRadius: 20, padding: 20, gap: 10, borderWidth: 1, borderColor: colors.glassBorder }}>
                            <Text style={{ fontSize: 18, fontWeight: '800', color: colors.text }}>
                                Addition · {selectedTable?.name || 'Comptoir'}
                            </Text>
                            <ScrollView style={{ maxHeight: 280 }}>
                                {cart.map((item) => (
                                    <View key={item.cartKey} style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: colors.divider }}>
                                        <Text style={{ color: colors.text, flex: 1 }} numberOfLines={1}>
                                            {item.quantity} × {item.product.name}{item.variant_name ? ` — ${item.variant_name}` : ''}
                                        </Text>
                                        <Text style={{ color: colors.text, fontWeight: '700' }}>
                                            {formatUserCurrency(item.product.selling_price * item.quantity, user)}
                                        </Text>
                                    </View>
                                ))}
                            </ScrollView>
                            <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingTop: 6 }}>
                                <Text style={{ color: colors.text, fontWeight: '800', fontSize: 16 }}>
                                    {paidAmount > 0 ? `Reste dû (déjà encaissé ${formatUserCurrency(paidAmount, user)})` : 'Total à régler'}
                                </Text>
                                <Text style={{ color: colors.primary, fontWeight: '900', fontSize: 18 }}>
                                    {formatUserCurrency(Math.max(0, calculateGrandTotal() - paidAmount), user)}
                                </Text>
                            </View>
                            <View style={{ flexDirection: 'row', gap: 10, marginTop: 6 }}>
                                <TouchableOpacity onPress={() => setShowPreBillModal(false)} style={{ flex: 1, padding: 12, borderRadius: 12, backgroundColor: colors.divider, alignItems: 'center' }}>
                                    <Text style={{ color: colors.text, fontWeight: '700' }}>Fermer</Text>
                                </TouchableOpacity>
                                <TouchableOpacity
                                    onPress={() => { setShowPreBillModal(false); setShowSplitBillModal(true); }}
                                    style={{ flex: 1, padding: 12, borderRadius: 12, backgroundColor: colors.primary, alignItems: 'center' }}
                                >
                                    <Text style={{ color: '#fff', fontWeight: '800' }}>Partager</Text>
                                </TouchableOpacity>
                            </View>
                        </View>
                    </KeyboardOverlay>
                </Modal>
            )}

            {voidTargetItem && (
                <Modal visible transparent animationType="fade" onRequestClose={() => setVoidTargetItem(null)}>
                    <KeyboardOverlay style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'center', padding: 20 }}>
                        <View style={{ backgroundColor: colors.bgMid, borderRadius: 20, padding: 20, gap: 12, borderWidth: 1, borderColor: colors.glassBorder }}>
                            <Text style={{ fontSize: 17, fontWeight: '800', color: colors.text }}>
                                Annuler « {voidTargetItem.product.name} »
                            </Text>
                            <Text style={{ color: colors.textSecondary, fontSize: 13 }}>
                                Cette ligne a déjà été envoyée en cuisine. Indiquez le motif de l’annulation :
                            </Text>
                            <TextInput
                                value={voidReason}
                                onChangeText={setVoidReason}
                                placeholder="Ex. : erreur de saisie, rupture en cuisine..."
                                placeholderTextColor={colors.textMuted}
                                style={{ borderWidth: 1, borderColor: colors.divider, borderRadius: 12, padding: 12, color: colors.text, backgroundColor: colors.inputBg }}
                            />
                            {restaurantSettings?.require_manager_pin_for_void
                              && !isOrgAdmin
                              && !hasPermission('staff', 'write')
                              && user?.staff_role_preset !== 'manager' && (
                                <TextInput
                                    value={voidManagerPin}
                                    onChangeText={(txt) => setVoidManagerPin(txt.replace(/\D/g, '').slice(0, 6))}
                                    placeholder="Code PIN gérant / propriétaire (4 à 6 chiffres)"
                                    placeholderTextColor={colors.textMuted}
                                    keyboardType="number-pad"
                                    secureTextEntry
                                    maxLength={6}
                                    style={{ borderWidth: 1, borderColor: colors.warning, borderRadius: 12, padding: 12, color: colors.text, backgroundColor: colors.inputBg }}
                                />
                            )}
                            <View style={{ flexDirection: 'row', gap: 10 }}>
                                <TouchableOpacity onPress={() => { setVoidTargetItem(null); setVoidManagerPin(''); }} style={{ flex: 1, padding: 12, borderRadius: 12, backgroundColor: colors.divider, alignItems: 'center' }}>
                                    <Text style={{ color: colors.text, fontWeight: '700' }}>Retour</Text>
                                </TouchableOpacity>
                                <TouchableOpacity
                                    onPress={async () => {
                                        if (!openOrderId || typeof voidTargetItem.item_index !== 'number') return;
                                        try {
                                            const updated = await restaurantOrders.voidItem(
                                                openOrderId,
                                                voidTargetItem.item_index,
                                                voidReason.trim() || 'Annulé en salle',
                                                voidManagerPin.trim() || undefined,
                                            );
                                            setVoidTargetItem(null);
                                            setVoidManagerPin('');
                                            hydrateCartFromOpenOrder(updated);
                                            void loadOpenOrders();
                                            if (selectedTable) void loadTables(true);
                                        } catch (err: any) {
                                            Alert.alert(t('common.error'), err?.message || 'Impossible d’annuler cette ligne.');
                                        }
                                    }}
                                    style={{ flex: 1, padding: 12, borderRadius: 12, backgroundColor: colors.danger, alignItems: 'center' }}
                                >
                                    <Text style={{ color: '#fff', fontWeight: '800' }}>Confirmer l’annulation</Text>
                                </TouchableOpacity>
                            </View>
                        </View>
                    </KeyboardOverlay>
                </Modal>
            )}
        </>
    );
}

const getStyles = (colors: any, glassStyle: any, isMobile: boolean = true, screenWidth: number = 375, isCompactPOS: boolean = false) => StyleSheet.create({
    container: { flex: 1 },
    checkoutNotice: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: Spacing.sm,
        paddingHorizontal: Spacing.md,
        paddingBottom: Spacing.sm,
    },
    checkoutNoticeText: {
        flex: 1,
        color: colors.textSecondary,
        fontSize: FontSize.sm,
    },
    content: {
        flex: 1,
        flexDirection: isMobile ? 'column' : 'row',
        padding: isCompactPOS ? 6 : Spacing.sm,
    },

    // Session Tabs Styles
    tabsContainer: {
        height: isCompactPOS ? 42 : 50,
        marginBottom: isCompactPOS ? 4 : Spacing.sm,
    },
    sessionScroll: {
        flexGrow: 0,
    },
    sessionTab: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: isCompactPOS ? 12 : Spacing.md,
        paddingVertical: isCompactPOS ? 6 : 8,
        borderRadius: BorderRadius.full,
        backgroundColor: colors.bgLight,
        marginRight: 8,
        borderWidth: 1,
        borderColor: colors.divider,
    },
    activeSessionTab: {
        backgroundColor: colors.primary,
        borderColor: colors.primary,
    },
    sessionTabText: {
        fontSize: isCompactPOS ? 11 : 12,
        fontWeight: '600',
        color: colors.textMuted,
    },
    activeSessionTabText: {
        color: '#fff',
    },
    addSessionBtn: {
        width: isCompactPOS ? 34 : 36,
        height: isCompactPOS ? 34 : 36,
        borderRadius: isCompactPOS ? 17 : 18,
        backgroundColor: colors.bgLight,
        justifyContent: 'center',
        alignItems: 'center',
        borderWidth: 1,
        borderColor: colors.divider,
    },

    leftPanel: {
        flex: isMobile ? undefined : 2,
        height: isMobile ? '100%' : undefined,
        marginRight: isMobile ? 0 : Spacing.md,
        borderRadius: BorderRadius.lg,
        overflow: 'hidden',
    },
    mobileProductPanel: {
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        zIndex: 100,
        backgroundColor: colors.bgDark,
        padding: Spacing.md,
    },
    closePanelBtn: {
        padding: 4,
    },
    mobileAddBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        backgroundColor: colors.primary + '15',
        paddingHorizontal: 8,
        paddingVertical: 4,
        borderRadius: BorderRadius.sm,
    },
    mobileScanBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        backgroundColor: colors.info + '18',
        paddingHorizontal: 8,
        paddingVertical: 4,
        borderRadius: BorderRadius.sm,
    },
    mobileQuickActions: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
    },
    mobileFloatingActions: {
        flexDirection: 'row',
        justifyContent: 'center',
        gap: isCompactPOS ? 6 : 8,
        paddingHorizontal: isCompactPOS ? 10 : 12,
        paddingVertical: isCompactPOS ? 8 : 10,
        borderTopWidth: 1,
        borderTopColor: colors.glassBorder,
        backgroundColor: colors.bgDark,
    },
    mobileFloatingAction: {
        flex: 1,
        minWidth: 0,
        minHeight: isCompactPOS ? 38 : 42,
        borderRadius: BorderRadius.full,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: isCompactPOS ? 4 : 5,
        paddingHorizontal: isCompactPOS ? 6 : 8,
        elevation: 3,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 1 },
        shadowOpacity: 0.2,
        shadowRadius: 2,
    },
    mobileFloatingActionText: {
        color: '#fff',
        flexShrink: 1,
        fontSize: isCompactPOS ? 11 : (isMobile ? 10 : 11),
        fontWeight: '800',
        textAlign: 'center',
    },
    rightPanel: {
        flex: 1,
        ...glassStyle,
        padding: isCompactPOS ? 10 : Spacing.md,
        borderRadius: BorderRadius.lg,
        // On mobile: rightPanel sits between products and checkout bar
        marginBottom: isMobile ? (isCompactPOS ? 6 : Spacing.sm) : 0,
    },

    // Mobile: checkout always pinned at the very bottom
    checkoutBar: {
        paddingHorizontal: isCompactPOS ? 10 : Spacing.md,
        paddingTop: isCompactPOS ? 6 : Spacing.sm,
        borderTopWidth: 1,
        borderTopColor: colors.divider,
        backgroundColor: colors.bgMid,
    },

    customerSelector: {
        marginBottom: isCompactPOS ? 8 : Spacing.md,
        paddingBottom: isCompactPOS ? 8 : Spacing.md,
        borderBottomWidth: 1,
        gap: 6,
        borderBottomColor: colors.divider,
    },
    compactCustomerSelector: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        paddingBottom: 8,
        marginBottom: 6,
        borderBottomWidth: 1,
        borderBottomColor: colors.divider,
    },
    compactCustomerSelectorButton: {
        flex: 1,
        minWidth: 0,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
    },
    compactCustomerText: {
        flex: 1,
        minWidth: 0,
        color: colors.text,
        fontSize: 12,
        fontWeight: '700',
    },
    customerHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        minHeight: isCompactPOS ? 24 : 28,
    },
    customerSearchInput: {
        flex: 1,
        minWidth: 0,
        marginLeft: Spacing.sm,
        paddingHorizontal: 10,
        paddingVertical: isCompactPOS ? 2 : 4,
        fontSize: isCompactPOS ? 11 : 12,
        color: colors.text,
        backgroundColor: colors.glass,
        borderRadius: 12,
    },
    customerScroll: {
        marginTop: 2,
    },
    customerScrollContent: {
        paddingRight: Spacing.xs,
    },
    customerPickerHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        borderWidth: 1,
        borderColor: colors.glassBorder,
        backgroundColor: colors.glass,
        borderRadius: BorderRadius.md,
        paddingHorizontal: 12,
        marginBottom: 12,
    },
    customerPickerSearchInput: {
        flex: 1,
        color: colors.text,
        paddingVertical: 12,
        fontSize: FontSize.md,
    },
    customerPickerList: {
        maxHeight: 360,
    },
    customerPickerRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 10,
        paddingVertical: 12,
        paddingHorizontal: 12,
        borderRadius: BorderRadius.md,
        borderWidth: 1,
        borderColor: colors.glassBorder,
        backgroundColor: colors.bgElevated,
        marginBottom: 8,
    },
    customerPickerRowActive: {
        borderColor: colors.primary,
        backgroundColor: colors.primary + '12',
    },
    customerPickerIdentity: {
        flex: 1,
        minWidth: 0,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
    },
    customerPickerTextBlock: {
        flex: 1,
        minWidth: 0,
    },
    customerPickerName: {
        color: colors.text,
        fontSize: FontSize.md,
        fontWeight: '600',
    },
    customerPickerNameActive: {
        color: colors.primary,
    },
    customerPickerMeta: {
        color: colors.textMuted,
        fontSize: FontSize.xs,
        marginTop: 2,
    },
    customerPickerEmpty: {
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
        paddingVertical: 24,
    },
    customerPickerEmptyText: {
        color: colors.textMuted,
        fontSize: FontSize.sm,
        textAlign: 'center',
    },
    customerBadge: {
        paddingHorizontal: isCompactPOS ? 10 : 12,
        paddingVertical: isCompactPOS ? 5 : 6,
        borderRadius: 15,
        backgroundColor: 'rgba(255,255,255,0.05)',
        marginRight: 6,
    },
    customerBadgeActive: {
        backgroundColor: colors.primary,
    },
    customerBadgeText: {
        color: colors.textMuted,
        fontSize: isCompactPOS ? 10 : 11,
        fontWeight: '600',
    },
    customerBadgeTextActive: {
        color: '#fff',
    },

    productGrid: {
        gap: Spacing.sm,
        paddingBottom: 140,
    },
    viewToggleBtn: {
        width: 42,
        height: 42,
        borderRadius: BorderRadius.md,
        ...glassStyle,
        alignItems: 'center',
        justifyContent: 'center',
    },
    productCardGrid: {
        flex: 1,
        ...glassStyle,
        borderRadius: BorderRadius.md,
        overflow: 'hidden',
    },
    productImageBoxGrid: {
        width: '100%',
        height: 110,
        backgroundColor: colors.glass,
        alignItems: 'center',
        justifyContent: 'center',
        position: 'relative',
        overflow: 'hidden',
    },
    productImageGrid: {
        width: '100%',
        height: '100%',
    },
    productCardBodyGrid: {
        padding: Spacing.sm,
        gap: 3,
    },
    productNameGrid: {
        color: colors.text,
        fontSize: FontSize.sm,
        fontWeight: '700',
        lineHeight: 18,
    },
    productInCartOverlayBadge: {
        position: 'absolute',
        top: 6,
        left: 6,
        backgroundColor: colors.primary,
        paddingHorizontal: 7,
        paddingVertical: 2,
        borderRadius: 999,
        zIndex: 2,
    },
    productInCartOverlayText: {
        color: '#fff',
        fontSize: 11,
        fontWeight: '800',
    },
    productCardList: {
        width: '100%',
        ...glassStyle,
        padding: Spacing.sm,
        borderRadius: BorderRadius.md,
        flexDirection: 'row',
        alignItems: 'center',
        gap: Spacing.sm,
        overflow: 'hidden',
    },
    productThumbBoxList: {
        width: 58,
        height: 58,
        borderRadius: BorderRadius.sm,
        backgroundColor: colors.glass,
        alignItems: 'center',
        justifyContent: 'center',
        overflow: 'hidden',
        flexShrink: 0,
    },
    productThumbList: {
        width: '100%',
        height: '100%',
    },
    stockBadgeInline: {
        paddingHorizontal: 6,
        paddingVertical: 2,
        borderRadius: 4,
        maxWidth: 88,
    },
    productCard: {
        width: isMobile ? '100%' : (screenWidth * 0.6 - Spacing.md * 4) / 3,
        ...glassStyle,
        padding: Spacing.md,
        borderRadius: BorderRadius.md,
        position: 'relative',
        minHeight: isMobile ? 96 : undefined,
        overflow: 'hidden',
    },
    productName: {
        color: colors.text,
        fontSize: isMobile ? FontSize.md : FontSize.sm,
        fontWeight: '700',
        marginBottom: 4,
        paddingRight: isMobile ? 96 : 0,
        flexShrink: 1,
    },
    productPrice: {
        color: colors.primary,
        fontSize: FontSize.md,
        fontWeight: '800',
        maxWidth: '100%',
    },
    stockBadge: {
        position: 'absolute',
        top: 8,
        right: 8,
        paddingHorizontal: 6,
        paddingVertical: 2,
        borderRadius: 4,
        zIndex: 1,
        maxWidth: 92,
    },
    stockText: {
        color: '#fff',
        fontSize: 10,
        fontWeight: '700',
        textAlign: 'center',
    },
    productInCartBadge: {
        alignSelf: 'flex-start',
        marginTop: 6,
        marginBottom: 4,
        paddingHorizontal: 10,
        paddingVertical: 5,
        borderRadius: BorderRadius.full,
        backgroundColor: colors.success + '20',
        borderWidth: 1,
        borderColor: colors.success + '35',
    },
    productInCartBadgeText: {
        color: colors.success,
        fontSize: 11,
        fontWeight: '800',
        maxWidth: 180,
    },

    searchContainer: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: Spacing.sm,
        marginBottom: Spacing.md,
    },
    searchBar: {
        ...glassStyle,
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: Spacing.md,
        height: 50,
        borderRadius: BorderRadius.md,
    },
    scanButton: {
        minWidth: isMobile ? 92 : 50,
        height: 50,
        borderRadius: BorderRadius.md,
        backgroundColor: colors.primary,
        justifyContent: 'center',
        alignItems: 'center',
        flexDirection: 'row',
        gap: 6,
        paddingHorizontal: isMobile ? 10 : 0,
    },
    scanButtonText: {
        color: '#fff',
        fontSize: 12,
        fontWeight: '800',
    },
    searchInput: {
        flex: 1,
        marginLeft: Spacing.sm,
        color: colors.text,
        fontSize: FontSize.md,
        marginTop: 4,
    },
    modeBadge: {
        alignSelf: 'flex-start',
        paddingHorizontal: 8,
        paddingVertical: 4,
        borderRadius: 999,
        marginTop: 6,
        maxWidth: '100%',
    },
    modeBadgeText: {
        fontSize: 10,
        fontWeight: '700',
        maxWidth: '100%',
    },
    productMetaText: {
        color: colors.textMuted,
        fontSize: 10,
        marginTop: 4,
    },
    posProductEmptyState: {
        width: '100%',
        minHeight: 180,
        alignItems: 'center',
        justifyContent: 'center',
        padding: Spacing.lg,
        gap: Spacing.sm,
    },
    posProductEmptyTitle: {
        color: colors.text,
        fontSize: FontSize.md,
        fontWeight: '800',
        textAlign: 'center',
    },
    posProductEmptyText: {
        color: colors.textSecondary,
        fontSize: FontSize.sm,
        lineHeight: 20,
        textAlign: 'center',
    },
    posProductRetryButton: {
        marginTop: Spacing.sm,
        paddingHorizontal: Spacing.lg,
        paddingVertical: Spacing.sm,
        borderRadius: BorderRadius.md,
        backgroundColor: colors.primary,
    },
    posProductRetryText: {
        color: '#fff',
        fontSize: FontSize.sm,
        fontWeight: '800',
    },

    cartHeader: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: isCompactPOS ? 8 : Spacing.md,
    },
    cartTitle: {
        color: colors.text,
        fontSize: isCompactPOS ? FontSize.md : FontSize.lg,
        fontWeight: '700',
    },
    clearCart: {
        color: colors.danger,
        fontSize: isCompactPOS ? FontSize.xs : FontSize.sm,
    },
    cartItems: { flex: 1 },
    emptyCart: {
        flex: 1,
        justifyContent: 'center',
        alignItems: 'center',
        marginTop: 50,
    },
    emptyText: {
        color: colors.textMuted,
        marginTop: Spacing.sm,
        fontSize: FontSize.lg,
        fontWeight: '700',
    },
    emptyCartHint: {
        color: colors.textSecondary,
        fontSize: FontSize.sm,
        lineHeight: 20,
        textAlign: 'center',
        marginTop: Spacing.sm,
        maxWidth: 280,
    },
    emptyCartActions: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        justifyContent: 'center',
        gap: Spacing.sm,
        marginTop: Spacing.lg,
    },
    emptyCartAction: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: Spacing.xs,
        paddingHorizontal: Spacing.md,
        paddingVertical: Spacing.sm,
        borderRadius: BorderRadius.full,
        backgroundColor: colors.glass,
        borderWidth: 1,
        borderColor: colors.glassBorder,
    },
    emptyCartActionText: {
        color: colors.primary,
        fontSize: FontSize.sm,
        fontWeight: '700',
    },
    cartItem: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingVertical: isCompactPOS ? 6 : Spacing.sm,
        borderBottomWidth: 1,
        borderBottomColor: colors.divider,
    },
    cartItemName: {
        color: colors.text,
        fontSize: FontSize.sm,
        fontWeight: '600',
    },
    cartItemPrice: {
        color: colors.textSecondary,
        fontSize: FontSize.xs,
    },
    cartLineActions: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: Spacing.xs,
        marginTop: 6,
        flexWrap: 'wrap',
    },
    discountLineBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        paddingHorizontal: 10,
        paddingVertical: 6,
        borderRadius: BorderRadius.full,
        borderWidth: 1,
        borderColor: colors.primary + '35',
        backgroundColor: colors.primary + '12',
    },
    discountLineBtnDisabled: {
        borderColor: colors.divider,
        backgroundColor: colors.bgLight,
    },
    discountLineBtnText: {
        color: colors.primary,
        fontSize: 11,
        fontWeight: '700',
    },
    discountLineBtnTextDisabled: {
        color: colors.textMuted,
    },
    discountAppliedBadge: {
        paddingHorizontal: 10,
        paddingVertical: 6,
        borderRadius: BorderRadius.full,
        backgroundColor: colors.success + '18',
        borderWidth: 1,
        borderColor: colors.success + '35',
    },
    discountAppliedBadgeText: {
        color: colors.success,
        fontSize: 11,
        fontWeight: '700',
    },
    qtyContainer: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: Spacing.sm,
    },
    qtyText: {
        color: colors.text,
        fontSize: FontSize.md,
        fontWeight: '700',
        minWidth: 20,
        textAlign: 'center',
    },
    qtyInput: {
        color: colors.text,
        fontSize: FontSize.md,
        fontWeight: '700',
        minWidth: 36,
        paddingVertical: 4,
        paddingHorizontal: 6,
        textAlign: 'center',
        borderRadius: BorderRadius.sm,
        backgroundColor: colors.bgMid,
        borderWidth: StyleSheet.hairlineWidth * 2,
    },
    removeLineBtn: {
        marginLeft: 6,
        width: 40,
        height: 40,
        borderRadius: 20,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: colors.danger + '12',
        borderWidth: 1,
        borderColor: colors.danger + '30',
    },
    removeLineBtnDisabled: {
        backgroundColor: colors.bgLight,
        borderColor: colors.divider,
    },

    checkoutSection: {
        marginTop: Spacing.md,
        paddingTop: Spacing.md,
        borderTopWidth: 1,
        borderTopColor: colors.divider,
    },
    totalRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: isCompactPOS ? 8 : Spacing.md,
    },
    totalLabel: {
        color: colors.text,
        fontSize: isCompactPOS ? FontSize.md : FontSize.lg,
        fontWeight: '600',
    },
    totalAmount: {
        color: colors.success,
        fontSize: isCompactPOS ? FontSize.lg : FontSize.xl,
        fontWeight: '800',
    },
    paymentMethods: {
        flexDirection: 'row',
        gap: isCompactPOS ? 6 : Spacing.sm,
    },
    payButton: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        paddingVertical: isCompactPOS ? 10 : Spacing.md,
        borderRadius: BorderRadius.md,
        gap: isCompactPOS ? 5 : 8,
    },
    payButtonText: {
        color: '#fff',
        fontSize: isCompactPOS ? 12 : FontSize.sm,
        fontWeight: '700',
    },
    addCustomerBtn: {
        width: 24,
        height: 24,
        borderRadius: 12,
        backgroundColor: colors.primary + '20',
        justifyContent: 'center',
        alignItems: 'center',
        marginRight: Spacing.xs,
    },
    modalOverlay: {
        flex: 1,
        backgroundColor: 'rgba(0,0,0,0.5)',
        justifyContent: 'center',
        padding: Spacing.lg,
    },
    modalContent: {
        backgroundColor: colors.bgMid,
        borderRadius: BorderRadius.lg,
        padding: Spacing.lg,
        borderWidth: 1,
        borderColor: colors.glassBorder,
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
    formGroup: {
        marginBottom: Spacing.md,
    },
    formLabel: {
        fontSize: FontSize.sm,
        color: colors.textSecondary,
        marginBottom: Spacing.xs,
    },
    formInput: {
        backgroundColor: colors.background,
        borderRadius: BorderRadius.md,
        padding: Spacing.md,
        color: colors.text,
        borderWidth: 1,
        borderColor: colors.glassBorder,
    },
    customerFormInput: {
        backgroundColor: '#FFFFFF',
        color: '#111827',
        borderColor: '#D1D5DB',
    },
    createBtn: {
        backgroundColor: colors.primary,
        padding: Spacing.md,
        borderRadius: BorderRadius.md,
        alignItems: 'center',
        marginTop: Spacing.sm,
    },
    createBtnText: {
        color: '#fff',
        fontWeight: '700',
    },
    suggestionsRow: {
        paddingHorizontal: Spacing.sm,
        paddingVertical: Spacing.xs,
        borderTopWidth: 1,
    },
    suggestionChip: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        paddingHorizontal: 10,
        paddingVertical: 6,
        borderRadius: BorderRadius.full,
        borderWidth: 1,
        marginRight: 8,
    },
});
