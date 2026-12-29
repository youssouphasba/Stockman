'use client';

import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useDateFormatter } from '../hooks/useDateFormatter';
import {
    Search,
    Plus,
    Minus,
    Trash2,
    ShoppingCart,
    User,
    CreditCard,
    Smartphone,
    Wallet,
    Scan,
    ScanBarcode,
    Volume2,
    VolumeX,
    Scale,
    Box,
    Sparkles,
    UserPlus,
    X,
    ChevronRight,
    CheckCircle,
    Package,
    Tag,
    RotateCcw,
    Utensils,
    Bluetooth,
    Usb,
    Camera,
} from 'lucide-react';
import {
    products as productsApi,
    sales as salesApi,
    fiscal as fiscalApi,
    categories as categoriesApi,
    customers as customersApi,
    ai as aiApi,
    auth as authApi,
    settings as settingsApi,
    userFeatures as userFeaturesApi,
    type RestaurantServiceSettings,
    kitchen,
    tables as tablesApi,
    restaurantOrders
} from '../services/api';
import BarcodeScanner from './BarcodeScanner';
import QuickCustomerModal from './QuickCustomerModal';
import DigitalReceiptModal from './DigitalReceiptModal';
import ChangeCalculatorModal from './ChangeCalculatorModal';
import LineDiscountModal from './LineDiscountModal';
import DishCustomizationModal, { DishCustomizationResult } from './DishCustomizationModal';
import SplitBillModal from './SplitBillModal';
import {
    hasMobileMoneyButton,
    isMobileMoneyRegion,
    isRestaurantSector,
    mobileMoneyButtons,
    NO_MOBILE_MONEY_OPTIONS,
    splitMethodChoices,
    type RestaurantPaymentOptions,
} from '../../../shared/restaurant';
import { syncService } from '../services/syncService';
import { WifiOff, HelpCircle, QrCode, ExternalLink, RefreshCw } from 'lucide-react';
import {
    orangeMoney as orangeMoneyApi,
    wave as waveApi,
    isWaveConnected,
    type OrangeMoneyIntent,
    type OrangeMoneyStatus,
    type WaveIntent,
    type WaveStatus,
} from '../services/api';
import { QRCodeSVG } from 'qrcode.react';
import ScreenGuide, { GuideStep } from './ScreenGuide';
import {
    buildSaleMeasurementPayload,
    formatMeasurementQuantity,
    formatSaleQuantity,
    getAllowedSaleUnits,
    getInputStep,
    getQuickMeasurementPresets,
    isWeightedProduct,
    normalizeProductMeasurement,
} from '../utils/measurement';
import {
    findProductForScalePlu,
    normalizeScaleBarcodeConfig,
    parseScaleBarcode,
    playPosScanBeep,
    type ScaleBarcodeConfig,
} from '../utils/scaleBarcode';
import {
    normalizeThermalPrinterConfig,
    saleHasCashPayment,
    type ThermalPrinterConfig,
} from '../utils/escpos';
import { openCashDrawerWeb, printReceiptThermal } from '../utils/thermalPrinter';
import { trWeb, getWebLocale } from '../lib/webText';

const createCartKey = (prefix: 'draft' | 'persisted' = 'draft') =>
    `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

export default function POS({ initialTableId = null, onInitialTableHandled }: { initialTableId?: string | null; onInitialTableHandled?: () => void } = {}) {
    const { t } = useTranslation();
    const { formatCurrency } = useDateFormatter();
    const [allProducts, setAllProducts] = useState<any[]>([]);
    // Total des produits de la boutique : au-delà des 500 chargés, la recherche et le scan interrogent le serveur.
    const [productTotal, setProductTotal] = useState(0);
    const [remoteSearchProducts, setRemoteSearchProducts] = useState<any[]>([]);
    const [categoriesList, setCategoriesList] = useState<any[]>([]);
    const [customersList, setCustomersList] = useState<any[]>([]);
    const [loading, setLoading] = useState(true);
    const [search, setSearch] = useState('');
    const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
    const [selectedCustomer, setSelectedCustomer] = useState<any | null>(null);

    // Cart state
    const [cart, setCart] = useState<any[]>([]);

    // Modals & UI state
    const [isScannerOpen, setIsScannerOpen] = useState(false);
    const [showReaderSetupModal, setShowReaderSetupModal] = useState(false);
    const [readerTestInput, setReaderTestInput] = useState('');
    const [readerTestLastCode, setReaderTestLastCode] = useState<string | null>(null);
    const [scannerGunMode, setScannerGunMode] = useState<boolean>(() => {
        if (typeof window === 'undefined') return true;
        return window.localStorage.getItem('stockman_pos_gun_mode') !== '0';
    });
    const [scannerSoundOn, setScannerSoundOn] = useState<boolean>(() => {
        if (typeof window === 'undefined') return true;
        return window.localStorage.getItem('stockman_pos_scan_sound') !== '0';
    });
    const [lastScanFeedback, setLastScanFeedback] = useState<{
        tone: 'ok' | 'scale' | 'error';
        title: string;
        detail: string;
    } | null>(null);
    const scanFeedbackTimerRef = useRef<any>(null);
    const wedgeBufferRef = useRef<{ value: string; lastTs: number }>({ value: '', lastTs: 0 });
    const [mobileCartOpen, setMobileCartOpen] = useState(false);
    const [isCustomerModalOpen, setIsCustomerModalOpen] = useState(false);
    const [isReceiptOpen, setIsReceiptOpen] = useState(false);
    const [lastSale, setLastSale] = useState<any>(null);
    const [cancellingLastSale, setCancellingLastSale] = useState(false);
    const [submitting, setSubmitting] = useState(false);
    const [trainingMode, setTrainingMode] = useState(false);
    const [error, setError] = useState<string | null>(null);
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
    const [paymentOptions, setPaymentOptions] = useState<RestaurantPaymentOptions>(NO_MOBILE_MONEY_OPTIONS);
    const [paidAmount, setPaidAmount] = useState(0);
    const omPendingPartialRef = useRef<any[] | null>(null);
    const wavePendingPartialRef = useRef<any[] | null>(null);

    useEffect(() => {
        void orangeMoneyApi.status().then(setOmStatus).catch(() => null);
        void waveApi.status().then(setWaveStatus).catch(() => setWaveStatus(null));
        void restaurantOrders.paymentOptions().then(setPaymentOptions).catch(() => setPaymentOptions(NO_MOBILE_MONEY_OPTIONS));
    }, []);

    // Discount state (cart-level)
    const [discountType, setDiscountType] = useState<'%' | 'F'>('F');
    const [discountValue, setDiscountValue] = useState<number>(0);

    // Change calculator & line discount modals
    const [showChangeCalc, setShowChangeCalc] = useState(false);
    const [showLineDiscount, setShowLineDiscount] = useState(false);
    const [selectedCartItemId, setSelectedCartItemId] = useState<string | null>(null);
    const [showWeightedModal, setShowWeightedModal] = useState(false);
    const [weightedDraftProduct, setWeightedDraftProduct] = useState<any | null>(null);
    const [weightedEditingCartKey, setWeightedEditingCartKey] = useState<string | null>(null);
    const [weightedQuantityInput, setWeightedQuantityInput] = useState('1');
    const [weightedUnit, setWeightedUnit] = useState('g');

    // Restaurant / Fast-food mode
    const [restaurantMode, setRestaurantMode] = useState(false);
    const [restaurantServiceMode, setRestaurantServiceMode] = useState<'table' | 'counter' | 'hybrid'>('table');
    const [serviceType, setServiceType] = useState<'dine_in' | 'takeaway' | 'delivery'>('dine_in');
    const [tableList, setTableList] = useState<any[]>([]);
    const [selectedTable, setSelectedTable] = useState<any | null>(null);
    const [openOrderId, setOpenOrderId] = useState<string | null>(null);
    const [openOrdersList, setOpenOrdersList] = useState<any[]>([]);
    const [customizingProduct, setCustomizingProduct] = useState<any | null>(null);
    // Produit à variantes en attente de choix (taille, couleur…) avant ajout.
    const [variantPickerProduct, setVariantPickerProduct] = useState<any | null>(null);
    const [loadingTableOrder, setLoadingTableOrder] = useState(false);
    const [covers, setCovers] = useState(1);
    const [coversTouched, setCoversTouched] = useState(false);
    const [discountManagerPin, setDiscountManagerPin] = useState('');
    const [mobileMoneyConfig, setMobileMoneyConfig] = useState<any>(null);
    const [tipPercent, setTipPercent] = useState(0);
    const [tipFixed, setTipFixed] = useState(0);
    const [tipType, setTipType] = useState<'percent' | 'fixed'>('percent');
    const [serviceChargePercent, setServiceChargePercent] = useState(0);
    const [orderNotes, setOrderNotes] = useState('');
    const [showRestaurantPanel, setShowRestaurantPanel] = useState(false);
    const [showSplitBillModal, setShowSplitBillModal] = useState(false);
    const [currentUser, setCurrentUser] = useState<any>(null);
    const [restaurantSettings, setRestaurantSettings] = useState<RestaurantServiceSettings | null>(null);
    const [voidTargetItem, setVoidTargetItem] = useState<any | null>(null);
    const [voidReason, setVoidReason] = useState('Erreur de saisie');
    const [voidManagerPin, setVoidManagerPin] = useState('');
    const [voidSubmitting, setVoidSubmitting] = useState(false);

    // Store settings (terminals + receipt info)
    const [storeSettings, setStoreSettings] = useState<any>(null);
    const [selectedTerminal, setSelectedTerminal] = useState<string>('');

    // Split payment
    const [isSplitPayment, setIsSplitPayment] = useState(false);
    const [splitPayments, setSplitPayments] = useState([
        { method: 'cash', amount: 0 },
        { method: 'card', amount: 0 },
    ]);

    // AI Suggestions
    const [suggestions, setSuggestions] = useState<any[]>([]);
    const [showSuggestions, setShowSuggestions] = useState(false);
    const suggestTimeout = useRef<any>(null);
    const draftCartItems = useMemo(() => cart.filter(item => !item.persisted), [cart]);

    const getProductionModeLabel = (product: any) => {
        switch (product?.production_mode) {
            case 'on_demand':
                return t('pos.production_mode_on_demand');
            case 'hybrid':
                return t('pos.production_mode_hybrid');
            default:
                return t('pos.production_mode_prepped');
        }
    };

    const getProductionModeClasses = (product: any) => {
        switch (product?.production_mode) {
            case 'on_demand':
                return 'bg-amber-500/15 text-amber-300 border border-amber-500/30';
            case 'hybrid':
                return 'bg-sky-500/15 text-sky-300 border border-sky-500/30';
            default:
                return 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30';
        }
    };

    const stockoutWarnMode = restaurantMode && restaurantSettings?.stockout_behavior === 'warn';
    const requiresFinishedStock = (product: any) => (product?.production_mode || 'prepped') !== 'on_demand' && !stockoutWarnMode;
    const waveQrAllowed = isWaveConnected(waveStatus) && waveStatus?.wave_platform_enabled !== false && waveStatus?.mobile_money_available !== false;
    const mmButtons = mobileMoneyButtons({ countryCode: currentUser?.country_code, currency: currentUser?.currency, serverConfig: mobileMoneyConfig, waveConfigured: omStatus?.wave_configured, waveQrConfigured: waveQrAllowed, orangeMoneyConfigured: omStatus?.orange_money_configured, orangeQrConfigured: omStatus?.merchant_code_configured });
    // QR Wave : décision serveur (Sénégal + admin + clé connectée) ; repli sur le
    // statut Wave tant que payment-options ne le dit pas encore.
    const useWaveQr = (paymentOptions.wave.qr_available ?? waveQrAllowed) && mmButtons.waveQr;

    const loadInitialData = async () => {
        try {
            setLoading(true);
            const [featuresRes, meRes] = await Promise.all([
                userFeaturesApi.get().catch(() => null),
                authApi.me().catch(() => null),
            ]);
            setCurrentUser(meRes);
            const isRestaurantAccount = Boolean(featuresRes?.is_restaurant || isRestaurantSector(featuresRes?.sector));
            const resolvedServiceMode = (featuresRes?.restaurant_service_mode as 'table' | 'counter' | 'hybrid' | undefined)
                || (featuresRes?.sector === 'fast_food' ? 'counter' : 'table');
            setRestaurantServiceMode(resolvedServiceMode);
            if ((featuresRes as any)?.mobile_money) setMobileMoneyConfig((featuresRes as any).mobile_money);
            if (featuresRes?.restaurant_settings) {
                setRestaurantSettings(featuresRes.restaurant_settings);
                setServiceType(featuresRes.restaurant_settings.default_order_type);
                if (featuresRes.restaurant_settings.default_service_charge_percent > 0) {
                    setServiceChargePercent(featuresRes.restaurant_settings.default_service_charge_percent);
                }
            } else if (resolvedServiceMode === 'counter') {
                setServiceType('takeaway');
            }
            const [prodsRes, catsRes, custsRes, settingsRes, tablesRes] = await Promise.all([
                productsApi.list(undefined, 0, 500, undefined, isRestaurantAccount ? true : undefined),
                categoriesApi.list(),
                customersApi.listAll(),
                settingsApi.get().catch(() => null),
                tablesApi.list().catch(() => [])
            ]);
            const fetchedProducts = (prodsRes.items || prodsRes) as any[];
            setAllProducts(fetchedProducts.filter((p: any) => p?.is_active !== false));
            setProductTotal(Number(prodsRes?.total ?? fetchedProducts.length));
            setCategoriesList(catsRes);
            setCustomersList(custsRes.items);
            if (settingsRes) {
                setStoreSettings(settingsRes);
                if (typeof window !== 'undefined' && window.localStorage.getItem('stockman_pos_gun_mode') === null) {
                    setScannerGunMode(Boolean((settingsRes as any).scale_barcode_config?.default_scanner_gun));
                }
                // Auto-select terminal if only one
                if (settingsRes.terminals?.length === 1) setSelectedTerminal(settingsRes.terminals[0]);
            }
            if (isRestaurantAccount) {
                setRestaurantMode(true);
                setTableList(Array.isArray(tablesRes) ? tablesRes : []);
                restaurantOrders.listOpen().then((o) => setOpenOrdersList(Array.isArray(o) ? o : [])).catch(() => {});
            } else {
                setRestaurantMode(false);
            }
        } catch (err) {
            console.error("Load error", err);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        loadInitialData();
    }, []);

    useEffect(() => {
        if (!initialTableId || loading || !restaurantMode || tableList.length === 0) return;
        const found = tableList.find((t) => t.table_id === initialTableId);
        if (found) {
            void handleTableSelect(initialTableId);
        }
        onInitialTableHandled?.();
    }, [initialTableId, loading, restaurantMode, tableList.length]);

    // Basket Suggestions Effect
    useEffect(() => {
        if (cart.length === 0) {
            setSuggestions([]);
            return;
        }
        if (suggestTimeout.current) clearTimeout(suggestTimeout.current);
        suggestTimeout.current = setTimeout(async () => {
            try {
                const pids = cart.map(item => item.product_id);
                const result = await aiApi.basketSuggestions(pids);
                const cartPids = new Set(pids);
                // Filter out products already in cart and products with 0 stock
                setSuggestions((Array.isArray(result.suggestions) ? result.suggestions : []).filter((s: any) =>
                    !cartPids.has(s.product_id) &&
                    (() => {
                        const prod = (Array.isArray(allProducts) ? allProducts : []).find(p => p.product_id === s.product_id);
                        return prod ? (!requiresFinishedStock(prod) || prod.quantity > 0) : false;
                    })()
                ));
            } catch (err) {
                // silent
            }
        }, 800);
        return () => { if (suggestTimeout.current) clearTimeout(suggestTimeout.current); };
    }, [cart, allProducts]);

    useEffect(() => {
        if (suggestions.length === 0) {
            setShowSuggestions(false);
        }
    }, [suggestions.length]);

    const closeWeightedModal = () => {
        setShowWeightedModal(false);
        setWeightedDraftProduct(null);
        setWeightedEditingCartKey(null);
        setWeightedQuantityInput('1');
        setWeightedUnit('g');
    };

    const openWeightedModal = (product: any, existingItem?: any) => {
        const normalizedProduct = normalizeProductMeasurement(product);
        setWeightedDraftProduct({ ...product, ...normalizedProduct });
        setWeightedEditingCartKey(existingItem?.cart_key || null);
        setWeightedQuantityInput(String(existingItem?.sold_quantity_input ? existingItem?.quantity : 1));
        setWeightedUnit(existingItem?.sold_unit || normalizedProduct.pricing_unit || normalizedProduct.unit || 'g');
        setShowWeightedModal(true);
    };

    const confirmWeightedSelection = () => {
        if (!weightedDraftProduct) return;
        const inputQty = parseFloat(String(weightedQuantityInput).replace(',', '.'));
        if (!inputQty || inputQty <= 0) {
            setError(trWeb('web_text.saisissez_une_quantite_valide_c43ccc', 'Saisissez une quantité valide.'));
            return;
        }

        try {
            const product = normalizeProductMeasurement(weightedDraftProduct);
            const measurementPayload = buildSaleMeasurementPayload(product, inputQty, weightedUnit);
            const currentQtyInCart = cart
                .filter(item => item.product_id === product.product_id && !item.persisted && item.cart_key !== weightedEditingCartKey)
                .reduce((sum, item) => sum + (item.quantity || 0), 0);

            if (requiresFinishedStock(product) && currentQtyInCart + measurementPayload.quantity > product.quantity) {
                setError(trWeb('web_text.stock_insuffisant_pour_1becef', 'Stock insuffisant pour {{v0}}', { v0: (product.name) }));
                return;
            }

            setCart(current => {
                if (weightedEditingCartKey) {
                    return current.map(item => item.cart_key === weightedEditingCartKey
                        ? {
                            ...item,
                            quantity: measurementPayload.quantity,
                            sold_quantity_input: measurementPayload.sold_quantity_input,
                            sold_unit: measurementPayload.sold_unit,
                            measurement_type: measurementPayload.measurement_type,
                            pricing_unit: measurementPayload.pricing_unit,
                        }
                        : item,
                    );
                }
                return [
                    ...current,
                    {
                        ...product,
                        cart_key: createCartKey('draft'),
                        quantity: measurementPayload.quantity,
                        sold_quantity_input: measurementPayload.sold_quantity_input,
                        sold_unit: measurementPayload.sold_unit,
                        measurement_type: measurementPayload.measurement_type,
                        pricing_unit: measurementPayload.pricing_unit,
                        item_notes: '',
                        persisted: false,
                    },
                ];
            });
            setError(null);
            closeWeightedModal();
        } catch (err: any) {
            setError(err?.message || trWeb('web_text.impossible_d_ajouter_cette_quantite_9ca733', 'Impossible d\'ajouter cette quantité'));
        }
    };

    const confirmCustomizedProduct = (result: DishCustomizationResult) => {
        const product = customizingProduct;
        setCustomizingProduct(null);
        if (!product) return;
        setCart((current) => [
            ...current,
            {
                ...product,
                selling_price: result.unitPrice,
                cart_key: createCartKey('draft'),
                quantity: 1,
                item_notes: result.itemNotes || '',
                selected_modifiers: result.selectedModifiers,
                combo_choices: result.comboChoices,
                persisted: false,
            },
        ]);
    };

    const activeVariants = (product: any) =>
        (Array.isArray(product?.variants) ? product.variants : []).filter((variant: any) => variant?.is_active !== false);
    const variantSellingPrice = (product: any, variant: any) =>
        variant?.selling_price != null ? Number(variant.selling_price) : Number(product?.selling_price || 0);

    const addToCart = (product: any, variant?: any) => {
        if (stockoutWarnMode && (product?.production_mode || 'prepped') !== 'on_demand' && Number(product?.quantity || 0) <= 0) {
            setError(trWeb('web_text.rupture_de_stock_reglage_avertir_sans_44f3dd', 'Rupture de stock : « {{v0}} » — réglage « avertir sans bloquer », l’ajout reste possible.', { v0: (product.name) }));
        }
        if (product?.is_sold_out) {
            setError(trWeb('web_text.est_indique_epuise_par_la_cuisine_e329c6', '{{v0}} est indiqué épuisé par la cuisine.', { v0: (product.name) }));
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
        const availableStock = variant ? Number(variant.quantity || 0) : Number(product.quantity || 0);
        if (requiresFinishedStock(product) && availableStock <= 0) return;
        setCart(current => {
            const existing = current.find(item =>
                item.product_id === product.product_id
                && (item.variant_id || null) === (variant?.variant_id || null)
                && !item.persisted);
            if (existing) {
                if (requiresFinishedStock(product) && existing.quantity >= availableStock) return current;
                return current.map(item =>
                    item.cart_key === existing.cart_key
                        ? { ...item, quantity: item.quantity + 1 }
                        : item
                );
            }
            return [...current, {
                ...product,
                variant_id: variant?.variant_id || undefined,
                variant_name: variant?.name || undefined,
                variant_sku: variant?.sku || undefined,
                selling_price: variant ? variantSellingPrice(product, variant) : product.selling_price,
                cart_key: createCartKey('draft'),
                quantity: 1,
                item_notes: '',
                persisted: false,
            }];
        });
    };

    const removeFromCart = (cartKey: string) => {
        setCart(current => current.map(item => {
            if (item.cart_key === cartKey && !item.persisted) {
                return { ...item, quantity: Math.max(1, item.quantity - 1) };
            }
            return item;
        }));
    };

    const deleteFromCart = (cartKey: string) => {
        setCart(current => current.filter(item => item.cart_key !== cartKey));
    };

    const applyLineDiscount = (cartKey: string, type: 'percentage' | 'fixed', value: number) => {
        setCart(current => current.map(item => {
            if (item.cart_key !== cartKey || item.persisted) return item;
            const base = item._base_price || item.selling_price;
            const discounted = type === 'percentage'
                ? Math.round(base * (1 - Math.min(value, 100) / 100))
                : Math.max(0, base - value);
            return { ...item, _base_price: base, selling_price: discounted };
        }));
    };

    const buildSaleItemPayload = (item: any) => {
        const basePrice = item._base_price || item.selling_price;
        const discountAmount = Math.max(0, (basePrice - item.selling_price) * item.quantity);
        return {
            product_id: item.product_id,
            variant_id: item.variant_id || undefined,
            quantity: item.quantity,
            price: Math.round(item.selling_price * 100) / 100,
            discount_amount: Math.round(discountAmount * 100) / 100,
            item_notes: item.item_notes || undefined,
            station: item.station || item.kitchen_station || undefined,
            selected_modifiers: item.selected_modifiers || undefined,
            combo_choices: item.combo_choices || undefined,
            sold_quantity_input: item.sold_quantity_input,
            sold_unit: item.sold_unit,
        };
    };

    const calculateSubtotal = () =>
        cart.reduce((sum, item) => sum + (item.selling_price * item.quantity), 0);

    const calculateDiscount = () => {
        const sub = calculateSubtotal();
        if (discountType === '%') return Math.round(sub * Math.min(discountValue, 100) / 100);
        return Math.min(discountValue, sub);
    };

    const calculateTotal = () => Math.max(0, calculateSubtotal() - calculateDiscount());

    const taxEnabled = storeSettings?.tax_enabled ?? false;
    const taxRate = storeSettings?.tax_rate ?? 0;
    const taxMode = storeSettings?.tax_mode ?? 'ttc';
    const hasLineLevelTax = cart.some(item => Math.max(0, Number(item.tax_rate ?? 0)) > 0);
    const effectiveTaxEnabled = taxEnabled || hasLineLevelTax;
    const taxSummary = useMemo(() => {
        const subtotal = Math.round(calculateSubtotal() * 100) / 100;
        const discount = Math.round(Math.min(calculateDiscount(), subtotal) * 100) / 100;
        const ratesUsed = new Set<number>();

        if (!effectiveTaxEnabled || cart.length === 0) {
            const netSubtotal = Math.max(0, subtotal - discount);
            return {
                taxAmount: 0,
                htAmount: netSubtotal,
                taxableBase: netSubtotal,
                ratesUsed: [] as number[],
            };
        }

        let remainingDiscount = discount;
        let taxAmount = 0;

        for (let index = 0; index < cart.length; index += 1) {
            const item = cart[index];
            const lineTotal = Math.round(item.selling_price * item.quantity * 100) / 100;
            let lineDiscount = 0;
            if (discount > 0 && lineTotal > 0) {
                lineDiscount = index === cart.length - 1
                    ? Math.min(lineTotal, Math.max(0, remainingDiscount))
                    : Math.min(lineTotal, Math.round((discount * lineTotal / subtotal) * 100) / 100);
                remainingDiscount = Math.round(Math.max(0, remainingDiscount - lineDiscount) * 100) / 100;
            }

            const discountedLineTotal = Math.max(0, lineTotal - lineDiscount);
            const lineTaxRate = Math.max(0, Number(item.tax_rate ?? taxRate ?? 0));
            if (lineTaxRate <= 0 || discountedLineTotal <= 0) continue;
            ratesUsed.add(lineTaxRate);
            taxAmount += taxMode === 'ttc'
                ? discountedLineTotal * lineTaxRate / (100 + lineTaxRate)
                : discountedLineTotal * lineTaxRate / 100;
        }

        const roundedTaxAmount = Math.round(taxAmount * 100) / 100;
        const netSubtotal = Math.max(0, Math.round((subtotal - discount) * 100) / 100);
        return {
            taxAmount: roundedTaxAmount,
            htAmount: taxMode === 'ttc' ? Math.round((netSubtotal - roundedTaxAmount) * 100) / 100 : netSubtotal,
            taxableBase: taxMode === 'ht' ? Math.round((netSubtotal + roundedTaxAmount) * 100) / 100 : netSubtotal,
            ratesUsed: Array.from(ratesUsed).sort((a, b) => a - b),
        };
    }, [cart, discountType, discountValue, effectiveTaxEnabled, taxMode, taxRate]);

    const calculateTaxAmount = () => taxSummary.taxAmount;

    const calculateHT = () => taxSummary.htAmount;

    const calculateTipAmount = () => {
        const base = taxSummary.taxableBase;
        if (tipType === 'percent') return Math.round(base * tipPercent / 100);
        return tipFixed;
    };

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

    const calculateServiceCharge = () => {
        const base = taxSummary.taxableBase;
        return Math.round(base * serviceChargePercent / 100);
    };

    const calculateGrandTotal = () => {
        const base = taxSummary.taxableBase;
        return base + calculateTipAmount() + calculateServiceCharge() + calculatePackagingFee();
    };
    const taxLabel = taxSummary.ratesUsed.length === 1 ? `TVA (${taxSummary.ratesUsed[0]}%)` : trWeb('web_text.tva_fb62cb', 'TVA');

    const handleSplitCheckout = async () => {
        const total = Math.max(0, calculateGrandTotal() - paidAmount);
        const paid = splitPayments.reduce((s, p) => s + (p.amount || 0), 0);
        if (Math.abs(paid - total) > 0.01) {
            setError(trWeb('web_text.les_paiements_ne_couvrent_pas_le_96b84e', 'Les paiements ({{v0}}) ne couvrent pas le total ({{v1}})', { v0: (paid), v1: (total) }));
            return;
        }
        await handleCheckout(splitPayments[0].method, splitPayments);
    };

    // Règlement partiel : encaisser une ou plusieurs parts, table ouverte,
    // reste dû renvoyé par le serveur. Soldé = clôture par le serveur.
    const handlePartialPayments = async (payments: any[]) => {
        if (cart.length === 0 || submitting || payments.length === 0) return;
        if (payments.some((payment) => payment.method === 'credit') && !selectedCustomer) {
            setError(trWeb('web_text.ardoise_associez_un_client_avant_d_51afc1', 'Ardoise : associez un client avant d’encaisser cette part.'));
            return;
        }
        if (restaurantMode && openOrderId && draftCartItems.length > 0) {
            setError(t('pos.send_pending_items_before_payment', 'Envoyez d’abord les nouveaux articles en cuisine avant de clôturer cette commande.'));
            return;
        }
        setSubmitting(true);
        setError(null);
        try {
            let saleId = openOrderId;
            if (!saleId) {
                const opened = await restaurantOrders.openOrder({
                    table_id: selectedTable?.table_id,
                    covers: restaurantMode && covers >= 1 ? covers : undefined,
                    items: cart.map(buildSaleItemPayload),
                    notes: orderNotes || undefined,
                    service_type: selectedTable ? 'dine_in' : serviceType,
                });
                saleId = opened.sale_id;
                setOpenOrderId(saleId);
                setCart((current) => current.map((item, idx) => ({ ...item, persisted: true, item_index: idx })));
            }
            const result = await restaurantOrders.partialPayments(saleId as string, {
                payments,
                tip_amount: calculateTipAmount() || undefined,
                packaging_fee: calculatePackagingFee() || undefined,
                discount_amount: calculateDiscount() || undefined,
                service_charge_percent: serviceChargePercent || undefined,
                covers: covers >= 1 ? covers : undefined,
            });
            setShowSplitBillModal(false);
            if (result?.status === 'completed') {
                setLastSale({ ...result, items: cart });
                setCart([]);
                setOpenOrderId(null);
                setPaidAmount(0);
                setSelectedCustomer(null);
                setSelectedTable(null);
                setCovers(1);
                setIsReceiptOpen(true);
            } else {
                setPaidAmount(Number(result?.paid_amount || 0));
                const remaining = Number(result?.remaining_due ?? 0);
                window.alert(trWeb('web_text.part_encaissee_reste_du_la_table_a4bfb9', 'Part encaissée. Reste dû : {{v0}}. La table reste ouverte.', { v0: (formatCurrency(remaining)) }));
            }
            if (restaurantMode) {
                tablesApi.list().then((res) => setTableList(Array.isArray(res) ? res : [])).catch(() => {});
                restaurantOrders.listOpen().then((o) => setOpenOrdersList(Array.isArray(o) ? o : [])).catch(() => {});
            }
        } catch (err: any) {
            setError(err?.message || trWeb('web_text.erreur_lors_du_reglement_partiel_03d9aa', 'Erreur lors du règlement partiel'));
        } finally {
            setSubmitting(false);
        }
    };

    const openOrangeMoneyQr = async (amountOverride?: number) => {
        if (cart.length === 0 || submitting || omLoading) return;
        const amount = Math.round(amountOverride ?? Math.max(0, calculateGrandTotal() - paidAmount));
        if (amount <= 0) {
            setError(trWeb('web_text.montant_invalide_pour_orange_money_404307', 'Montant invalide pour Orange Money.'));
            return;
        }
        setOmLoading(true);
        setError(null);
        omCompletedRef.current = null;
        try {
            const intent = await orangeMoneyApi.createPosQr({
                amount,
                store_name: storeSettings?.receipt_business_name || 'Caisse Stockman',
            });
            setOmIntent(intent);
        } catch (err: any) {
            setError(err?.message || trWeb('web_text.impossible_de_generer_le_qr_code_52e821', 'Impossible de générer le QR code Orange Money.'));
        } finally {
            setOmLoading(false);
        }
    };

    const simulateOrangeMoneyPos = async () => {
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
            setError(err?.message || trWeb('web_text.erreur_lors_de_la_simulation_orange_918173', 'Erreur lors de la simulation Orange Money.'));
        } finally {
            setOmSimulating(false);
        }
    };

    useEffect(() => {
        if (!omIntent || omIntent.status !== 'pending') return undefined;
        let cancelled = false;
        const timer = window.setInterval(async () => {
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
                // Retry on next tick
            }
        }, 3000);
        return () => {
            cancelled = true;
            window.clearInterval(timer);
        };
    }, [omIntent?.payment_ref, omIntent?.status]);

    const openWaveQr = async (amountOverride?: number) => {
        if (cart.length === 0 || submitting || waveLoading) return;
        const amount = Math.round(amountOverride ?? Math.max(0, calculateGrandTotal() - paidAmount));
        if (amount <= 0) {
            setError(trWeb('web_text.montant_invalide_pour_wave_cf9adc', 'Montant invalide pour Wave.'));
            return;
        }
        setWaveLoading(true);
        setError(null);
        waveCompletedRef.current = null;
        try {
            const intent = await waveApi.createPosQr({
                amount,
                store_name: storeSettings?.receipt_business_name || 'Caisse Stockman',
            });
            setWaveIntent(intent);
        } catch (err: any) {
            wavePendingPartialRef.current = null;
            setError(err?.message || trWeb('web_text.impossible_de_generer_le_qr_code_ed5fd5', 'Impossible de générer le QR code Wave.'));
        } finally {
            setWaveLoading(false);
        }
    };

    useEffect(() => {
        if (!waveIntent || waveIntent.status !== 'pending') return undefined;
        let cancelled = false;
        const timer = window.setInterval(async () => {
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
                // Retry on next tick
            }
        }, 3000);
        return () => {
            cancelled = true;
            window.clearInterval(timer);
        };
    }, [waveIntent?.payment_ref, waveIntent?.status]);

    const handleCheckout = async (method: string, payments?: { method: string; amount: number }[]) => {
        if (cart.length === 0 || submitting) return;
        if (method === 'credit' && !selectedCustomer) {
            setError(t('pos.select_customer_credit'));
            return;
        }
        const effectiveOrderType = selectedTable ? 'dine_in' : serviceType;
        if (restaurantMode && effectiveOrderType === 'delivery' && restaurantSettings?.require_delivery_customer && !selectedCustomer) {
            setError(trWeb('web_text.associez_un_client_nom_telephone_avant_945cdd', 'Associez un client (nom / téléphone) avant d’encaisser une livraison.'));
            return;
        }
        if (restaurantMode && restaurantSettings?.require_covers && effectiveOrderType === 'dine_in' && !coversTouched && !openOrderId) {
            setError(trWeb('web_text.indiquez_le_nombre_de_couverts_avant_1ecf77', 'Indiquez le nombre de couverts avant d’encaisser (réglage du service : couverts obligatoires).'));
            setShowRestaurantPanel(true);
            return;
        }
        if (restaurantMode && restaurantSettings?.payment_timing === 'after_meal' && selectedTable && !openOrderId) {
            setError(trWeb('web_text.encaissement_en_fin_de_repas_envoyez_a5b5a5', 'Encaissement en fin de repas : envoyez d’abord la commande en cuisine pour ouvrir l’addition de la table.'));
            return;
        }
        if (restaurantSettings?.require_manager_pin_for_discount && calculateDiscount() > 0 && currentUser?.role === 'staff' && !/^\d{4,6}$/.test(discountManagerPin.trim())) {
            setError(trWeb('web_text.saisissez_le_code_pin_du_gerant_e897cb', 'Saisissez le code PIN du gérant pour accorder cette remise.'));
            return;
        }
        if (restaurantMode && openOrderId && draftCartItems.length > 0) {
            setError(t('pos.send_pending_items_before_payment', 'Envoyez d\'abord les nouveaux articles en cuisine avant de clôturer cette commande.'));
            return;
        }

        setSubmitting(true);
        setError(null);
        try {
            const discountAmount = calculateDiscount();

            let result: any;
            const effectiveMethod = payments && payments.length > 0 ? payments[0].method : method;
            const sendDirectToKitchen = restaurantMode && !openOrderId && (restaurantServiceMode === 'counter' || !selectedTable);
            if (restaurantMode && openOrderId) {
                // Finalize an existing open order (table or counter)
                result = await restaurantOrders.finalize(openOrderId, {
                    payment_method: effectiveMethod,
                    payments: payments && payments.length > 1 ? payments : undefined,
                    tip_amount: calculateTipAmount() || undefined,
                    packaging_fee: calculatePackagingFee() || undefined,
                    discount_amount: discountAmount || undefined,
                    service_charge_percent: serviceChargePercent || undefined,
                    covers: covers >= 1 ? covers : undefined,
                    manager_pin: discountManagerPin.trim() || undefined,
                });
            } else {
                const saleData: any = {
                    items: cart.map(buildSaleItemPayload),
                    total_amount: calculateGrandTotal(),
                    discount_amount: discountAmount,
                    payment_method: effectiveMethod,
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
                    is_training: trainingMode,
                };
                if (payments && payments.length > 1) saleData.payments = payments;

                if (!navigator.onLine) {
                    syncService.queueSale(saleData);
                    setLastSale({ ...saleData, id: 'offline-' + Date.now(), items: cart, is_offline: true });
                    setCart([]);
                    setSelectedCustomer(null);
                    setIsReceiptOpen(true);
                    return;
                }

                result = await salesApi.create(saleData);
            }
            const completedSaleObj = { ...result, items: cart };
            setLastSale(completedSaleObj);
            triggerPostSaleHardware(completedSaleObj);
            setCart([]);
            setOpenOrderId(null);
            setPaidAmount(0);
            setSelectedCustomer(null);
            setDiscountValue(0);
            setIsSplitPayment(false);
            setSplitPayments([{ method: 'cash', amount: 0 }, { method: 'card', amount: 0 }]);
            setSelectedTable(null);
            setCovers(1);
            setCoversTouched(false);
            setDiscountManagerPin('');
            setTipPercent(0);
            setTipFixed(0);
            setServiceChargePercent(0);
            setOrderNotes('');
            setIsReceiptOpen(true);
            // Refresh table list & open orders
            if (restaurantMode) {
                tablesApi.list().then(res => setTableList(Array.isArray(res) ? res : [])).catch(() => {});
                restaurantOrders.listOpen().then(o => setOpenOrdersList(Array.isArray(o) ? o : [])).catch(() => {});
            }

            // Refresh products
            const prodsRes = await productsApi.list(undefined, 0, 500);
            setAllProducts(prodsRes.items || prodsRes);
            setProductTotal(Number(prodsRes?.total ?? (prodsRes.items || prodsRes).length));
        } catch (err: any) {
            if (!navigator.onLine) {
                // Fallback if network dropped exactly during call
                syncService.queueSale({
                    items: cart.map(buildSaleItemPayload),
                    total_amount: calculateGrandTotal(),
                    payment_method: method,
                    customer_id: selectedCustomer?.customer_id
                });
                setLastSale({ items: cart, total_amount: calculateGrandTotal(), payment_method: method, is_offline: true });
                setCart([]);
                setIsReceiptOpen(true);
            } else {
                setError(err?.message || trWeb('web_text.erreur_lors_de_la_validation_828d31', 'Erreur lors de la validation'));
            }
        } finally {
            setSubmitting(false);
        }
    };

    const catalogTruncated = productTotal > allProducts.length;

    const thermalPrinterConfig: ThermalPrinterConfig = useMemo(
        () => normalizeThermalPrinterConfig(storeSettings?.thermal_printer_config),
        [storeSettings?.thermal_printer_config],
    );

    const triggerPostSaleHardware = useCallback((completedSale: any) => {
        if (!thermalPrinterConfig.enabled) return;
        const shouldOpenDrawer = thermalPrinterConfig.cash_drawer_enabled
            && thermalPrinterConfig.cash_drawer_auto_open
            && saleHasCashPayment(completedSale);
        const shouldAutoPrint = thermalPrinterConfig.auto_print_receipt
            && (thermalPrinterConfig.connection_type === 'webusb'
                || thermalPrinterConfig.connection_type === 'webserial'
                || thermalPrinterConfig.connection_type === 'bridge');

        if (shouldAutoPrint) {
            const receiptUrl = completedSale?.public_receipt_token && typeof window !== 'undefined'
                ? `${window.location.origin}/api/public/receipts/t/${completedSale.public_receipt_token}?download=1`
                : '';
            void printReceiptThermal(completedSale, thermalPrinterConfig, {
                businessName: storeSettings?.receipt_business_name || trWeb('web_text.mon_commerce_77819e', 'Mon commerce'),
                footer: storeSettings?.receipt_footer,
                currency: storeSettings?.currency || currentUser?.currency,
                copyLabel: 'ORIGINAL',
                fiscalSeq: completedSale?.fiscal_seq,
                fiscalHashShort: completedSale?.fiscal_hash ? String(completedSale.fiscal_hash).slice(0, 12) : '',
                receiptUrl,
                isTraining: Boolean(completedSale?.is_training),
                openDrawer: shouldOpenDrawer,
            }).then(() => {
                if (shouldOpenDrawer) {
                    void fiscalApi.logCashDrawerOpen('sale', completedSale?.sale_id).catch(() => {});
                }
            }).catch(() => {});
            return;
        }
        if (shouldOpenDrawer
            && (thermalPrinterConfig.connection_type === 'webusb'
                || thermalPrinterConfig.connection_type === 'webserial'
                || thermalPrinterConfig.connection_type === 'bridge')) {
            void openCashDrawerWeb(thermalPrinterConfig)
                .then(() => fiscalApi.logCashDrawerOpen('sale', completedSale?.sale_id).catch(() => {}))
                .catch(() => {});
        }
    }, [currentUser?.currency, storeSettings?.currency, storeSettings?.receipt_business_name, storeSettings?.receipt_footer, thermalPrinterConfig]);

    const scaleBarcodeConfig: ScaleBarcodeConfig = useMemo(
        () => normalizeScaleBarcodeConfig(storeSettings?.scale_barcode_config, storeSettings?.currency || currentUser?.currency),
        [storeSettings?.scale_barcode_config, storeSettings?.currency, currentUser?.currency],
    );

    const showScanFeedback = useCallback((tone: 'ok' | 'scale' | 'error', title: string, detail: string) => {
        setLastScanFeedback({ tone, title, detail });
        if (scannerSoundOn) playPosScanBeep(tone);
        if (scanFeedbackTimerRef.current) clearTimeout(scanFeedbackTimerRef.current);
        scanFeedbackTimerRef.current = setTimeout(() => setLastScanFeedback(null), 4500);
    }, [scannerSoundOn]);

    const addScaleProductToCart = (product: any, parsed: ReturnType<typeof parseScaleBarcode>, variant?: any) => {
        if (!parsed) return false;
        if (product?.is_sold_out) {
            showScanFeedback('error', product.name, 'Indiqué épuisé par la cuisine.');
            return false;
        }
        const normalizedProduct = normalizeProductMeasurement(product);
        const basePrice = variant ? variantSellingPrice(product, variant) : Number(product.selling_price || 0);
        const availableStock = variant ? Number(variant.quantity || 0) : Number(product.quantity || 0);

        if (parsed.mode === 'weight') {
            try {
                const targetUnit = parsed.unit === 'g' ? 'g' : 'kg';
                const payload = buildSaleMeasurementPayload(normalizedProduct, parsed.value, targetUnit);
                if (requiresFinishedStock(product) && payload.quantity > availableStock) {
                    showScanFeedback('error', product.name, `Stock insuffisant (${formatMeasurementQuantity(availableStock, normalizedProduct.pricing_unit)} disponible).`);
                    return false;
                }
                const labelPrice = Math.round(basePrice * payload.quantity * 100) / 100;
                setCart((current) => [
                    ...current,
                    {
                        ...normalizedProduct,
                        variant_id: variant?.variant_id || undefined,
                        variant_name: variant?.name || undefined,
                        variant_sku: variant?.sku || undefined,
                        selling_price: basePrice,
                        cart_key: createCartKey('draft'),
                        quantity: payload.quantity,
                        sold_quantity_input: payload.sold_quantity_input,
                        sold_unit: payload.sold_unit,
                        measurement_type: payload.measurement_type,
                        pricing_unit: payload.pricing_unit,
                        item_notes: `Balance PLU ${parsed.plu}`,
                        persisted: false,
                    },
                ]);
                showScanFeedback(
                    'scale',
                    variant ? `${product.name} — ${variant.name}` : product.name,
                    `${formatMeasurementQuantity(parsed.value, targetUnit)} · ${formatCurrency(labelPrice)}`,
                );
                return true;
            } catch (err: any) {
                showScanFeedback('error', product.name, err?.message || 'Unité de poids incompatible avec la fiche produit.');
                return false;
            }
        }

        // Mode prix : étiquette balance indiquant le montant à encaisser
        const decodedPrice = parsed.value;
        if (isWeightedProduct(normalizedProduct) && basePrice > 0) {
            const estQty = Math.max(0.001, Math.round((decodedPrice / basePrice) * 1000) / 1000);
            const exactUnitPrice = Math.round((decodedPrice / estQty) * 100) / 100;
            setCart((current) => [
                ...current,
                {
                    ...normalizedProduct,
                    variant_id: variant?.variant_id || undefined,
                    variant_name: variant?.name || undefined,
                    variant_sku: variant?.sku || undefined,
                    selling_price: exactUnitPrice,
                    cart_key: createCartKey('draft'),
                    quantity: estQty,
                    sold_quantity_input: estQty,
                    sold_unit: normalizedProduct.pricing_unit || normalizedProduct.unit || 'kg',
                    measurement_type: normalizedProduct.measurement_type,
                    pricing_unit: normalizedProduct.pricing_unit,
                    item_notes: `Étiquette balance ${formatCurrency(decodedPrice)} (PLU ${parsed.plu})`,
                    persisted: false,
                },
            ]);
            showScanFeedback(
                'scale',
                variant ? `${product.name} — ${variant.name}` : product.name,
                `Prix étiquette ${formatCurrency(decodedPrice)} (~${formatMeasurementQuantity(estQty, normalizedProduct.pricing_unit)})`,
            );
            return true;
        }

        setCart((current) => [
            ...current,
            {
                ...normalizedProduct,
                variant_id: variant?.variant_id || undefined,
                variant_name: variant?.name || undefined,
                variant_sku: variant?.sku || undefined,
                selling_price: decodedPrice,
                cart_key: createCartKey('draft'),
                quantity: 1,
                item_notes: `Étiquette balance (PLU ${parsed.plu})`,
                persisted: false,
            },
        ]);
        showScanFeedback(
            'scale',
            variant ? `${product.name} — ${variant.name}` : product.name,
            `Prix étiquette ${formatCurrency(decodedPrice)}`,
        );
        return true;
    };

    const handleBarcodeScanned = (sku: string) => {
        const code = String(sku || '').trim();
        if (!code) return;
        const matchesCode = (p: any) => p?.sku === code || p?.barcode === code
            || activeVariants(p).some((variant: any) => variant?.sku === code || variant?.barcode === code);
        const addScanned = (product: any) => {
            const variant = activeVariants(product).find(
                (entry: any) => entry?.sku === code || entry?.barcode === code,
            );
            addToCart(product, variant);
            const displayPrice = variant ? variantSellingPrice(product, variant) : Number(product.selling_price || 0);
            showScanFeedback('ok', variant ? `${product.name} — ${variant.name}` : product.name, `+1 · ${formatCurrency(displayPrice)}`);
        };
        const list = Array.isArray(allProducts) ? allProducts : [];
        const exactProduct = list.find(matchesCode);
        if (exactProduct) {
            addScanned(exactProduct);
            return;
        }
        // Priorité secondaire : étiquette balance EAN-13 (préfixes 20-29)
        const parsedScale = parseScaleBarcode(code, scaleBarcodeConfig, storeSettings?.currency || currentUser?.currency);
        if (parsedScale) {
            const pluHit = findProductForScalePlu(list, parsedScale);
            if (pluHit?.ambiguous) {
                showScanFeedback('error', `PLU ${parsedScale.plu} ambigu`, 'Plusieurs produits partagent ce code PLU dans cette boutique.');
                return;
            }
            if (pluHit?.product) {
                addScaleProductToCart(pluHit.product, parsedScale, pluHit.variant);
                return;
            }
        }
        if (catalogTruncated) {
            const queryTerm = parsedScale ? parsedScale.plu_normalized : code;
            productsApi.list(undefined, 0, 20, undefined, restaurantMode ? true : undefined, queryTerm)
                .then((res: any) => {
                    const items = ((res?.items || res || []) as any[]).filter((p) => p?.is_active !== false);
                    const foundExact = items.find(matchesCode);
                    if (foundExact) {
                        addScanned(foundExact);
                        return;
                    }
                    if (parsedScale) {
                        const hit = findProductForScalePlu(items, parsedScale);
                        if (hit?.product && !hit.ambiguous) {
                            addScaleProductToCart(hit.product, parsedScale, hit.variant);
                            return;
                        }
                    }
                    showScanFeedback('error', 'Code introuvable', parsedScale ? `PLU balance ${parsedScale.plu} introuvable.` : `Code ${code} inconnu.`);
                })
                .catch(() => {
                    showScanFeedback('error', 'Scan non abouti', `Impossible de rechercher ${code}.`);
                });
            return;
        }
        showScanFeedback('error', 'Code introuvable', parsedScale ? `PLU balance ${parsedScale.plu} non associé à un produit.` : `Code ${code} inconnu.`);
    };

    // Écouteur global lecteur USB / Bluetooth (keyboard wedge)
    useEffect(() => {
        if (!scannerGunMode || restaurantMode) return;
        const onKeyDown = (event: KeyboardEvent) => {
            if (isScannerOpen || showReaderSetupModal || isCustomerModalOpen || isReceiptOpen || showWeightedModal || showChangeCalc || showLineDiscount || Boolean(customizingProduct) || Boolean(variantPickerProduct)) {
                return;
            }
            if (event.ctrlKey || event.altKey || event.metaKey) return;
            const target = event.target as HTMLElement | null;
            const tag = target?.tagName?.toLowerCase();
            const isPosSearchInput = target?.id === 'pos-search-input';
            if ((tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable) && !isPosSearchInput) {
                return;
            }
            const now = Date.now();
            const gap = now - wedgeBufferRef.current.lastTs;
            if (event.key === 'Enter' || event.key === 'Tab') {
                const candidate = wedgeBufferRef.current.value.trim();
                wedgeBufferRef.current = { value: '', lastTs: 0 };
                if (candidate.length >= 4 && gap < 120) {
                    event.preventDefault();
                    if (isPosSearchInput) setSearch('');
                    handleBarcodeScanned(candidate);
                }
                return;
            }
            if (event.key.length === 1) {
                if (gap > 65) {
                    wedgeBufferRef.current = { value: event.key, lastTs: now };
                } else {
                    wedgeBufferRef.current = { value: wedgeBufferRef.current.value + event.key, lastTs: now };
                }
            }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    });

    useEffect(() => {
        const query = search.trim();
        if (!catalogTruncated || query.length < 2) {
            setRemoteSearchProducts([]);
            return;
        }
        let cancelled = false;
        const timer = setTimeout(() => {
            productsApi.list(undefined, 0, 50, undefined, restaurantMode ? true : undefined, query)
                .then((res: any) => {
                    if (!cancelled) setRemoteSearchProducts(((res?.items || res || []) as any[]).filter((p) => p?.is_active !== false));
                })
                .catch(() => { if (!cancelled) setRemoteSearchProducts([]); });
        }, 350);
        return () => { cancelled = true; clearTimeout(timer); };
    }, [catalogTruncated, restaurantMode, search]);

    const handleCancelLastSale = async () => {
        if (!lastSale?.sale_id || lastSale?.status === 'cancelled') return;

        const confirmed = window.confirm(
            t('pos.cancel_sale_confirm', {
                defaultValue: 'Annuler cette vente et remettre le stock en place ?',
            }),
        );
        if (!confirmed) return;

        try {
            setCancellingLastSale(true);
            const cancelledSale = await salesApi.cancel(lastSale.sale_id);
            setLastSale(cancelledSale);
            const prodsRes = await productsApi.list(undefined, 0, 500);
            setAllProducts(prodsRes.items || prodsRes);
            setProductTotal(Number(prodsRes?.total ?? (prodsRes.items || prodsRes).length));
            if (restaurantMode) {
                tablesApi.list().then(res => setTableList(Array.isArray(res) ? res : [])).catch(() => {});
            }
            window.alert(
                t('pos.cancel_sale_success', {
                    defaultValue: 'La vente a été annulée et le stock a été remis à jour.',
                }),
            );
        } catch (err: any) {
            window.alert(
                err?.message || t('pos.cancel_sale_error', { defaultValue: 'Impossible d’annuler cette vente pour le moment.' }),
            );
        } finally {
            setCancellingLastSale(false);
        }
    };

    const loadOpenTableOrder = async (table: any | null) => {
        setSelectedTable(table);
        setOpenOrderId(null);
        setPaidAmount(0);
        setCart([]);
        if (!table) return;
        if (table.status === 'occupied' && table.current_sale_id) {
            setLoadingTableOrder(true);
            try {
                const order = await restaurantOrders.getTableOrder(table.table_id);
                if (order && order.items?.length > 0) {
                    // Map server items back to cart format
                    const cartItems = order.items
                        .map((item: any, idx: number) => ({ item, idx }))
                        .filter(({ item }: any) => !item.voided)
                        .map(({ item, idx }: any) => {
                            const prod = allProducts.find(p => p.product_id === item.product_id);
                            const itemPrice = item.selling_price ?? item.price ?? prod?.selling_price ?? 0;
                            return {
                                cart_key: createCartKey('persisted'),
                                item_index: idx,
                                product_id: item.product_id,
                                name: item.product_name || prod?.name || item.product_id,
                                variant_id: item.variant_id || undefined,
                                variant_name: item.variant_name || undefined,
                                variant_sku: item.variant_sku || undefined,
                                selling_price: itemPrice,
                                tax_rate: item.tax_rate ?? prod?.tax_rate,
                                quantity: item.quantity,
                                sold_quantity_input: item.sold_quantity_input ?? item.quantity,
                                sold_unit: item.sold_unit,
                                pricing_unit: item.pricing_unit ?? prod?.pricing_unit,
                                measurement_type: item.measurement_type ?? prod?.measurement_type,
                                unit: prod?.unit,
                                display_unit: prod?.display_unit ?? prod?.unit,
                                image: prod?.image,
                                item_notes: item.item_notes || '',
                                selected_modifiers: item.selected_modifiers || [],
                                combo_choices: item.combo_choices || [],
                                station: item.station || prod?.kitchen_station,
                                persisted: true,
                            };
                        });
                    setCart(cartItems);
                    setOpenOrderId(order.sale_id);
                    setPaidAmount(Number(order.paid_amount || 0));
                    if (order.covers) { setCovers(order.covers); setCoversTouched(true); }
                }
            } catch {
                // Table occupied but no open order found — just proceed with empty cart
            } finally {
                setLoadingTableOrder(false);
            }
        }
    };

    const handleTableSelect = async (tableId: string) => {
        const table = tableList.find(t => t.table_id === tableId) || null;
        await loadOpenTableOrder(table);
    };

    const loadedProductIds = new Set((Array.isArray(allProducts) ? allProducts : []).map((p) => p.product_id));
    const searchableProducts = search.trim()
        ? [...(Array.isArray(allProducts) ? allProducts : []), ...remoteSearchProducts.filter((p) => !loadedProductIds.has(p.product_id))]
        : (Array.isArray(allProducts) ? allProducts : []);
    const filteredProducts = searchableProducts.filter(p => {
        if (p.product_type === 'raw_material') return false; // Exclure les ingrédients du POS
        const matchesSearch = (p.name || '').toLowerCase().includes(search.toLowerCase()) ||
            p.sku?.toLowerCase().includes(search.toLowerCase());
        const matchesCategory = !selectedCategory || p.category_id === selectedCategory;
        return matchesSearch && matchesCategory;
    });

    const displayProducts = (Array.isArray(filteredProducts) ? filteredProducts : []).filter((p: any) => !restaurantMode || p.is_menu_item);

    const posSteps: GuideStep[] = restaurantMode ? [
        {
            title: t('guide.pos.role_title', "Rôle du terminal"),
            content: t('guide.pos.role_content_resto', "Le terminal de vente restaurant permet de gérer les commandes par table ou à emporter. Vous envoyez les plats en cuisine, ajoutez des articles en cours de service et clôturez l'addition en fin de table."),
        },
        {
            title: t('guide.pos.resto_menu_title', "Sélection des plats"),
            content: t('guide.pos.resto_menu_content', "Parcourez le menu par catégorie ou utilisez la barre de recherche. Cliquez sur un plat pour l'ajouter à la commande."),
            details: [
                { label: t('guide.pos.search', "Barre de recherche"), description: t('guide.pos.search_desc', "Tapez le nom d'un plat pour filtrer la liste en temps réel."), type: 'filter' },
                { label: t('guide.pos.categories', "Filtres de catégorie"), description: t('guide.pos.categories_desc', "Cliquez sur une catégorie (entrées, plats, desserts, boissons…) pour afficher uniquement ces articles."), type: 'filter' },
            ],
        },
        {
            title: t('guide.pos.resto_cart_title', "Commande en cours"),
            content: t('guide.pos.resto_cart_content', "Les plats déjà envoyés en cuisine apparaissent verrouillés. Vous pouvez toujours ajouter de nouveaux articles. Les lignes verrouillées ne peuvent pas être modifiées pour garder la cohérence avec la cuisine."),
            details: [
                { label: t('guide.pos.qty_controls', "Boutons + / −"), description: t('guide.pos.qty_controls_desc', "Ajustez la quantité d'un article non encore envoyé. Un article à 0 est supprimé du panier."), type: 'button' },
                { label: t('guide.pos.send_kitchen', "Envoyer en cuisine"), description: t('guide.pos.send_kitchen_desc', "Envoie les nouveaux plats à l'écran cuisine. Ces lignes deviennent alors verrouillées."), type: 'button' },
                { label: t('guide.pos.table_selector', "Sélecteur de table"), description: t('guide.pos.table_selector_desc', "Attribuez la commande à une table ou laissez en 'à emporter'."), type: 'button' },
            ],
        },
        {
            title: t('guide.pos.resto_checkout_title', "Clôture et paiement"),
            content: t('guide.pos.resto_checkout_content', "Quand la table est prête à payer, sélectionnez le mode de règlement et validez. Le stock des ingrédients est mis à jour automatiquement."),
            details: [
                { label: t('guide.pos.payment_cash', "Espèces"), description: t('guide.pos.payment_cash_desc', "Calculatrice de monnaie intégrée : saisissez le montant remis pour voir le rendu de monnaie."), type: 'button' },
                { label: t('guide.pos.payment_card', "Carte"), description: t('guide.pos.payment_card_desc', "Paiement par carte bancaire ou TPE."), type: 'button' },
                { label: t('guide.pos.payment_mobile', "Mobile Money"), description: t('guide.pos.payment_mobile_desc', "Wave ou Orange Money, uniquement s’ils sont configurés au Sénégal"), type: 'button' },
                { label: t('guide.pos.split_pay', "Paiement partagé"), description: t('guide.pos.split_pay_desc', "Divisez la note entre plusieurs modes de paiement ou plusieurs clients."), type: 'button' },
            ],
        },
    ] : [
        {
            title: t('guide.pos.role_title', "Rôle du terminal de vente"),
            content: t('guide.pos.role_content', "Le POS (Point of Sale) est l'écran d'encaissement. Il est divisé en deux zones : à gauche le catalogue produits, à droite le panier et le paiement. Chaque vente validée met à jour le stock automatiquement."),
        },
        {
            title: t('guide.pos.products_title', "Catalogue produits (gauche)"),
            content: t('guide.pos.products_content', "La partie gauche liste tous vos produits actifs. Cliquez sur un produit pour l'ajouter au panier."),
            details: [
                { label: t('guide.pos.search', "Barre de recherche"), description: t('guide.pos.search_desc', "Recherchez un produit par nom, SKU ou code-barres. La liste se filtre à chaque caractère saisi."), type: 'filter' },
                { label: t('guide.pos.scan_btn', "Lecteur USB / Bluetooth & Balances EAN-13"), description: t('guide.pos.scan_btn_desc', "Activez la pilule « Lecteur » pour scanner sans cliquer dans un champ. Les étiquettes poids-prix des balances (EAN-13 préfixes 20 à 29) sont décodées automatiquement avec ajout direct du poids ou du prix au panier."), type: 'button' },
                { label: trWeb('web_text.imprimante_de_tickets_tiroir_caisse_4e9bc2', 'Imprimante de tickets & Tiroir-caisse'), description: trWeb('web_text.configurez_votre_imprimante_58_ou_80_153e68', 'Configurez votre imprimante 58 ou 80 mm et votre tiroir-caisse dans Réglages → Boutique → Matériel de caisse. Chaque ouverture manuelle est enregistrée dans le journal de caisse.'), type: 'button' },
                { label: t('guide.pos.category_chips', "Filtres de catégorie"), description: t('guide.pos.category_chips_desc', "Cliquez sur une catégorie pour afficher uniquement ses produits. Cliquez sur 'Tous' pour tout afficher."), type: 'filter' },
                { label: t('guide.pos.product_card', "Carte produit"), description: t('guide.pos.product_card_desc', "Affiche le nom, le prix et le stock disponible. Un produit en rupture est grisé et ne peut pas être vendu."), type: 'card' },
            ],
        },
        {
            title: t('guide.pos.cart_title', "Panier (droite)"),
            content: t('guide.pos.cart_content', "La partie droite affiche les articles sélectionnés, le sous-total, les remises et le total à payer."),
            details: [
                { label: t('guide.pos.qty_controls', "Boutons + / −"), description: t('guide.pos.qty_controls_desc', "Modifiez la quantité d'un article. Mettre à 0 supprime la ligne."), type: 'button' },
                { label: t('guide.pos.delete_line', "Icône 🗑️"), description: t('guide.pos.delete_line_desc', "Supprime la ligne du panier."), type: 'button' },
                { label: t('guide.pos.line_discount', "Remise ligne"), description: t('guide.pos.line_discount_desc', "Cliquez sur le prix d'une ligne pour appliquer une remise en % ou en montant fixe sur cet article uniquement."), type: 'button' },
                { label: t('guide.pos.global_discount', "Remise globale"), description: t('guide.pos.global_discount_desc', "Appliquez une remise sur l'ensemble du panier."), type: 'button' },
                { label: t('guide.pos.customer', "Sélecteur de client"), description: t('guide.pos.customer_desc', "Associez la vente à un client pour créditer ses points de fidélité et suivre son historique."), type: 'button' },
                { label: t('guide.pos.add_customer', "Nouveau client (+)"), description: t('guide.pos.add_customer_desc', "Créez un client à la volée sans quitter le POS."), type: 'button' },
            ],
        },
        {
            title: t('guide.pos.payment_title', "Paiement et validation"),
            content: t('guide.pos.payment_content', "Choisissez le mode de paiement et validez la vente. Le stock est décrédité instantanément."),
            details: [
                { label: t('guide.pos.payment_cash', "Espèces"), description: t('guide.pos.payment_cash_desc', "Ouvre la calculatrice de monnaie : entrez le montant reçu pour afficher le rendu."), type: 'button' },
                { label: t('guide.pos.payment_card', "Carte"), description: t('guide.pos.payment_card_desc', "Paiement par carte / TPE."), type: 'button' },
                { label: t('guide.pos.payment_mobile', "Mobile Money"), description: t('guide.pos.payment_mobile_desc', "Wave ou Orange Money, uniquement s’ils sont configurés au Sénégal."), type: 'button' },
                { label: t('guide.pos.split_pay', "Paiement partagé"), description: t('guide.pos.split_pay_desc', "Permet de régler avec plusieurs modes de paiement (ex : partie en cash, partie en mobile money)."), type: 'button' },
                { label: t('guide.pos.validate_btn', "Bouton Valider la vente"), description: t('guide.pos.validate_btn_desc', "Confirme la transaction, met à jour le stock, enregistre la vente et propose d'imprimer ou partager le reçu."), type: 'button' },
                { label: t('guide.pos.receipt', "Reçu numérique"), description: t('guide.pos.receipt_desc', "Après validation, un reçu s'affiche. Vous pouvez le partager via WhatsApp, SMS ou l'imprimer."), type: 'info' },
                { label: t('guide.pos.cancel_tip', "Annuler une vente"), description: t('guide.pos.cancel_tip_desc', "Pour annuler une vente déjà validée, allez dans Comptabilité > onglet Ventes et cliquez sur Annuler."), type: 'tip' },
            ],
        },
    ];

    if (loading && allProducts.length === 0) {
        return (
            <div className="flex-1 flex items-center justify-center bg-background">
                <div className="w-12 h-12 border-4 border-primary/20 border-t-primary rounded-full animate-spin"></div>
            </div>
        );
    }

    return (
        <div className="flex h-full min-h-0 flex-1 overflow-hidden bg-slate-950">
            <ScreenGuide guideKey="pos_tour" steps={posSteps} />
            {/* Products Column */}
            <div className="flex-1 flex flex-col p-6 min-w-0 min-h-0">
                <header className="mb-6 flex gap-4 items-center">
                    <div className="flex-1 relative" id="pos-search">
                        <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-500" size={20} />
                        <input
                            id="pos-search-input"
                            type="text"
                            placeholder={restaurantMode ? trWeb('web_text.rechercher_un_plat_une_boisson_une_f42178', 'Rechercher un plat, une boisson, une formule...') : trWeb('web_text.rechercher_ou_scanner_un_produit_etiquette_d1cf3d', 'Rechercher ou scanner un produit / étiquette balance…')}
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            onKeyDown={(e) => {
                                if (e.key === 'Enter' && search.trim().length >= 4 && !restaurantMode) {
                                    e.preventDefault();
                                    const scanned = search.trim();
                                    setSearch('');
                                    handleBarcodeScanned(scanned);
                                }
                            }}
                            className="w-full bg-white/5 border border-white/10 rounded-2xl py-4 pl-12 pr-4 text-white focus:outline-none focus:border-primary/50 focus:ring-1 focus:ring-primary/50 transition-all text-sm font-medium"
                        />
                    </div>
                    {!restaurantMode && (
                        <>
                            <button
                                type="button"
                                onClick={() => {
                                    setReaderTestInput('');
                                    setReaderTestLastCode(null);
                                    setShowReaderSetupModal(true);
                                }}
                                className={`inline-flex items-center gap-2 px-3.5 py-3.5 rounded-2xl border text-xs font-black whitespace-nowrap transition-all ${
                                    scannerGunMode
                                        ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200'
                                        : 'border-white/10 bg-white/5 text-slate-400 hover:text-white'
                                }`}
                                title="Configurer ou tester un lecteur USB / Bluetooth"
                            >
                                <span className={`h-2 w-2 rounded-full ${scannerGunMode ? 'bg-emerald-400 animate-pulse' : 'bg-slate-500'}`} />
                                <ScanBarcode size={18} />
                                Lecteur
                            </button>
                            <button
                                type="button"
                                onClick={() => {
                                    const next = !scannerSoundOn;
                                    setScannerSoundOn(next);
                                    if (typeof window !== 'undefined') window.localStorage.setItem('stockman_pos_scan_sound', next ? '1' : '0');
                                }}
                                className="p-3.5 rounded-2xl border border-white/10 bg-white/5 text-slate-300 hover:text-white hover:bg-white/10 transition-colors"
                                title={scannerSoundOn ? trWeb('web_text.couper_le_bip_de_scan_4cd592', 'Couper le bip de scan') : trWeb('web_text.activer_le_bip_de_scan_bd7b0d', 'Activer le bip de scan')}
                            >
                                {scannerSoundOn ? <Volume2 size={18} /> : <VolumeX size={18} />}
                            </button>
                            <button
                                onClick={() => setIsScannerOpen(true)}
                                className="p-3.5 glass-card text-primary hover:bg-white/10 transition-colors"
                                title={trWeb('web_text.scanner_avec_la_camera_604c4b', 'Scanner avec la caméra')}
                            >
                                <Scan size={20} />
                            </button>
                        </>
                    )}
                    {thermalPrinterConfig.cash_drawer_enabled && (
                        <button
                            type="button"
                            onClick={() => {
                                void openCashDrawerWeb(thermalPrinterConfig)
                                    .then(() => {
                                        void fiscalApi.logCashDrawerOpen('manual').catch(() => {});
                                        showScanFeedback('ok', 'Tiroir-caisse', 'Impulsion envoyée (journalisée dans le JET).');
                                    })
                                    .catch((err: any) => {
                                        showScanFeedback('error', 'Tiroir-caisse', err?.message || 'Ouverture impossible.');
                                    });
                            }}
                            className="inline-flex items-center gap-1.5 px-3 py-3 rounded-2xl border border-amber-500/30 bg-amber-500/10 text-amber-200 hover:bg-amber-500/20 text-xs font-black whitespace-nowrap transition-all"
                            title={trWeb('web_text.ouvrir_le_tiroir_caisse_rj11_journalise_36c235', 'Ouvrir le tiroir-caisse RJ11 (journalisé dans le JET)')}
                        >
                            <Box size={16} />
                            Tiroir
                        </button>
                    )}
                    <button
                        type="button"
                        onClick={() => {
                            const next = !trainingMode;
                            setTrainingMode(next);
                            void fiscalApi.setTrainingMode(next).catch(() => {});
                        }}
                        className={`px-3 py-3 rounded-2xl border text-xs font-black uppercase tracking-wider whitespace-nowrap transition-all ${
                            trainingMode
                                ? 'border-rose-500 bg-rose-500/20 text-rose-200'
                                : 'border-white/10 bg-white/5 text-slate-400 hover:text-white'
                        }`}
                        title={trWeb('web_text.activer_ou_desactiver_le_mode_formation_6e73c8', 'Activer ou désactiver le mode formation (tickets factices hors comptabilité)')}
                    >
                        {trainingMode ? 'Formation active' : 'Mode formation'}
                    </button>
                </header>
                {trainingMode && (
                    <div className="mb-4 rounded-xl border-2 border-dashed border-rose-500/70 bg-rose-500/15 px-4 py-2 text-center text-xs font-black uppercase tracking-wider text-rose-200">
                        {trWeb('web_text.mode_formation_tickets_factices_hors_comptabilit_4c0863', 'MODE FORMATION — TICKETS FACTICES (HORS COMPTABILITÉ ET HORS STOCK)')} </div>
                )}
                {lastScanFeedback && (
                    <div
                        className={`mb-4 flex items-center justify-between gap-3 rounded-2xl border px-4 py-2.5 text-xs transition-all ${
                            lastScanFeedback.tone === 'scale'
                                ? 'border-teal-500/40 bg-teal-500/15 text-teal-100'
                                : lastScanFeedback.tone === 'ok'
                                    ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-100'
                                    : 'border-amber-500/40 bg-amber-500/15 text-amber-100'
                        }`}
                    >
                        <div className="flex items-center gap-2.5 min-w-0">
                            {lastScanFeedback.tone === 'scale' ? (
                                <span className="inline-flex items-center gap-1 rounded-full bg-teal-500/25 px-2 py-0.5 text-[10px] font-black uppercase tracking-wider text-teal-200 shrink-0">
                                    <Scale size={11} /> Balance
                                </span>
                            ) : lastScanFeedback.tone === 'ok' ? (
                                <CheckCircle size={15} className="text-emerald-300 shrink-0" />
                            ) : (
                                <X size={15} className="text-amber-300 shrink-0" />
                            )}
                            <span className="font-bold truncate">{lastScanFeedback.title}</span>
                            <span className="opacity-75 truncate">{lastScanFeedback.detail}</span>
                        </div>
                        <button
                            type="button"
                            onClick={() => setLastScanFeedback(null)}
                            className="p-1 opacity-70 hover:opacity-100"
                            aria-label={trWeb('web_text.fermer_la_notification_de_scan_d7cad1', 'Fermer la notification de scan')}
                        >
                            <X size={14} />
                        </button>
                    </div>
                )}

                <div className="flex gap-2 overflow-x-auto pb-4 mb-2 custom-scrollbar no-scrollbar">
                    <button
                        onClick={() => setSelectedCategory(null)}
                        className={`px-6 py-2 rounded-xl whitespace-nowrap transition-all font-black text-xs uppercase tracking-widest ${!selectedCategory ? 'bg-primary text-white shadow-lg shadow-primary/20' : 'bg-white/5 text-slate-400 hover:text-white border border-white/5'}`}
                    >
                        {trWeb('web_text.tous_b97ae3', 'Tous')} </button>
                    {(Array.isArray(categoriesList) ? categoriesList : []).map(cat => (
                        <button
                            key={cat.category_id}
                            onClick={() => setSelectedCategory(cat.category_id)}
                            className={`px-6 py-2 rounded-xl whitespace-nowrap transition-all font-black text-xs uppercase tracking-widest ${selectedCategory === cat.category_id ? 'bg-primary text-white shadow-lg shadow-primary/20' : 'bg-white/5 text-slate-400 hover:text-white border border-white/5'}`}
                        >
                            {cat.name}
                        </button>
                    ))}
                </div>

                <div className="flex-1 overflow-y-auto pr-2 custom-scrollbar">
                    <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5 gap-4">
                        {displayProducts.map((p) => (
                            <button
                                key={p.product_id}
                                onClick={() => addToCart(p)}
                                disabled={Boolean(p.is_sold_out) || (requiresFinishedStock(p) && p.quantity <= 0)}
                                className={`glass-card p-4 flex flex-col h-full hover:border-primary/50 hover:bg-white/5 transition-all text-left relative overflow-hidden group ${(Boolean(p.is_sold_out) || (requiresFinishedStock(p) && p.quantity <= 0)) ? 'opacity-40 grayscale' : ''}`}
                            >
                                <div className="aspect-square rounded-xl bg-white/5 mb-3 flex items-center justify-center overflow-hidden">
                                    {p.image ? (
                                        <img src={p.image} className="w-full h-full object-cover" alt={p.name} />
                                    ) : (
                                        <div className="text-3xl font-black text-white/10">{(p.name || '?').charAt(0)}</div>
                                    )}
                                </div>
                                <h3 className="text-sm font-bold text-white mb-1 line-clamp-2">{p.name}</h3>
                                {activeVariants(p).length > 0 && (
                                    <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                                        {activeVariants(p).length} variantes
                                    </p>
                                )}
                                {restaurantMode && (
                                    <div className="mb-2 space-y-2">
                                        <span className={`inline-flex px-2 py-1 rounded-full text-[10px] font-black uppercase tracking-wider ${getProductionModeClasses(p)}`}>
                                            {getProductionModeLabel(p)}
                                        </span>
                                        <div className="text-[10px] text-slate-400">
                                            {t('restaurant.station_label', 'Station')}: {p.kitchen_station || 'plat'}{p.linked_recipe_id ? ` · ${t('restaurant.recipe_linked', 'Recette liée')}` : ''}
                                        </div>
                                    </div>
                                )}
                                <div className="flex justify-between items-end mt-auto">
                                    <span className="text-primary font-black text-base">
                                        {formatCurrency(p.selling_price)}
                                        {isWeightedProduct(p) ? ` / ${formatMeasurementQuantity(1, p.pricing_unit || p.unit).split(' ')[1]}` : ''}
                                    </span>
                                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${p.is_sold_out ? 'bg-rose-500/25 text-rose-300' : (requiresFinishedStock(p) && p.quantity < 5) ? 'bg-rose-500/20 text-rose-400' : restaurantMode && !requiresFinishedStock(p) ? 'bg-sky-500/20 text-sky-300' : 'bg-white/5 text-slate-500'}`}>
                                        {p.is_sold_out ? trWeb('web_text.epuise_c9df52', 'Épuisé') : requiresFinishedStock(p) ? `${p.quantity} ${t('pos.menu_stock_label', 'en stock')}` : t('pos.made_to_order_stock_label', 'à la commande')}
                                    </span>
                                </div>
                            </button>
                        ))}
                    </div>
                </div>

                {/* Sticky tablet/mobile bar under 1024px so cart & checkout are always reachable */}
                <div className="lg:hidden mt-4 pt-3 border-t border-white/10 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                        <p className="text-[11px] font-bold text-slate-400">
                            {cart.reduce((s, i) => s + (i.quantity || 1), 0)} {restaurantMode ? 'plat(s)' : 'article(s)'}
                            {selectedTable ? ` · ${selectedTable.name}` : ''}
                        </p>
                        <p className="text-lg font-black text-white">{formatCurrency(calculateTotal())}</p>
                    </div>
                    <button
                        type="button"
                        onClick={() => setMobileCartOpen(true)}
                        className="btn-primary px-5 py-3 rounded-2xl text-sm font-black flex items-center gap-2 shrink-0"
                    >
                        {restaurantMode ? <Utensils size={16} /> : <ShoppingCart size={16} />}
                        {restaurantMode ? 'Voir l’addition' : trWeb('web_text.voir_le_panier_c4a8a3', 'Voir le panier')}
                    </button>
                </div>
            </div>

            {/* Backdrop for < 1024px cart drawer */}
            {mobileCartOpen && (
                <div
                    className="fixed inset-0 z-40 bg-black/70 backdrop-blur-sm lg:hidden"
                    onClick={() => setMobileCartOpen(false)}
                />
            )}

            {/* Cart Column (always visible on lg+, slide-over drawer on < 1024px) */}
            <div className={`pos-cart-panel ${mobileCartOpen ? 'fixed inset-y-0 right-0 z-50 flex w-full max-w-[450px]' : 'hidden lg:flex w-[450px]'} bg-surface/95 border-l border-white/10 flex-col p-6 backdrop-blur-3xl overflow-y-auto custom-scrollbar shadow-[-24px_0_80px_-60px_rgba(0,0,0,0.95)]`} id="pos-cart">
                <div className="flex-1 flex flex-col min-h-0">
                    <div className="flex justify-between items-center mb-4">
                        <div className="min-w-0">
                            <h2 className="text-xl font-black text-white flex items-center gap-2.5 truncate">
                                {restaurantMode ? <Utensils className="text-primary shrink-0" size={20} /> : <ShoppingCart className="text-primary shrink-0" />}
                                {restaurantMode
                                    ? (selectedTable ? `ADDITION · ${selectedTable.name}` : restaurantServiceMode === 'counter' ? 'COMMANDE COMPTOIR' : 'ADDITION')
                                    : 'PANIER'}
                            </h2>
                            {restaurantMode && (
                                <p className="text-[11px] font-semibold text-slate-400 mt-0.5">
                                    {selectedTable
                                        ? `${covers} couvert${covers > 1 ? 's' : ''}${openOrderId ? ' · Commande ouverte' : ''}`
                                        : serviceType === 'takeaway'
                                            ? trWeb('web_text.a_emporter_ffb3b2', 'À emporter')
                                            : serviceType === 'delivery'
                                                ? trWeb('web_text.livraison_5755a8', 'Livraison')
                                                : trWeb('web_text.sur_place_40f4d0', 'Sur place')}
                                </p>
                            )}
                        </div>
                        <div className="flex items-center gap-2">
                            {cart.length > 0 && (
                                <button onClick={() => setCart(current => openOrderId ? current.filter(item => item.persisted) : [])} className="text-[10px] font-black text-rose-400 hover:text-rose-300 uppercase tracking-widest bg-rose-400/10 px-3 py-1 rounded-full">
                                    {trWeb('web_text.vider_139011', 'Vider')} </button>
                            )}
                            <button
                                type="button"
                                onClick={() => setMobileCartOpen(false)}
                                className="lg:hidden p-2 rounded-xl bg-white/5 text-slate-300 hover:text-white"
                                aria-label="Fermer l’addition"
                            >
                                <X size={18} />
                            </button>
                        </div>
                    </div>

                    {/* Customer Section */}
                    <div className="pos-cart-surface rounded-2xl p-4 border border-white/10 mb-6 group relative">
                        {selectedCustomer ? (
                            <div className="flex items-center gap-3">
                                <div className="w-10 h-10 rounded-full bg-primary/20 flex items-center justify-center text-primary">
                                    <User size={20} />
                                </div>
                                <div className="flex-1">
                                    <p className="text-white font-bold text-sm">{selectedCustomer.name}</p>
                                    <p className="text-[10px] text-slate-500 uppercase font-black tracking-widest">{selectedCustomer.phone || trWeb('web_text.sans_telephone_2bb42f', 'Sans téléphone')}</p>
                                </div>
                                <button onClick={() => setSelectedCustomer(null)} className="p-2 hover:bg-white/10 rounded-lg text-slate-500">
                                    <X size={16} />
                                </button>
                            </div>
                        ) : (
                            <div className="flex gap-2">
                                <select
                                    className="flex-1 bg-transparent text-white font-bold outline-none text-xs appearance-none cursor-pointer"
                                    onChange={(e) => setSelectedCustomer(customersList.find(c => c.customer_id === e.target.value) || null)}
                                    value={selectedCustomer?.customer_id || ''}
                                >
                                    <option value="" className="bg-slate-900">{restaurantMode ? 'Client / Ardoise (optionnel)' : t('pos.anonymous_client', 'Client anonyme')}</option>
                                    {customersList.map(c => (
                                        <option key={c.customer_id} value={c.customer_id} className="bg-slate-900">{c.name}</option>
                                    ))}
                                </select>
                                <button
                                    onClick={() => setIsCustomerModalOpen(true)}
                                    className="p-2 text-primary hover:bg-primary/10 rounded-lg transition-colors border border-primary/20"
                                >
                                    <UserPlus size={18} />
                                </button>
                            </div>
                        )}
                    </div>

                    {/* Cart Items */}
                    <div className="flex-1 min-h-32 overflow-y-auto mb-6 pr-2 custom-scrollbar space-y-3">
                        {cart.length === 0 ? (
                            <div className="pos-cart-empty h-full flex flex-col items-center justify-center rounded-3xl border border-dashed border-white/10 bg-white/[0.03] px-6 text-center text-slate-400">
                                <div className="mb-4 flex h-20 w-20 items-center justify-center rounded-full bg-primary/10 text-primary">
                                    {restaurantMode ? <Utensils size={38} strokeWidth={1.6} /> : <ShoppingCart size={40} strokeWidth={1.6} />}
                                </div>
                                <p className="font-black text-xs uppercase tracking-widest text-slate-200">
                                    {restaurantMode ? 'Addition vide' : t('pos.empty_cart')}
                                </p>
                                <p className="mt-2 text-xs leading-5 text-slate-400">
                                    {restaurantMode
                                        ? trWeb('web_text.touchez_un_plat_ou_une_boisson_b9ed5d', 'Touchez un plat ou une boisson dans la carte pour lancer la commande.')
                                        : trWeb('web_text.scannez_un_article_ou_selectionnez_un_124b93', 'Scannez un article ou sélectionnez un produit pour commencer la vente.')}
                                </p>
                            </div>
                        ) : (
                            cart.map((item) => (
                                <div key={item.cart_key || item.product_id} className="pos-cart-item rounded-2xl p-4 border border-white/10 flex flex-col gap-3 group">
                                    <div className="flex justify-between items-start">
                                        <div className="flex-1">
                                            <div className="flex items-center gap-2 flex-wrap">
                                                <p className="text-white font-bold text-sm leading-tight">{item.name}{item.variant_name ? ` — ${item.variant_name}` : ''}</p>
                                                {restaurantMode && (
                                                    <span className={`px-1.5 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wider ${item.persisted ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30' : 'bg-amber-500/15 text-amber-300 border border-amber-500/30'}`}>
                                                        {item.persisted ? trWeb('web_text.en_cuisine_c748fe', 'En cuisine') : trWeb('web_text.a_envoyer_1bb7b6', 'À envoyer')}
                                                    </span>
                                                )}
                                            </div>
                                            <div className="flex items-center gap-2 flex-wrap">
                                                <p className="text-primary font-black text-xs">
                                                    {formatCurrency(item.selling_price)}
                                                    {(isWeightedProduct(item) || item.sold_unit) ? ` / ${formatMeasurementQuantity(1, item.pricing_unit || item.unit).split(' ')[1]}` : ''}
                                                </p>
                                                {(isWeightedProduct(item) || item.sold_unit) && (
                                                    <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                                                        {formatSaleQuantity(item)}
                                                    </p>
                                                )}
                                                {item._base_price && item._base_price !== item.selling_price && (
                                                    <p className="text-slate-500 line-through text-[10px]">{formatCurrency(item._base_price)}</p>
                                                )}
                                            </div>
                                        </div>
                                        <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-all">
                                            <button
                                                onClick={() => {
                                                    if (item.persisted) return;
                                                    setSelectedCartItemId(item.cart_key);
                                                    setShowLineDiscount(true);
                                                }}
                                                disabled={item.persisted}
                                                className="p-1 text-slate-500 hover:text-amber-400 transition-colors" title={trWeb('web_text.remise_ligne_1ec8c8', 'Remise ligne')}>
                                                <Tag size={14} />
                                            </button>
                                            <button
                                                onClick={() => {
                                                    if (item.persisted && openOrderId && typeof item.item_index === 'number') {
                                                        setVoidTargetItem(item);
                                                        setVoidReason('Erreur de saisie');
                                                        setVoidManagerPin('');
                                                    } else {
                                                        deleteFromCart(item.cart_key);
                                                    }
                                                }}
                                                title={item.persisted ? trWeb('web_text.annuler_la_ligne_envoyee_258bf5', 'Annuler la ligne envoyée') : trWeb('web_text.retirer_54ec24', 'Retirer')}
                                                className="p-1 text-slate-600 hover:text-rose-400 transition-all"
                                            >
                                                <Trash2 size={16} />
                                            </button>
                                        </div>
                                    </div>
                                    {restaurantMode && (
                                        <input
                                            type="text"
                                            placeholder={t('pos.kitchen_notes_placeholder', 'Sans gluten, allergie arachide...')}
                                            value={item.item_notes || ''}
                                            onChange={(e) => setCart(current => current.map(ci =>
                                                ci.cart_key === item.cart_key ? { ...ci, item_notes: e.target.value } : ci
                                            ))}
                                            disabled={item.persisted}
                                            className="w-full text-[10px] text-slate-400 bg-transparent border-b border-white/5 outline-none placeholder:text-slate-600 px-1 pb-1"
                                        />
                                    )}
                                    <div className="pos-cart-qty flex justify-between items-center bg-black/20 rounded-xl p-1 border border-white/5">
                                        {(isWeightedProduct(item) || item.sold_unit) ? (
                                            <button
                                                onClick={() => !item.persisted && openWeightedModal(item, item)}
                                                disabled={item.persisted}
                                                className="w-full flex items-center justify-center gap-2 p-2 text-white disabled:opacity-30 disabled:cursor-not-allowed"
                                            >
                                                <span className="text-white font-black text-sm">{formatSaleQuantity(item)}</span>
                                                {!item.persisted && <Tag size={14} />}
                                            </button>
                                        ) : (
                                            <>
                                                <button onClick={() => removeFromCart(item.cart_key)} disabled={item.persisted} className="p-2 hover:bg-white/5 rounded-lg text-white disabled:opacity-30 disabled:cursor-not-allowed">
                                                    <Minus size={14} />
                                                </button>
                                                <span className="text-white font-black text-sm">{item.quantity}</span>
                                                <button onClick={() => addToCart(allProducts.find(p => p.product_id === item.product_id) || item)} disabled={item.persisted} className="p-2 hover:bg-white/5 rounded-lg text-white disabled:opacity-30 disabled:cursor-not-allowed">
                                                    <Plus size={14} />
                                                </button>
                                            </>
                                        )}
                                    </div>
                                </div>
                            ))
                        )}
                    </div>

                    {/* Terminal selector */}
                    {storeSettings?.terminals?.length > 1 && (
                        <div className="pos-cart-surface mb-2 flex items-center gap-2 rounded-xl px-3 py-2 border border-white/10">
                            <span className="text-xs text-slate-400 font-medium shrink-0">{t('pos.terminal_label')}</span>
                            <select
                                value={selectedTerminal}
                                onChange={e => setSelectedTerminal(e.target.value)}
                                className="ml-auto bg-transparent text-white font-bold text-xs outline-none"
                            >
                                <option value="" className="bg-slate-900">{trWeb('web_text.selectionner_7ae1af', '— Sélectionner —')}</option>
                                {storeSettings.terminals.map((t: string) => (
                                    <option key={t} value={t} className="bg-slate-900">{t}</option>
                                ))}
                            </select>
                        </div>
                    )}

                    {/* Restaurant / Fast-food Options Panel */}
                    {restaurantMode && (
                        <div className="pos-cart-surface mt-4 p-4 rounded-2xl border border-white/10 space-y-3">
                            <div className="flex items-center justify-between gap-2">
                                <span className="text-sm font-bold text-white">{restaurantServiceMode === 'counter' ? 'Service comptoir' : t('pos.restaurant_options', 'Options restaurant')}</span>
                                {openOrdersList.length > 0 && (
                                    <select
                                        value={openOrderId || ''}
                                        onChange={(e) => {
                                            const chosen = openOrdersList.find(o => o.sale_id === e.target.value);
                                            if (!chosen) return;
                                            const tbl = chosen.table_id ? tableList.find(t => t.table_id === chosen.table_id) || null : null;
                                            setSelectedTable(tbl);
                                            setOpenOrderId(chosen.sale_id);
                                            if (chosen.covers) { setCovers(chosen.covers); setCoversTouched(true); }
                                            if (chosen.service_type) setServiceType(chosen.service_type);
                                            setCart((chosen.items || []).map((it: any, idx: number) => ({ item: it, idx })).filter(({ item }: any) => !item.voided).map(({ item, idx }: any) => ({
                                                cart_key: createCartKey('persisted'),
                                                item_index: idx,
                                                product_id: item.product_id,
                                                name: item.product_name,
                                                selling_price: item.selling_price ?? 0,
                                                quantity: item.quantity,
                                                item_notes: item.item_notes || '',
                                                selected_modifiers: item.selected_modifiers || [],
                                                combo_choices: item.combo_choices || [],
                                                station: item.station || 'plat',
                                                persisted: true,
                                            })));
                                        }}
                                        className="bg-amber-500/15 border border-amber-500/30 text-amber-300 text-xs font-bold rounded-lg px-2 py-1 outline-none"
                                    >
                                        <option value="" className="bg-slate-900">{trWeb('web_text.en_cours_1b2f36', 'En cours (')}{openOrdersList.length})</option>
                                        {openOrdersList.map((o) => (
                                            <option key={o.sale_id} value={o.sale_id} className="bg-slate-900">
                                                {o.daily_order_number ? `#${String(o.daily_order_number).padStart(2, '0')} · ` : ''}{o.table_name || (o.service_type === 'delivery' ? trWeb('web_text.livraison_5755a8', 'Livraison') : 'Comptoir')}
                                            </option>
                                        ))}
                                    </select>
                                )}
                            </div>
                            <div className="grid grid-cols-3 gap-1.5">
                                {[
                                    { id: 'dine_in' as const, label: trWeb('web_text.sur_place_40f4d0', 'Sur place') },
                                    { id: 'takeaway' as const, label: trWeb('web_text.a_emporter_ffb3b2', 'À emporter') },
                                    { id: 'delivery' as const, label: trWeb('web_text.livraison_5755a8', 'Livraison') },
                                ].map((mode) => (
                                    <button
                                        key={mode.id}
                                        type="button"
                                        onClick={() => {
                                            setServiceType(mode.id);
                                            if (mode.id !== 'dine_in' && selectedTable && !openOrderId) setSelectedTable(null);
                                        }}
                                        className={`py-1.5 rounded-xl text-xs font-bold border transition ${
                                            serviceType === mode.id
                                                ? 'border-primary bg-primary/20 text-primary'
                                                : 'border-white/10 bg-white/5 text-slate-400 hover:border-white/20'
                                        }`}
                                    >
                                        {mode.label}
                                    </button>
                                ))}
                            </div>

                            {/* Table selector */}
                            {restaurantServiceMode !== 'counter' && (
                            <div className="flex flex-col gap-1">
                                <label className="text-xs text-slate-400 flex items-center gap-1">
                                    {t('pos.table_label', 'Table')}
                                    {loadingTableOrder && <span className="text-[10px] text-primary animate-pulse">{t('pos.loading_open_order', 'Chargement commande…')}</span>}
                                    {openOrderId && <span className="text-[10px] text-amber-400 font-bold">• {t('pos.open_order_linked', 'Commande ouverte')}</span>}
                                </label>
                                <select
                                    value={selectedTable?.table_id || ''}
                                    onChange={e => handleTableSelect(e.target.value)}
                                    className="bg-background border border-white/10 rounded-xl p-2.5 text-white text-sm outline-none"
                                >
                                    <option value="">{t('pos.no_table')}</option>
                                    {tableList.map(t => (
                                        <option key={t.table_id} value={t.table_id}>
                                            {t.name} ({t.capacity} pers.) {t.status === 'occupied' ? '🔴' : t.status === 'reserved' ? '🔵' : '🟢'}
                                        </option>
                                    ))}
                                </select>
                            </div>
                            )}

                            {/* Covers */}
                            <div className="flex items-center gap-3">
                                <label className="text-xs text-slate-400 flex-1">{t('restaurant.covers')}</label>
                                <div className="flex items-center gap-2">
                                    <button onClick={() => { setCoversTouched(true); setCovers(c => Math.max(1, c - 1)); }} className="w-7 h-7 rounded-lg bg-white/10 text-white text-sm flex items-center justify-center hover:bg-white/20">-</button>
                                    <span className="text-white font-bold w-6 text-center">{covers}</span>
                                    <button onClick={() => { setCoversTouched(true); setCovers(c => c + 1); }} className="w-7 h-7 rounded-lg bg-white/10 text-white text-sm flex items-center justify-center hover:bg-white/20">+</button>
                                </div>
                            </div>

                            {/* Service charge */}
                            <div className="flex items-center gap-3">
                                <label className="text-xs text-slate-400 flex-1">{t('restaurant.service_charge')} (%)</label>
                                <select value={serviceChargePercent} onChange={e => setServiceChargePercent(Number(e.target.value))} className="bg-background border border-white/10 rounded-lg p-1.5 text-white text-xs outline-none w-20">
                                    <option value={0}>0%</option>
                                    <option value={5}>5%</option>
                                    <option value={10}>10%</option>
                                    <option value={15}>15%</option>
                                </select>
                            </div>

                            {/* Tip */}
                            {restaurantSettings?.enable_tips !== false && (
                            <div className="flex flex-col gap-1">
                                <label className="text-xs text-slate-400">{t('pos.tip_label', 'Pourboire')}</label>
                                <div className="flex gap-1">
                                    {[0, 5, 10, 15].map(p => (
                                        <button
                                            key={p}
                                            onClick={() => { setTipType('percent'); setTipPercent(p); setTipFixed(0); }}
                                            className={`flex-1 py-1.5 rounded-lg text-xs font-bold border ${tipType === 'percent' && tipPercent === p ? 'border-primary bg-primary/10 text-primary' : 'border-white/10 bg-white/5 text-slate-400 hover:border-white/20'}`}
                                        >{p}%</button>
                                    ))}
                                </div>
                            </div>

                            )}
                            {restaurantSettings?.require_manager_pin_for_discount && (
                                <div className="flex flex-col gap-1">
                                    <label className="text-xs text-slate-400">{trWeb('web_text.pin_gerant_pour_remise_f566c1', 'PIN gérant pour remise')}</label>
                                    <input value={discountManagerPin} onChange={ev => setDiscountManagerPin(ev.target.value.replace(/\D/g, '').slice(0, 6))} type="password" inputMode="numeric" placeholder={trWeb('web_text.code_pin_du_gerant_96c7fe', 'Code PIN du gérant')} className="bg-white/5 border border-white/10 rounded-xl p-2 text-white text-xs outline-none" />
                                </div>
                            )}
                            {/* Notes */}
                            <div className="flex flex-col gap-1">
                                <label className="text-xs text-slate-400">{t('pos.kitchen_notes_label', 'Notes cuisine')}</label>
                                <input
                                    value={orderNotes}
                                    onChange={e => setOrderNotes(e.target.value)}
                                    placeholder={t('pos.kitchen_notes_placeholder', 'Sans gluten, allergie arachide...')}
                                    className="bg-white/5 border border-white/10 rounded-xl p-2 text-white text-xs outline-none"
                                />
                            </div>

                            {/* Total breakdown */}
                            {(serviceChargePercent > 0 || calculatePackagingFee() > 0 || (tipType === 'percent' ? tipPercent > 0 : tipFixed > 0)) && (
                                <div className="pt-2 border-t border-white/10 space-y-1">
                                    <div className="flex justify-between text-xs text-slate-400">
                                        <span>{t('pos.subtotal_label', 'Sous-total')}</span><span>{calculateTotal().toLocaleString()}</span>
                                    </div>
                                    {serviceChargePercent > 0 && (
                                        <div className="flex justify-between text-xs text-slate-400">
                                            <span>{t('pos.service_label', 'Service')} ({serviceChargePercent}%)</span><span>+{calculateServiceCharge().toLocaleString()}</span>
                                        </div>
                                    )}
                                    {calculateTipAmount() > 0 && (
                                        <div className="flex justify-between text-xs text-slate-400">
                                            <span>{t('pos.tip_label', 'Pourboire')}</span><span>+{calculateTipAmount().toLocaleString()}</span>
                                        </div>
                                    )}
                                    {calculatePackagingFee() > 0 && (
                                        <div className="flex justify-between text-xs text-slate-400">
                                            <span>Emballage</span><span>+{calculatePackagingFee().toLocaleString()}</span>
                                        </div>
                                    )}
                                    <div className="flex justify-between text-sm font-bold text-white pt-1">
                                        <span>{t('pos.final_total', 'Total final')}</span><span>{calculateGrandTotal().toLocaleString()}</span>
                                    </div>
                                </div>
                            )}
                        </div>
                    )}

                    {/* Footer / Summary */}
                    <div className="mt-auto pt-6 border-t border-white/10 space-y-4">

                        {/* Discount row */}
                        {cart.length > 0 && (
                            <div className="flex items-center gap-2 bg-white/5 rounded-xl px-3 py-2 border border-white/10">
                                <Tag size={14} className="text-slate-500 shrink-0" />
                                <span className="text-xs text-slate-400 font-medium">{t('pos.discount_label', 'Remise')}</span>
                                <div className="ml-auto flex items-center gap-2">
                                    <button
                                        type="button"
                                        onClick={() => { setDiscountType(t => t === '%' ? 'F' : '%'); setDiscountValue(0); }}
                                        className="text-[10px] font-black text-primary bg-primary/10 px-2 py-0.5 rounded-full border border-primary/20 w-6 text-center"
                                    >
                                        {discountType}
                                    </button>
                                    <input
                                        type="number"
                                        min={0}
                                        max={discountType === '%' ? 100 : undefined}
                                        value={discountValue || ''}
                                        onChange={e => setDiscountValue(Math.max(0, Number(e.target.value)))}
                                        placeholder="0"
                                        className="w-20 bg-transparent text-white font-black text-sm outline-none text-right"
                                    />
                                </div>
                            </div>
                        )}

                        {effectiveTaxEnabled && cart.length > 0 && (
                            <div className="flex justify-between text-xs text-slate-400 mb-2">
                                <span>HT : {formatCurrency(calculateHT())}</span>
                                <span className="text-amber-400 font-semibold">{taxLabel} : {formatCurrency(calculateTaxAmount())}</span>
                            </div>
                        )}
                        <div className="flex justify-between items-end border-b border-white/5 pb-4">
                            <span className="text-3xl font-black text-white tracking-tighter italic">{effectiveTaxEnabled ? trWeb('web_text.ttc_69be4d', 'TTC') : trWeb('web_text.total_5c6505', 'TOTAL')}</span>
                            <div className="text-right">
                                {calculateDiscount() > 0 && (
                                    <p className="text-xs text-slate-500 line-through">{formatCurrency(calculateSubtotal())}</p>
                                )}
                                <span className="text-4xl font-black text-white tracking-tighter">{formatCurrency(calculateGrandTotal())}</span>
                                {calculateDiscount() > 0 && (
                                    <p className="text-xs text-rose-400 font-bold">-{formatCurrency(calculateDiscount())} remise</p>
                                )}
                            </div>
                        </div>

                        {/* Return button for last sale */}
                        {lastSale && lastSale.status !== 'cancelled' && cart.length === 0 && (
                            <button
                                onClick={() => void handleCancelLastSale()}
                                disabled={cancellingLastSale}
                                className="w-full flex items-center justify-center gap-2 py-2 text-xs font-bold text-slate-400 hover:text-white bg-white/5 rounded-xl border border-white/10 hover:border-white/20 transition-all disabled:opacity-60"
                            >
                                <RotateCcw size={14} /> {t('pos.return_last_sale', 'Retour sur dernière vente')}
                            </button>
                        )}

                        {error && <p className="text-xs text-rose-400 bg-rose-500/10 p-3 rounded-xl border border-rose-500/20">{error}</p>}

                        {/* Restaurant: Send to kitchen (open order) */}
                        {restaurantMode && restaurantServiceMode !== 'counter' && draftCartItems.length > 0 && (
                            <button
                                onClick={async () => {
                                    if (submitting) return;
                                    if (restaurantSettings?.payment_timing === 'before_prep') {
                                        setError(trWeb('web_text.encaissement_a_la_commande_encaissez_le_b1fceb', 'Encaissement à la commande : encaissez le client, la commande partira en cuisine après paiement.'));
                                        return;
                                    }
                                    if (restaurantSettings?.require_covers && (selectedTable || serviceType === 'dine_in') && !coversTouched && !openOrderId) {
                                        setError(trWeb('web_text.indiquez_le_nombre_de_couverts_avant_e6bdd8', 'Indiquez le nombre de couverts avant l’envoi en cuisine (couverts obligatoires).'));
                                        setShowRestaurantPanel(true);
                                        return;
                                    }
                                    if (restaurantSettings?.require_manager_pin_for_discount && calculateDiscount() > 0 && currentUser?.role === 'staff' && !/^\d{4,6}$/.test(discountManagerPin.trim())) {
                                        setError(trWeb('web_text.saisissez_le_code_pin_du_gerant_e897cb', 'Saisissez le code PIN du gérant pour accorder cette remise.'));
                                        return;
                                    }
                                    setSubmitting(true);
                                    setError(null);
                                    try {
                                        const items = draftCartItems.map(buildSaleItemPayload);
                                        let targetSaleId = openOrderId;
                                        if (openOrderId) {
                                            await restaurantOrders.addItems(openOrderId, items, discountManagerPin.trim() || undefined);
                                        } else {
                                            const order = await restaurantOrders.openOrder({
                                                table_id: selectedTable?.table_id,
                                                covers,
                                                items,
                                                notes: orderNotes || undefined,
                                                service_type: selectedTable ? 'dine_in' : serviceType,
                                                manager_pin: discountManagerPin.trim() || undefined,
                                            });
                                            targetSaleId = order.sale_id;
                                            setOpenOrderId(order.sale_id);
                                        }
                                        let kitchenErr = '';
                                        if (targetSaleId) {
                                            try {
                                                await kitchen.sendToKitchen(targetSaleId);
                                            } catch (kErr: any) {
                                                kitchenErr = kErr?.message || 'Commande enregistrée, mais l’envoi vers la cuisine a échoué.';
                                            }
                                        }
                                        restaurantOrders.listOpen().then(o => setOpenOrdersList(Array.isArray(o) ? o : [])).catch(() => {});
                                        if (selectedTable?.table_id) {
                                            const refreshedTables = await tablesApi.list().catch(() => tableList);
                                            const nextTables = Array.isArray(refreshedTables) ? refreshedTables : tableList;
                                            setTableList(nextTables);
                                            await loadOpenTableOrder(nextTables.find(t => t.table_id === selectedTable.table_id) || selectedTable);
                                        } else {
                                            setCart([]);
                                            setOpenOrderId(null);
                                        }
                                        if (kitchenErr) setError(kitchenErr);
                                    } catch (err: any) {
                                        setError(err?.message || t('pos.error_save_sale'));
                                    } finally {
                                        setSubmitting(false);
                                    }
                                }}
                                disabled={submitting}
                                className="w-full flex items-center justify-center gap-2 py-3 bg-orange-500/20 border border-orange-500/40 text-orange-300 font-black text-xs uppercase tracking-widest rounded-2xl hover:bg-orange-500/30 transition-all disabled:opacity-50"
                            >
                                🍽️ {openOrderId ? t('pos.add_to_open_order', 'Ajouter à la commande') : t('pos.send_to_kitchen', 'Envoyer en cuisine')}
                            </button>
                        )}

                        {restaurantMode && cart.length > 0 && !isSplitPayment && (
                            <button
                                type="button"
                                onClick={() => setShowSplitBillModal(true)}
                                disabled={submitting}
                                className="w-full py-2.5 rounded-xl border border-primary/40 bg-primary/10 text-primary text-xs font-bold hover:bg-primary/20 transition"
                            >
                                Partager l’addition (convives / plats)
                            </button>
                        )}

                        {isSplitPayment ? (
                            <div className="space-y-3" id="pos-checkout">
                                {splitPayments.map((sp, idx) => (
                                    <div key={idx} className="flex items-center gap-2">
                                        <select
                                            value={sp.method}
                                            onChange={e => setSplitPayments(prev => prev.map((p, i) => i === idx ? { ...p, method: e.target.value } : p))}
                                            className="bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-white text-xs font-bold outline-none flex-1"
                                        >
                                            {splitMethodChoices(paymentOptions)
                                                .filter((m) => (m.key !== 'wave' || mmButtons.wave || useWaveQr) && (m.key !== 'orange_money' || mmButtons.orangeMoney))
                                                .map((m) => (
                                                <option key={m.key} value={m.key} className="bg-slate-900">{m.label}</option>
                                            ))}
                                        </select>
                                        <input
                                            type="number"
                                            min={0}
                                            value={sp.amount || ''}
                                            onChange={e => {
                                                const val = Number(e.target.value);
                                                setSplitPayments(prev => {
                                                    const next = [...prev];
                                                    next[idx] = { ...next[idx], amount: val };
                                                    // Auto-fill other with remainder
                                                    if (prev.length === 2) {
                                                        const other = idx === 0 ? 1 : 0;
                                                        next[other] = { ...next[other], amount: Math.max(0, calculateGrandTotal() - val) };
                                                    }
                                                    return next;
                                                });
                                            }}
                                            placeholder={t('accounting.amount')}
                                            className="w-24 bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-white font-black text-sm outline-none text-right"
                                        />
                                    </div>
                                ))}
                                <div className="flex gap-2">
                                    <button
                                        onClick={() => setIsSplitPayment(false)}
                                        className="flex-1 py-2 text-xs font-bold text-slate-400 bg-white/5 rounded-xl border border-white/10"
                                    >{t('pos.cancel_action')}</button>
                                    <button
                                        onClick={handleSplitCheckout}
                                        disabled={submitting}
                                        className="flex-1 py-2 text-xs font-black text-white bg-primary rounded-xl shadow-lg shadow-primary/20 disabled:opacity-50"
                                    >{submitting ? '...' : t('pos.confirm_action')}</button>
                                </div>
                            </div>
                        ) : (
                        <div className="space-y-3" id="pos-checkout">
                            {/* Wave / Orange Money : uniquement Sénégal + configurés
                                par le propriétaire (décision serveur, double garde
                                paymentOptions et mmButtons). Sinon aucun bouton. */}
                            {showMobileMoneyOptions && (hasMobileMoneyButton(paymentOptions) || useWaveQr) && mmButtons.any && (
                                <div className="space-y-2">
                                    {paymentOptions.orange_money.qr_available && mmButtons.orangeQr && (
                                        <button
                                            type="button"
                                            onClick={() => { setShowMobileMoneyOptions(false); void openOrangeMoneyQr(); }}
                                            disabled={cart.length === 0 || submitting || omLoading}
                                            className="w-full py-3 rounded-2xl bg-[#FF7900] text-white font-black text-xs uppercase tracking-widest flex items-center justify-center gap-2 hover:bg-[#e56d00] transition-all disabled:opacity-50 shadow-lg shadow-[#FF7900]/20"
                                        >
                                            {omLoading ? <RefreshCw size={16} className="animate-spin" /> : <QrCode size={16} />}
                                            QR Orange Money ({paymentOptions.orange_money.merchant_code})
                                        </button>
                                    )}
                                    {((paymentOptions.wave.available && mmButtons.wave) || useWaveQr) && (
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setShowMobileMoneyOptions(false);
                                                if (useWaveQr) {
                                                    void openWaveQr();
                                                } else {
                                                    if (paymentOptions.wave.link) window.open(paymentOptions.wave.link, '_blank');
                                                    handleCheckout('wave');
                                                }
                                            }}
                                            disabled={cart.length === 0 || submitting || (useWaveQr && waveLoading)}
                                            className="w-full py-3 rounded-2xl bg-[#1DC3FF] text-[#06202E] font-black text-xs uppercase tracking-widest flex items-center justify-center gap-2 transition-all disabled:opacity-50"
                                        >
                                            {useWaveQr && waveLoading ? <RefreshCw size={16} className="animate-spin" /> : useWaveQr ? <QrCode size={16} /> : <Smartphone size={16} />}
                                            {useWaveQr ? 'QR Wave' : `Wave${paymentOptions.wave.phone ? ` · ${paymentOptions.wave.phone}` : ''}`}
                                        </button>
                                    )}
                                    {paymentOptions.orange_money.available && mmButtons.orangeMoney && (
                                        <button
                                            type="button"
                                            onClick={() => { setShowMobileMoneyOptions(false); handleCheckout('orange_money'); }}
                                            disabled={cart.length === 0 || submitting}
                                            className="w-full py-3 rounded-2xl bg-[#FF7900] text-white font-black text-xs uppercase tracking-widest flex items-center justify-center gap-2 transition-all disabled:opacity-50"
                                        >
                                            <Smartphone size={16} />
                                            {trWeb('web_text.orange_money_578246', 'Orange Money')}{paymentOptions.orange_money.phone ? ` · ${paymentOptions.orange_money.phone}` : paymentOptions.orange_money.merchant_code ? ` · ${paymentOptions.orange_money.merchant_code}` : ''}
                                        </button>
                                    )}
                                </div>
                            )}
                            {restaurantMode && paidAmount > 0 && cart.length > 0 && (
                                <p className="text-xs font-black text-amber-400">
                                    {trWeb('web_text.deja_encaisse_575312', 'Déjà encaissé :')} {formatCurrency(paidAmount)} {trWeb('web_text.reste_du_0fa319', '· Reste dû :')} {formatCurrency(Math.max(0, calculateGrandTotal() - paidAmount))}
                                </p>
                            )}
                            <div className="grid grid-cols-3 gap-3">
                                <button
                                    onClick={() => cart.length > 0 && setShowChangeCalc(true)}
                                    disabled={cart.length === 0 || submitting}
                                    className="flex flex-col items-center gap-2 p-4 bg-emerald-500 text-white rounded-2xl hover:bg-emerald-600 transition-all disabled:opacity-50 group shadow-lg shadow-emerald-500/10"
                                >
                                    <Wallet size={24} className="group-hover:scale-110 transition-transform" />
                                    <span className="text-[10px] font-black uppercase tracking-widest">{trWeb('web_text.especes_b7679d', 'Espèces')}</span>
                                </button>
                                {((hasMobileMoneyButton(paymentOptions) || useWaveQr) && mmButtons.any) || isMobileMoneyRegion(currentUser?.country_code, currentUser?.currency) ? (
                                <button
                                    onClick={() => {
                                        if ((hasMobileMoneyButton(paymentOptions) || useWaveQr) && mmButtons.any) {
                                            setShowMobileMoneyOptions(prev => !prev);
                                        } else {
                                            void handleCheckout('mobile_money');
                                        }
                                    }}
                                    disabled={cart.length === 0 || submitting}
                                    className="flex flex-col items-center gap-2 p-4 bg-amber-500 text-white rounded-2xl hover:bg-amber-600 transition-all disabled:opacity-50 group shadow-lg shadow-amber-500/10"
                                >
                                    <Smartphone size={24} className="group-hover:scale-110 transition-transform" />
                                    <span className="text-[10px] font-black uppercase tracking-widest">
                                        {trWeb('web_text.mobile_b1d702', 'Mobile')}
                                        {(hasMobileMoneyButton(paymentOptions) || useWaveQr) && mmButtons.any ? (showMobileMoneyOptions ? ' ▾' : ' ▴') : ''}
                                    </span>
                                </button>
                                ) : (
                                <button
                                    type="button"
                                    onClick={() => handleCheckout('card')}
                                    disabled={cart.length === 0 || submitting}
                                    className="flex flex-col items-center gap-2 p-4 bg-blue-600 text-white rounded-2xl hover:bg-blue-500 transition-all disabled:opacity-50 group shadow-lg shadow-blue-600/10"
                                >
                                    <CreditCard size={24} className="group-hover:scale-110 transition-transform" />
                                    <span className="text-[10px] font-black uppercase tracking-widest">Carte / CB</span>
                                </button>
                                )}
                                <button
                                    onClick={() => handleCheckout('credit')}
                                    disabled={cart.length === 0 || submitting}
                                    className="flex flex-col items-center gap-2 p-4 bg-indigo-500 text-white rounded-2xl hover:bg-indigo-600 transition-all disabled:opacity-50 group shadow-lg shadow-indigo-500/10"
                                >
                                    <CreditCard size={24} className="group-hover:scale-110 transition-transform" />
                                    <span className="text-[10px] font-black uppercase tracking-widest">{restaurantMode ? 'Ardoise' : t('pos.payment_credit')}</span>
                                </button>
                            </div>
                            <button
                                onClick={() => {
                                    setSplitPayments([{ method: 'cash', amount: 0 }, { method: 'card', amount: Math.max(0, calculateGrandTotal() - paidAmount) }]);
                                    setIsSplitPayment(true);
                                }}
                                disabled={cart.length === 0}
                                className="w-full py-2 text-[10px] font-black uppercase tracking-widest text-slate-500 hover:text-slate-300 transition-colors disabled:opacity-30"
                            >
                                {trWeb('web_text.paiement_partage_ad8cb9', '⇄ Paiement partagé')} </button>
                        </div>
                        )}

                        {suggestions.length > 0 && (
                            <div className="pos-cart-suggestions rounded-2xl border border-primary/20 bg-primary/5 p-4">
                                <button
                                    type="button"
                                    onClick={() => setShowSuggestions((current) => !current)}
                                    className="flex w-full items-center justify-between gap-3 text-left"
                                >
                                    <div>
                                        <h4 className="flex items-center gap-2 text-[10px] font-black uppercase tracking-widest text-primary">
                                            <Sparkles size={12} /> {t('pos.suggestions_title')}
                                        </h4>
                                        <p className="mt-1 text-xs text-slate-400">
                                            {trWeb('web_text.produits_proposes_pour_completer_le_panier_e9520a', 'Produits proposes pour completer le panier sans cacher vos lignes de vente.')} </p>
                                    </div>
                                    <ChevronRight
                                        size={16}
                                        className={`text-primary transition-transform ${showSuggestions ? 'rotate-90' : ''}`}
                                    />
                                </button>
                                {showSuggestions && (
                                    <div className="mt-3 flex gap-2 overflow-x-auto pb-1 custom-scrollbar">
                                        {suggestions.map((s: any) => (
                                            <button
                                                key={s.product_id}
                                                onClick={() => addToCart(allProducts.find(p => p.product_id === s.product_id))}
                                                className="pos-cart-suggestion-card min-w-[160px] rounded-xl border border-white/10 p-3 text-left transition-all group"
                                            >
                                                <p className="text-white font-bold text-[11px] line-clamp-1">{s.name}</p>
                                                <p className="text-primary font-black text-sm">{formatCurrency(s.selling_price)}</p>
                                                <div className="mt-1 flex justify-between items-center">
                                                    <span className="text-[9px] text-slate-500 font-medium">{t('pos.ai_suggest')}</span>
                                                    <Plus size={12} className="text-primary opacity-0 group-hover:opacity-100" />
                                                </div>
                                            </button>
                                        ))}
                                    </div>
                                )}
                            </div>
                        )}
                    </div>
                </div>
            </div>

            {/* Modals */}
            {isScannerOpen && (
                <BarcodeScanner
                    onScan={handleBarcodeScanned}
                    onClose={() => setIsScannerOpen(false)}
                />
            )}

            <QuickCustomerModal
                isOpen={isCustomerModalOpen}
                onClose={() => setIsCustomerModalOpen(false)}
                onSuccess={(cust) => {
                    setCustomersList([...customersList, cust]);
                    setSelectedCustomer(cust);
                }}
            />

            {showWeightedModal && weightedDraftProduct && (
                <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/80 backdrop-blur-sm p-4">
                    <div className="w-full max-w-lg rounded-3xl border border-white/10 bg-surface p-6 shadow-2xl">
                        <div className="flex items-start justify-between gap-4 mb-4">
                            <div>
                                <p className="text-white font-black text-lg">Quantite a vendre</p>
                                <p className="text-slate-400 text-sm">{weightedDraftProduct.name}</p>
                                <p className="text-slate-500 text-xs mt-1">
                                    {trWeb('web_text.prix_794560', 'Prix:')} {formatCurrency(weightedDraftProduct.selling_price)} / {formatMeasurementQuantity(1, weightedDraftProduct.pricing_unit || weightedDraftProduct.unit).split(' ')[1]}
                                    {' '}· Stock: {formatMeasurementQuantity(weightedDraftProduct.quantity, weightedDraftProduct.display_unit || weightedDraftProduct.unit)}
                                </p>
                            </div>
                            <button onClick={closeWeightedModal} className="p-2 rounded-xl bg-white/5 text-slate-400 hover:text-white">
                                <X size={18} />
                            </button>
                        </div>

                        <div className="grid grid-cols-2 gap-4 mb-4">
                            <div>
                                <label className="block text-xs font-bold uppercase tracking-widest text-slate-500 mb-2">Quantite</label>
                                <input
                                    type="number"
                                    min="0.001"
                                    step={String(getInputStep(weightedDraftProduct, weightedUnit))}
                                    value={weightedQuantityInput}
                                    onChange={(e) => setWeightedQuantityInput(e.target.value)}
                                    className="w-full bg-white/5 border border-white/10 rounded-2xl px-4 py-3 text-white outline-none focus:border-primary/50"
                                />
                            </div>
                            <div>
                                <label className="block text-xs font-bold uppercase tracking-widest text-slate-500 mb-2">Unite</label>
                                <div className="flex flex-wrap gap-2">
                                    {getAllowedSaleUnits(weightedDraftProduct).map(unit => (
                                        <button
                                            key={unit}
                                            onClick={() => setWeightedUnit(unit)}
                                            className={`px-4 py-2 rounded-2xl text-sm font-black border transition-all ${weightedUnit === unit ? 'bg-primary text-white border-primary shadow-lg shadow-primary/20' : 'bg-white/5 text-slate-300 border-white/10 hover:border-white/20'}`}
                                        >
                                            {formatMeasurementQuantity(1, unit).split(' ')[1]}
                                        </button>
                                    ))}
                                </div>
                            </div>
                        </div>

                        <div className="flex flex-wrap gap-2 mb-4">
                            {getQuickMeasurementPresets(weightedDraftProduct).map(preset => (
                                <button
                                    key={`${preset.unit}_${preset.quantity}`}
                                    onClick={() => {
                                        setWeightedQuantityInput(String(preset.quantity));
                                        setWeightedUnit(preset.unit);
                                    }}
                                    className="px-4 py-2 rounded-2xl bg-primary/10 border border-primary/20 text-primary text-xs font-black uppercase tracking-widest hover:bg-primary/20 transition-all"
                                >
                                    {preset.label}
                                </button>
                            ))}
                        </div>

                        <p className="text-slate-500 text-xs mb-6">
                            {trWeb('web_text.pas_conseille_1419b6', 'Pas conseille:')} {formatMeasurementQuantity(getInputStep(weightedDraftProduct, weightedUnit), weightedUnit)}
                        </p>

                        <div className="flex gap-3">
                            <button
                                onClick={closeWeightedModal}
                                className="flex-1 py-3 rounded-2xl bg-white/5 border border-white/10 text-slate-300 font-bold"
                            >
                                {trWeb('web_text.annuler_49ba32', 'Annuler')} </button>
                            <button
                                onClick={confirmWeightedSelection}
                                className="flex-1 py-3 rounded-2xl bg-primary text-white font-black shadow-lg shadow-primary/20"
                            >
                                {weightedEditingCartKey ? 'Mettre a jour' : trWeb('web_text.ajouter_au_panier_b6799d', 'Ajouter au panier')}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            <DigitalReceiptModal
                isOpen={isReceiptOpen}
                onClose={() => setIsReceiptOpen(false)}
                sale={lastSale}
                businessInfo={{
                    name: storeSettings?.receipt_business_name,
                    footer: storeSettings?.receipt_footer,
                }}
                printerConfig={thermalPrinterConfig}
                currency={storeSettings?.currency || currentUser?.currency}
            />

            {omIntent && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
                    <div className="w-full max-w-sm rounded-3xl border border-white/10 bg-[#0F172A] p-6 text-white shadow-2xl space-y-4">
                        <div className="flex items-start justify-between gap-3">
                            <div>
                                <p className="text-[11px] font-black uppercase tracking-widest text-[#FF7900]">Caisse Orange Money</p>
                                <h3 className="text-lg font-black mt-1">
                                    {omIntent.amount.toLocaleString(getWebLocale())} {omIntent.currency}
                                </h3>
                            </div>
                            <button
                                type="button"
                                onClick={() => setOmIntent(null)}
                                className="rounded-xl border border-white/10 p-2 text-slate-400 hover:text-white"
                                aria-label={trWeb('web_text.fermer_5ab4ec', 'Fermer')}
                            >
                                <X size={18} />
                            </button>
                        </div>

                        <div className="flex flex-col items-center gap-2 rounded-2xl bg-white p-4 text-slate-900">
                            {omIntent.qr_code ? (
                                <img
                                    src={`data:image/png;base64,${omIntent.qr_code}`}
                                    alt="QR Code Orange Money"
                                    className="h-52 w-52 object-contain"
                                />
                            ) : (
                                <p className="text-sm text-slate-500">QR Code indisponible</p>
                            )}
                            <p className="text-xs font-semibold text-slate-600">
                                Code marchand : <span className="font-mono font-bold">{omIntent.merchant_code}</span>
                            </p>
                        </div>

                        <div className="flex items-center justify-center gap-2 text-xs text-slate-400">
                            <RefreshCw size={14} className={omIntent.status === 'pending' ? 'animate-spin text-[#FF7900]' : ''} />
                            <span>
                                {omIntent.status === 'pending'
                                    ? trWeb('web_text.faites_scanner_par_le_client_la_3ded38', 'Faites scanner par le client. La vente sera encaissée automatiquement.')
                                    : `Statut : ${omIntent.status}`}
                            </span>
                        </div>

                        <div className="flex flex-col gap-2">
                            {(omIntent.deep_links?.MAXIT || omIntent.deep_link) && (
                                <a
                                    href={omIntent.deep_links?.MAXIT || omIntent.deep_link || '#'}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="w-full rounded-xl bg-[#FF7900] py-2.5 text-center text-xs font-bold text-white flex items-center justify-center gap-2"
                                >
                                    <ExternalLink size={15} />
                                    Ouvrir lien Max It / Orange Money
                                </a>
                            )}
                            {omIntent.environment === 'sandbox' && omIntent.status === 'pending' && (
                                <button
                                    type="button"
                                    onClick={() => void simulateOrangeMoneyPos()}
                                    disabled={omSimulating}
                                    className="w-full rounded-xl border border-amber-400/40 bg-amber-500/15 py-2.5 text-xs font-bold text-amber-300 hover:bg-amber-500/25 disabled:opacity-50"
                                >
                                    {omSimulating ? trWeb('web_text.simulation_en_cours_57b654', 'Simulation en cours...') : 'Simuler encaissement (Sandbox)'}
                                </button>
                            )}
                        </div>
                    </div>
                </div>
            )}

            {waveIntent && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
                    <div className="w-full max-w-sm rounded-3xl border border-white/10 bg-[#0F172A] p-6 text-white shadow-2xl space-y-4">
                        <div className="flex items-start justify-between gap-3">
                            <div>
                                <p className="text-[11px] font-black uppercase tracking-widest text-[#1DC3FF]">Caisse Wave</p>
                                <h3 className="text-lg font-black mt-1">
                                    {waveIntent.amount.toLocaleString(getWebLocale())} {waveIntent.currency}
                                </h3>
                            </div>
                            <button
                                type="button"
                                onClick={() => { wavePendingPartialRef.current = null; setWaveIntent(null); }}
                                className="rounded-xl border border-white/10 p-2 text-slate-400 hover:text-white"
                                aria-label={trWeb('web_text.fermer_5ab4ec', 'Fermer')}
                            >
                                <X size={18} />
                            </button>
                        </div>

                        <div className="flex flex-col items-center gap-2 rounded-2xl bg-white p-4 text-slate-900">
                            {waveIntent.qr_code || waveIntent.deep_link ? (
                                <QRCodeSVG value={(waveIntent.qr_code || waveIntent.deep_link) as string} size={208} />
                            ) : (
                                <p className="text-sm text-slate-500">QR Code indisponible</p>
                            )}
                            <p className="text-xs font-semibold text-slate-600">{trWeb('web_text.montant_deja_rempli_dans_wave_07f526', 'Montant déjà rempli dans Wave')}</p>
                        </div>

                        <div className="flex items-center justify-center gap-2 text-center text-xs text-slate-400">
                            <RefreshCw size={14} className={waveIntent.status === 'pending' ? 'animate-spin text-[#1DC3FF]' : ''} />
                            <span>
                                {waveIntent.status === 'pending'
                                    ? trWeb('web_text.faites_scanner_par_le_client_la_3ded38', 'Faites scanner par le client. La vente sera encaissée automatiquement.')
                                    : waveIntent.status === 'expired'
                                        ? trWeb('web_text.ce_qr_code_a_expire_fermez_403048', 'Ce QR code a expiré. Fermez puis relancez le paiement Wave.')
                                        : `Statut : ${waveIntent.status}`}
                                {waveIntent.expires_at && waveIntent.status === 'pending'
                                    ? trWeb('web_text.expire_a_da2f4e', 'Expire à {{v0}}.', { v0: (new Date(waveIntent.expires_at).toLocaleTimeString(getWebLocale(), { hour: '2-digit', minute: '2-digit' })) })
                                    : ''}
                            </span>
                        </div>

                        {(waveIntent.deep_link || waveIntent.qr_code) && waveIntent.status === 'pending' && (
                            <a
                                href={waveIntent.deep_link || waveIntent.qr_code || '#'}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="w-full rounded-xl bg-[#1DC3FF] py-2.5 text-center text-xs font-bold text-[#06202E] flex items-center justify-center gap-2"
                            >
                                <ExternalLink size={15} />
                                Ouvrir Wave
                            </a>
                        )}
                    </div>
                </div>
            )}

            <ChangeCalculatorModal
                isOpen={showChangeCalc}
                onClose={() => setShowChangeCalc(false)}
                totalAmount={Math.max(0, calculateGrandTotal() - paidAmount)}
                onConfirm={() => handleCheckout('cash')}
            />

            <LineDiscountModal
                isOpen={showLineDiscount}
                onClose={() => { setShowLineDiscount(false); setSelectedCartItemId(null); }}
                productName={cart.find(i => i.cart_key === selectedCartItemId)?.name || ''}
                currentPrice={cart.find(i => i.cart_key === selectedCartItemId)?._base_price || cart.find(i => i.cart_key === selectedCartItemId)?.selling_price || 0}
                onApply={(type, val) => { if (selectedCartItemId) applyLineDiscount(selectedCartItemId, type, val); }}
            />

            {variantPickerProduct && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label={trWeb('web_text.choisir_une_variante_de_847936', 'Choisir une variante de {{v0}}', { v0: (variantPickerProduct.name) })}>
                    <div className="w-full max-w-md rounded-2xl border border-white/10 bg-slate-900 shadow-2xl p-6 space-y-4 max-h-[85vh] overflow-y-auto">
                        <div className="flex items-start justify-between gap-3">
                            <div>
                                <h3 className="text-lg font-bold text-white">{variantPickerProduct.name}</h3>
                                <p className="text-xs text-slate-400">{trWeb('web_text.choisissez_la_variante_vendue_daeb08', 'Choisissez la variante vendue.')}</p>
                            </div>
                            <button type="button" onClick={() => setVariantPickerProduct(null)} className="p-1 text-slate-400 hover:text-white" aria-label={trWeb('web_text.fermer_5ab4ec', 'Fermer')}>
                                <X size={20} />
                            </button>
                        </div>
                        <div className="space-y-2">
                            {activeVariants(variantPickerProduct).map((variant: any) => {
                                const stock = Number(variant.quantity || 0);
                                const disabled = requiresFinishedStock(variantPickerProduct) && stock <= 0;
                                const inCartQty = cart
                                    .filter((item) => item.variant_id === variant.variant_id && !item.persisted)
                                    .reduce((sum, item) => sum + (item.quantity || 0), 0);
                                return (
                                    <button
                                        key={variant.variant_id || variant.name}
                                        type="button"
                                        disabled={disabled}
                                        onClick={() => {
                                            addToCart(variantPickerProduct, variant);
                                            setVariantPickerProduct(null);
                                        }}
                                        className="w-full flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/5 px-4 py-3 text-left hover:border-primary/50 disabled:opacity-40"
                                    >
                                        <span>
                                            <span className="block text-sm font-bold text-white">{variant.name}</span>
                                            <span className="block text-[11px] text-slate-400">
                                                {disabled ? trWeb('web_text.rupture_de_stock_7703fc', 'Rupture de stock') : trWeb('web_text.en_stock_2b06e9', '{{v0}} en stock', { v0: (stock) })}{inCartQty > 0 ? trWeb('web_text.au_panier_3066ce', '· {{v0}} au panier', { v0: (inCartQty) }) : ''}
                                            </span>
                                        </span>
                                        <span className="text-primary font-black">{formatCurrency(variantSellingPrice(variantPickerProduct, variant))}</span>
                                    </button>
                                );
                            })}
                        </div>
                    </div>
                </div>
            )}

            <DishCustomizationModal
                isOpen={Boolean(customizingProduct)}
                product={customizingProduct}
                allProducts={allProducts}
                formatCurrency={formatCurrency}
                onClose={() => setCustomizingProduct(null)}
                onConfirm={confirmCustomizedProduct}
            />

            <SplitBillModal
                isOpen={showSplitBillModal}
                total={calculateGrandTotal()}
                paidAmount={paidAmount}
                covers={covers}
                items={cart}
                formatCurrency={formatCurrency}
                paymentOptions={{ ...paymentOptions, wave: { ...paymentOptions.wave, qr_available: paymentOptions.wave.qr_available ?? waveQrAllowed } }}
                onClose={() => setShowSplitBillModal(false)}
                onConfirm={async (payments) => {
                    if (restaurantMode) {
                        await handlePartialPayments(payments);
                    } else {
                        setShowSplitBillModal(false);
                        await handleCheckout(payments[0]?.method || 'cash', payments);
                    }
                }}
                onOrangeMoneyQr={(payments) => {
                    omPendingPartialRef.current = payments;
                    setShowSplitBillModal(false);
                    void openOrangeMoneyQr(payments.reduce((sum, payment) => sum + payment.amount, 0));
                }}
                onWaveQr={(payments) => {
                    wavePendingPartialRef.current = payments;
                    setShowSplitBillModal(false);
                    void openWaveQr(payments.reduce((sum, payment) => sum + payment.amount, 0));
                }}
            />

            {voidTargetItem && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
                    <div className="w-full max-w-md rounded-2xl border border-white/10 bg-slate-900 shadow-2xl p-6 space-y-4">
                        <h3 className="text-lg font-bold text-white">Annuler « {voidTargetItem.name} »</h3>
                        <p className="text-xs text-slate-400">
                            {trWeb('web_text.cette_ligne_a_deja_ete_envoyee_97cf44', 'Cette ligne a déjà été envoyée en cuisine. Indiquez le motif de l’annulation.')} </p>
                        <input
                            type="text"
                            value={voidReason}
                            onChange={(e) => setVoidReason(e.target.value)}
                            placeholder={trWeb('web_text.motif_ex_erreur_de_saisie_rupture_33aac0', 'Motif (ex. erreur de saisie, rupture…)')}
                            className="w-full rounded-xl border border-white/10 bg-white/5 px-3 py-2.5 text-sm text-white outline-none focus:border-primary"
                        />
                        {restaurantSettings?.require_manager_pin_for_void
                            && currentUser?.role === 'staff'
                            && !(currentUser?.account_roles || []).includes('org_admin')
                            && (currentUser?.effective_permissions?.staff || currentUser?.permissions?.staff) !== 'write'
                            && currentUser?.staff_role_preset !== 'manager' && (
                            <input
                                type="password"
                                inputMode="numeric"
                                maxLength={6}
                                value={voidManagerPin}
                                onChange={(e) => setVoidManagerPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                                placeholder={trWeb('web_text.code_pin_gerant_proprietaire_4_a_d58d30', 'Code PIN gérant / propriétaire (4 à 6 chiffres)')}
                                className="w-full rounded-xl border border-amber-500/40 bg-white/5 px-3 py-2.5 text-sm text-white outline-none focus:border-amber-400"
                            />
                        )}
                        <div className="flex gap-3 pt-1">
                            <button
                                type="button"
                                onClick={() => setVoidTargetItem(null)}
                                className="flex-1 rounded-xl border border-white/10 bg-white/5 py-2.5 text-sm font-bold text-slate-300 hover:bg-white/10"
                            >
                                {trWeb('web_text.retour_e5befb', 'Retour')} </button>
                            <button
                                type="button"
                                disabled={voidSubmitting}
                                onClick={async () => {
                                    if (!openOrderId || typeof voidTargetItem.item_index !== 'number') return;
                                    setVoidSubmitting(true);
                                    try {
                                        await restaurantOrders.voidItem(
                                            openOrderId,
                                            voidTargetItem.item_index,
                                            voidReason.trim() || 'Annulé en salle',
                                            voidManagerPin.trim() || undefined,
                                        );
                                        setVoidTargetItem(null);
                                        if (selectedTable) await loadOpenTableOrder(selectedTable);
                                        else {
                                            setCart(prev => prev.filter(ci => ci.cart_key !== voidTargetItem.cart_key));
                                        }
                                    } catch (err: any) {
                                        setError(err?.message || trWeb('web_text.impossible_d_annuler_cette_ligne_a5d422', 'Impossible d’annuler cette ligne.'));
                                    } finally {
                                        setVoidSubmitting(false);
                                    }
                                }}
                                className="flex-1 rounded-xl bg-rose-600 py-2.5 text-sm font-bold text-white hover:bg-rose-500 disabled:opacity-50"
                            >
                                {voidSubmitting ? 'Annulation…' : trWeb('web_text.confirmer_80a664', 'Confirmer')}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {showReaderSetupModal && (
                <div
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby="pos-reader-setup-title"
                    className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm"
                    onClick={(e) => { if (e.target === e.currentTarget) setShowReaderSetupModal(false); }}
                >
                    <div className="w-full max-w-md overflow-hidden rounded-3xl border border-white/15 bg-slate-900 shadow-2xl">
                        <div className="flex items-start justify-between gap-3 border-b border-white/10 p-5">
                            <div className="flex items-center gap-2.5">
                                <ScanBarcode size={20} className="shrink-0 text-emerald-400" />
                                <div>
                                    <h3 id="pos-reader-setup-title" className="text-base font-black text-white">
                                        Connecter un lecteur (USB / Bluetooth)
                                    </h3>
                                    <span className={`mt-1 inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-bold ${
                                        scannerGunMode
                                            ? 'bg-emerald-500/15 text-emerald-300'
                                            : 'bg-white/10 text-slate-300'
                                    }`}>
                                        <span className={`h-1.5 w-1.5 rounded-full ${scannerGunMode ? 'bg-emerald-400' : 'bg-slate-400'}`} />
                                        {scannerGunMode ? 'Mode lecteur actif' : 'Mode lecteur désactivé'}
                                    </span>
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={() => setShowReaderSetupModal(false)}
                                aria-label="Fermer"
                                className="rounded-xl p-1.5 text-slate-400 hover:bg-white/10 hover:text-white"
                            >
                                <X size={18} />
                            </button>
                        </div>

                        <div className="space-y-4 p-5">
                            <div className="space-y-2.5 rounded-2xl border border-white/10 bg-white/[0.03] p-4 text-xs leading-5 text-slate-300">
                                <div className="flex items-start gap-2.5">
                                    <Usb size={16} className="mt-0.5 shrink-0 text-sky-400" />
                                    <p>
                                        <strong className="text-white">En USB :</strong> branchez le lecteur sur votre ordinateur, il est prêt immédiatement.
                                    </p>
                                </div>
                                <div className="flex items-start gap-2.5">
                                    <Bluetooth size={16} className="mt-0.5 shrink-0 text-primary" />
                                    <p>
                                        <strong className="text-white">En Bluetooth :</strong> appairez le lecteur en mode clavier (HID) dans les réglages Bluetooth de votre ordinateur.
                                    </p>
                                </div>
                            </div>

                            <div className="space-y-2 rounded-2xl border border-white/10 bg-white/[0.03] p-4">
                                <label htmlFor="pos-reader-test-input" className="block text-xs font-bold text-slate-300">
                                    Tester votre lecteur
                                </label>
                                <input
                                    id="pos-reader-test-input"
                                    type="text"
                                    autoFocus
                                    value={readerTestInput}
                                    onChange={(e) => setReaderTestInput(e.target.value)}
                                    onKeyDown={(e) => {
                                        if (e.key === 'Enter' || e.key === 'Tab') {
                                            e.preventDefault();
                                            const code = readerTestInput.trim();
                                            setReaderTestInput('');
                                            if (code) setReaderTestLastCode(code);
                                        }
                                    }}
                                    placeholder="Bipez un code-barres ici pour vérifier…"
                                    className={`w-full rounded-xl border bg-slate-950 px-3.5 py-2.5 text-sm font-semibold text-white outline-none transition-colors ${
                                        readerTestLastCode ? 'border-emerald-500' : 'border-white/15 focus:border-primary'
                                    }`}
                                />
                                {readerTestLastCode && (
                                    <div className="flex items-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3 py-2 text-xs font-bold text-emerald-300">
                                        <CheckCircle size={15} className="shrink-0" />
                                        <span className="truncate">Lecteur détecté : {readerTestLastCode}</span>
                                    </div>
                                )}
                            </div>

                            <div className="space-y-2">
                                <button
                                    type="button"
                                    onClick={() => {
                                        setScannerGunMode(true);
                                        if (typeof window !== 'undefined') window.localStorage.setItem('stockman_pos_gun_mode', '1');
                                        setShowReaderSetupModal(false);
                                    }}
                                    className="w-full rounded-xl bg-teal-600 py-3 text-sm font-black text-white transition-colors hover:bg-teal-500"
                                >
                                    {scannerGunMode ? 'Continuer avec le mode lecteur' : 'Activer le mode lecteur'}
                                </button>

                                <button
                                    type="button"
                                    onClick={() => {
                                        setShowReaderSetupModal(false);
                                        setIsScannerOpen(true);
                                    }}
                                    className="flex w-full items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/5 py-2.5 text-xs font-bold text-white transition-colors hover:bg-white/10"
                                >
                                    <Camera size={15} />
                                    Scanner avec la caméra à la place
                                </button>

                                {scannerGunMode && (
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setScannerGunMode(false);
                                            if (typeof window !== 'undefined') window.localStorage.setItem('stockman_pos_gun_mode', '0');
                                            setShowReaderSetupModal(false);
                                        }}
                                        className="w-full py-2 text-xs font-semibold text-slate-400 transition-colors hover:text-rose-300"
                                    >
                                        Désactiver le mode lecteur
                                    </button>
                                )}
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}


