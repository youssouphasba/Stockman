import React, { useCallback, useState, useEffect, useMemo, useRef } from 'react';
import { useTabReselect } from '../../hooks/useTabReselect';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  ScrollView,
  RefreshControl,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  Modal,
  Alert,
  Image,
  Platform,
  Linking,
  LayoutAnimation,
  UIManager,
  InteractionManager,
} from 'react-native';
import Skeleton from '../../components/Skeleton';
import EmptyState from '../../components/EmptyState';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter, useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';
import * as ImagePicker from 'expo-image-picker';
import BarcodeScanner from '../../components/BarcodeScanner';
import CatalogPickerModal from '../../components/CatalogPickerModal';
import KeyboardAwareModal from '../../components/KeyboardAwareModal';
import { useAuth } from '../../contexts/AuthContext';
import { hasPlatformModule } from '../../utils/access';
import { STOCK_CHANGE_OPTIONS, StockChangeReasonChips, StockChangeReasonModal } from '../../components/StockChangeReason';
import DishOptionsEditor from '../../components/DishOptionsEditor';
import { ProductGalleryEditor, ProductVariantsEditor } from '../../components/ProductCommerceEditor';
import {
  MAX_PRODUCT_IMAGES,
  MAX_PRODUCT_VARIANTS,
  optionDraftsFromProduct,
  optionsFromDrafts,
  regenerateVariants,
  type ProductOptionDraft,
} from '../../utils/productCommerce';
import { useNetwork } from '../../hooks/useNetwork';
import { cache, KEYS } from '../../services/cache';
import { createScreenRefresh } from '../../utils/screenRefresh';
import { syncService } from '../../services/sync';
import {
  products as productsApi,
  recipes as recipesApi,
  categories as categoriesApi,
  stock as stockApi,
  sales as salesApi,
  batches,
  ai as aiApi,
  catalog as catalogApi,
  stores as storesApi,
  locations as locationsApi,
  Product,
  ProductTrashItem,
  ProductVariant,
  Category,
  Location,
  ProductCreate,
  ProductModifierGroup,
  ProductComboComponent,
  Recipe,
  StockMovement,
  Sale,
  PriceHistory,
  API_URL,
  getToken,
  uploads,
  ApiError,
  userFeatures as userFeaturesApi,
  kitchen as kitchenApi,
  suppliers as suppliersApi,
  supplierProducts as spApi,
  ProductImportJob,
  Supplier,
  SupplierProduct,
  ProductDeleteJob,
} from '../../services/api';
import DateTimePicker, { DateTimePickerEvent } from '@react-native-community/datetimepicker';
import AccessDenied from '../../components/AccessDenied';
import PeriodSelector, { Period } from '../../components/PeriodSelector';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { Spacing, BorderRadius, FontSize } from '../../constants/theme';
import { useTheme } from '../../contexts/ThemeContext';
import { useDrawer } from '../../contexts/DrawerContext';
import { getDefaultCategoriesForSector, PRODUCT_UNITS, SHARED_CATEGORIES, translateCatalogLabel, translateCategoryName } from '../../constants/defaultCategories';
import CategorySubcategoryPicker from '../../components/CategorySubcategoryPicker';
import ScreenGuide from '../../components/ScreenGuide';
import { GUIDES } from '../../constants/guides';
import { useFirstVisit } from '../../hooks/useFirstVisit';
import { generateAndSharePdf, generateProductLabelPdf } from '../../utils/pdfReports';
import BulkImportModal from '../../components/BulkImportModal';
import TextImportModal from '../../components/TextImportModal';
import DataMigrationModal, { type MigrationQueuedFile } from '../../components/DataMigrationModal';
import WebsiteImportBanner from '../../components/WebsiteImportBanner';
import { subscribeDataMigration } from '../../utils/dataMigrationLauncher';
import ProductionView from '../../components/ProductionView';
import { formatCurrency, formatUserCurrency, formatNumber, getCurrencySymbol } from '../../utils/format';
import {
  defaultPrecisionForUnit,
  formatMeasurementQuantity,
  inferMeasurementType,
  normalizeProductMeasurement,
} from '../../utils/measurement';
import { DEFAULT_KITCHEN_STATIONS, normalizeKitchenStation, soldOutDishes } from '../../../shared/restaurant';

import { useSafeAreaInsets } from 'react-native-safe-area-context';
import GuideTarget from '../../onboarding/GuideTarget';
import GuideHost from '../../onboarding/GuideHost';
import { guideSignal } from '../../onboarding/guideStore';
import KeyboardOverlay from '../../components/KeyboardOverlay';

type ProductStockFilter = 'all' | 'in_stock' | 'out_of_stock' | 'low_stock' | 'overstock' | 'deadstock';
type ProductSortMode = 'stock_priority' | 'quantity_desc' | 'name_asc' | 'recently_added';
const PRODUCT_STOCK_FILTER_VALUES: ProductStockFilter[] = ['all', 'in_stock', 'out_of_stock', 'low_stock', 'overstock', 'deadstock'];

function normalizeProductFilterParam(value: unknown): ProductStockFilter | null {
  const raw = Array.isArray(value) ? value[0] : value;
  if (typeof raw !== 'string') return null;
  return PRODUCT_STOCK_FILTER_VALUES.includes(raw as ProductStockFilter) ? raw as ProductStockFilter : null;
}

function normalizeFuzzySearchValue(value: string) {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function editDistance(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 3) return 99;
  const m = a.length;
  const n = b.length;
  const dp: number[][] = Array.from({ length: m + 1 }, (_, i) => {
    const row = new Array(n + 1).fill(0);
    row[0] = i;
    return row;
  });
  for (let j = 0; j <= n; j += 1) dp[0][j] = j;
  for (let i = 1; i <= m; i += 1) {
    for (let j = 1; j <= n; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + cost,
      );
    }
  }
  return dp[m][n];
}

function fuzzyMatch(text: string, query: string) {
  if (!query) return true;
  const normalizedText = normalizeFuzzySearchValue(text);
  const normalizedQuery = normalizeFuzzySearchValue(query);
  if (normalizedText.includes(normalizedQuery)) return true;
  const queryWords = normalizedQuery.split(/\s+/).filter(Boolean);
  const textWords = normalizedText.split(/[\s,;|/\\-]+/).filter(Boolean);
  return queryWords.every((queryWord) => {
    if (normalizedText.includes(queryWord)) return true;
    if (queryWord.length >= 3) {
      return textWords.some((textWord) => editDistance(textWord, queryWord) <= Math.floor(queryWord.length / 3));
    }
    return false;
  });
}

const BulkEditProductRow = React.memo(function BulkEditProductRow({
  item,
  categoryName,
  nameValue,
  sellingValue,
  purchaseValue,
  stockValue,
  sellingLabel,
  purchaseLabel,
  stockLabel,
  colors,
  styles,
  bulkPriceSaving,
  isRestaurant,
  onNameChange,
  onSellingChange,
  onPurchaseChange,
  onStockChange,
  onRemove,
  namePlaceholder,
}: {
  item: Product;
  categoryName?: string;
  nameValue: string;
  sellingValue: string;
  purchaseValue: string;
  stockValue: string;
  sellingLabel: string;
  purchaseLabel: string;
  stockLabel: string;
  colors: any;
  styles: ReturnType<typeof getStyles>;
  bulkPriceSaving: boolean;
  isRestaurant: boolean;
  onNameChange: (value: string) => void;
  onSellingChange: (value: string) => void;
  onPurchaseChange: (value: string) => void;
  onStockChange: (value: string) => void;
  onRemove: () => void;
  namePlaceholder: string;
}) {
  return (
    <View style={[styles.bulkPriceRow, { flexDirection: 'column', alignItems: 'stretch' }]}>
      <View style={styles.bulkPriceRowHeader}>
        <View style={{ flex: 1, paddingRight: Spacing.sm }}>
          <TextInput
            style={styles.bulkNameInput}
            value={nameValue}
            onChangeText={onNameChange}
            placeholder={namePlaceholder}
            placeholderTextColor={colors.textMuted}
            blurOnSubmit={false}
            autoCorrect={false}
          />
          {!!categoryName && <Text style={styles.bulkPriceMeta}>{categoryName}</Text>}
        </View>
        <TouchableOpacity
          style={styles.bulkRowRemoveBtn}
          onPress={onRemove}
          disabled={bulkPriceSaving}
        >
          <Ionicons name="close-circle-outline" size={22} color={colors.danger} />
        </TouchableOpacity>
      </View>

      <View style={{ flexDirection: 'row', gap: 10, marginTop: 8 }}>
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 11, color: colors.textMuted, marginBottom: 4 }}>{sellingLabel}</Text>
          <TextInput
            style={styles.bulkPriceInput}
            value={sellingValue}
            onChangeText={onSellingChange}
            keyboardType="decimal-pad"
            placeholder={String(item.selling_price ?? 0)}
            placeholderTextColor={colors.textMuted}
          />
        </View>

        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 11, color: colors.textMuted, marginBottom: 4 }}>{purchaseLabel}</Text>
          <TextInput
            style={styles.bulkPriceInput}
            value={purchaseValue}
            onChangeText={onPurchaseChange}
            keyboardType="decimal-pad"
            placeholder={String(item.purchase_price ?? 0)}
            placeholderTextColor={colors.textMuted}
          />
        </View>

        {!isRestaurant && (
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 11, color: colors.textMuted, marginBottom: 4 }}>{stockLabel}</Text>
            <TextInput
              style={styles.bulkPriceInput}
              value={stockValue}
              onChangeText={onStockChange}
              keyboardType="decimal-pad"
              placeholder={String(item.quantity ?? 0)}
              placeholderTextColor={colors.textMuted}
            />
          </View>
        )}
      </View>
    </View>
  );
});

const MOBILE_PRODUCTS_FOCUS_TTL_MS = 60_000;
const MOBILE_PRODUCTS_INSIGHTS_DELAY_MS = 1_500;

function getProductThumbnailUri(rawPath?: string | null): string | undefined {
  if (!rawPath) return undefined;
  let full = uploads.getFullUrl(rawPath) || rawPath;
  if (!full) return undefined;
  if (/\/api\/public\/ecommerce\/media\/med_[0-9a-f]{24}\/960\.webp$/i.test(full)) {
    full = full.replace(/\/960\.webp$/i, '/480.webp');
  } else if (full.includes('/api/public/ecommerce/') && full.includes('/image?') && !/[?&]w=/.test(full)) {
    full = `${full}&w=320`;
  }
  return full;
}

const CompactProductRow = React.memo(function CompactProductRow({
  product,
  isSelected,
  isSelectionMode,
  isRestaurant,
  stockColor,
  statusLabel,
  formattedPrice,
  formattedQuantity,
  tapHint,
  thumbnailUri,
  primaryColor,
  textMutedColor,
  styles,
  onPressProduct,
}: {
  product: Product;
  isSelected: boolean;
  isSelectionMode: boolean;
  isRestaurant: boolean;
  stockColor: string;
  statusLabel: string;
  formattedPrice: string;
  formattedQuantity: string;
  tapHint: string;
  thumbnailUri?: string;
  primaryColor: string;
  textMutedColor: string;
  styles: ReturnType<typeof getStyles>;
  onPressProduct: (product: Product) => void;
}) {
  return (
    <TouchableOpacity
      style={[
        styles.productSimpleCard,
        isSelectionMode && isSelected && { borderColor: primaryColor, borderWidth: 1 },
      ]}
      onPress={() => onPressProduct(product)}
      activeOpacity={0.85}
    >
      {isSelectionMode && (
        <View style={styles.selectionIndicator}>
          <Ionicons
            name={isSelected ? 'checkbox' : 'square-outline'}
            size={24}
            color={isSelected ? primaryColor : textMutedColor}
          />
        </View>
      )}
      <View style={styles.productSimpleImageBox}>
        {thumbnailUri ? (
          <Image
            source={{ uri: thumbnailUri }}
            resizeMethod="resize"
            fadeDuration={0}
            style={styles.productSimpleImage}
          />
        ) : (
          <Ionicons name={isRestaurant ? 'restaurant-outline' : 'cube-outline'} size={24} color={textMutedColor} />
        )}
      </View>
      <View style={styles.productSimpleInfo}>
        <Text style={styles.productSimpleName} numberOfLines={2}>{product.name}</Text>
        <Text style={styles.productSimpleHint} numberOfLines={1}>
          {tapHint}
        </Text>
        {!isRestaurant && (
          <Text style={[styles.productSimpleState, { color: stockColor }]} numberOfLines={1}>
            {statusLabel}
          </Text>
        )}
      </View>
      <View style={styles.productSimpleMeta}>
        <Text style={styles.productSimplePrice} numberOfLines={1}>{formattedPrice}</Text>
        {!isRestaurant && (
          <View style={[styles.productSimpleStockBadge, { backgroundColor: stockColor + '18' }]}>
            <Text style={[styles.productSimpleStockText, { color: stockColor }]} numberOfLines={1}>
              {formattedQuantity}
            </Text>
          </View>
        )}
      </View>
    </TouchableOpacity>
  );
});

export default function ProductsScreen() {
  const { user } = useAuth();
  const catalogScope = JSON.stringify([user?.user_id, user?.active_store_id]);
  return <ProductsWorkspace key={catalogScope} catalogScope={catalogScope} />;
}

function ProductsWorkspace({ catalogScope }: { catalogScope: string }) {
  const MOBILE_PERF_ENABLED = process.env.EXPO_PUBLIC_STOCKMAN_PERF === '1';
  const PRODUCTS_PAGE_SIZE = 100;
  const { t, i18n } = useTranslation();
  const { colors, glassStyle } = useTheme();
  const styles = useMemo(() => getStyles(colors, glassStyle), [colors, glassStyle]);

  if (Platform.OS === 'android' && UIManager.setLayoutAnimationEnabledExperimental) {
    UIManager.setLayoutAnimationEnabledExperimental(true);
  }
  const router = useRouter();
  const {
    filter: filterParam,
    product_id: productIdParam,
    action: actionParam,
    source: sourceParam,
    alert_id: alertIdParam,
    reminder_type: reminderTypeParam,
    prefill_source: prefillSourceParam,
    prefill_token: prefillTokenParam,
    prefill_name: prefillNameParam,
    prefill_category: prefillCategoryParam,
    prefill_subcategory: prefillSubcategoryParam,
    prefill_purchase_price: prefillPurchasePriceParam,
    prefill_quantity: prefillQuantityParam,
    prefill_supplier_id: prefillSupplierIdParam,
    delivery_order_id: deliveryOrderIdParam,
    delivery_catalog_id: deliveryCatalogIdParam,
  } = useLocalSearchParams<{
    filter?: string;
    product_id?: string;
    action?: string;
    source?: string;
    alert_id?: string;
    reminder_type?: string;
    prefill_source?: string;
    prefill_token?: string;
    prefill_name?: string;
    prefill_category?: string;
    prefill_subcategory?: string;
    prefill_purchase_price?: string;
    prefill_quantity?: string;
    prefill_supplier_id?: string;
    delivery_order_id?: string;
    delivery_catalog_id?: string;
  }>();
  const { user, hasPermission, hasProduction, isRestaurant } = useAuth();
  // Module Fournisseurs coupé par l'admin : ni liaison, ni filtre, ni état d'approvisionnement.
  const suppliersModuleOn = hasPlatformModule(user, 'suppliers');
  const effectivePlan = user?.effective_plan || user?.plan;
  const hasEnterpriseLocations = effectivePlan === 'enterprise';
  const insets = useSafeAreaInsets();
  const canWrite = hasPermission('stock', 'write');
  const { isConnected } = useNetwork();
  const { setDrawerContent } = useDrawer();

  const [productList, setProductList] = useState<Product[]>([]);
  const productListRef = useRef<FlatList<Product> | null>(null);
  // Réappuyer sur l'onglet actif remonte en haut, ou recharge si l'écran est déjà en haut.
  const trackTabScroll = useTabReselect(productListRef, () => onRefresh());
  const [categoryList, setCategoryList] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [searchItems, setServerSearchResults] = useState<Product[] | null>(null);
  const [resolvedSearchKey, setResolvedSearchKey] = useState<string | null>(null);
  const [serverSearchTotal, setServerSearchTotal] = useState(0);
  const [serverSearchLoading, setServerSearchLoading] = useState(false);
  const [serverSearchLoadingMore, setServerSearchLoadingMore] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [showAddModal, setShowAddModal] = useState(false);
  const [showStockModal, setShowStockModal] = useState(false);
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [expandedProductId, setExpandedProductId] = useState<string | null>(null);
  const [focusedProductId, setFocusedProductId] = useState<string | null>(null);
  const [filterType, setFilterType] = useState<ProductStockFilter>('all');
  const [productSortMode, setProductSortMode] = useState<ProductSortMode>('stock_priority');
  const [deadstockIds, setDeadstockIds] = useState<Set<string>>(new Set());
  const [deadstockCount, setDeadstockCount] = useState(0);
  const [seasonalityMap, setSeasonalityMap] = useState<Record<string, any>>({});
  const [duplicatesCount, setDuplicatesCount] = useState(0);
  // Vague 5: product correlations map {product_id: [{name, lift}]}
  const [correlationsMap, setCorrelationsMap] = useState<Record<string, Array<{name: string; lift: number}>>>({});
  const [supplierCoverageFilter, setSupplierCoverageFilter] = useState<'all' | 'no_supplier' | 'multi_supplier' | 'missing_primary'>('all');
  const [trackedImportJob, setTrackedImportJob] = useState<ProductImportJob | null>(null);
  const [trackedDeleteJob, setTrackedDeleteJob] = useState<ProductDeleteJob | null>(null);
  const handledReminderProductRef = useRef<string | null>(null);
  const handledActionRef = useRef<string | null>(null);
  const handledProductPrefillRef = useRef<string | null>(null);
  const deliveryReturnContextRef = useRef<{ orderId: string; catalogId: string; token: string } | null>(null);
  const productRefresh = useRef(createScreenRefresh<'catalog' | 'categories' | 'extras' | 'insights'>(MOBILE_PRODUCTS_FOCUS_TTL_MS));
  const visibleCatalogRef = useRef<string | null>(null);
  const catalogRevisionRef = useRef(0);
  const catalogOnlineRef = useRef(isConnected);
  catalogOnlineRef.current = isConnected;
  const [visibleCatalogKey, setVisibleCatalogKey] = useState<string | null>(null);
  const [catalogError, setCatalogError] = useState(false);
  const [showRestaurantProduction, setShowRestaurantProduction] = useState(false);
  const lastImportNotificationRef = useRef<string | null>(null);
  const lastDeleteNotificationRef = useRef<string | null>(null);
  const lastBulkDeletedIdsRef = useRef<string[]>([]);

  // Register drawer menu items
  useFocusEffect(
    useCallback(() => {
      setDrawerContent(isRestaurant ? 'Carte & Fiches' : t('tabs.products'), isRestaurant ? [
        { label: 'Ajouter un plat / ingrédient', icon: 'add-circle-outline', onPress: () => { setShowRestaurantProduction(false); openNewProductModal(); } },
        { label: showRestaurantProduction ? 'Voir la Carte (Plats)' : 'Fiches techniques & Recettes', icon: 'flask-outline', onPress: () => setShowRestaurantProduction((v) => !v) },
        { label: 'Gérer les catégories de carte', icon: 'pricetags-outline', onPress: () => setShowCategoryModal(true) },
        { label: '', icon: '', onPress: () => {}, separator: true },
        { label: 'Historique mouvements', icon: 'time-outline', onPress: () => router.push({ pathname: '/(tabs)', params: { openModal: 'history' } } as any) },
        { label: t('products.trash', 'Corbeille'), icon: 'trash-outline', onPress: () => setShowTrashModal(true), destructive: true },
      ] : [
        { label: t('products.add_product', 'Ajouter un produit'), icon: 'add-circle-outline', onPress: () => openNewProductModal() },
        { label: t('products.batch_scan', 'Scanner en lot'), icon: 'barcode-outline', onPress: () => router.push('/inventory/batch-scan' as any) },
        { label: t('products.import_csv', 'Import CSV'), icon: 'cloud-upload-outline', onPress: () => setShowBulkImportModal(true) },
        { label: t('products.import_text', 'Import texte IA'), icon: 'document-text-outline', onPress: () => setShowTextImportModal(true) },
        ...(!user?.parent_user_id ? [
          { label: t('data_migration.website_menu_label', 'Ajouter à partir de mon site'), icon: 'globe-outline', onPress: () => { setMigrationInitialFiles(undefined); setMigrationInitialMode('website'); setMigrationInitialUrl(''); setShowDataMigration(true); } },
          { label: t('data_migration.menu_label'), icon: 'swap-horizontal-outline', onPress: () => { setMigrationInitialMode('home'); setMigrationInitialUrl(''); setShowDataMigration(true); } },
        ] : []),
        { label: t('products.manage_categories', 'Gérer les catégories'), icon: 'pricetags-outline', onPress: () => setShowCategoryModal(true) },
        { label: '', icon: '', onPress: () => {}, separator: true },
        { label: t('products.movement_history', 'Historique mouvements'), icon: 'time-outline', onPress: () => router.push({ pathname: '/(tabs)', params: { openModal: 'history' } } as any) },
        { label: t('dashboard.statistics', 'Statistiques'), icon: 'stats-chart-outline', onPress: () => router.push({ pathname: '/(tabs)', params: { openModal: 'statistics' } } as any) },
        { label: t('tabs.locations', 'Emplacements'), icon: 'map-outline', onPress: () => router.push('/(tabs)/locations' as any), plan: 'enterprise' },
        { label: t('planner.title'), icon: 'calendar-outline', onPress: () => router.push('/(tabs)/planner' as any), plan: 'enterprise' },
        { label: t('common.export_csv', 'Exporter CSV'), icon: 'download-outline', onPress: () => handleExportCSV() },
        { label: t('products.trash', 'Corbeille'), icon: 'trash-outline', onPress: () => setShowTrashModal(true), destructive: true },
      ]);
    }, [t, user?.parent_user_id, isRestaurant, showRestaurantProduction])
  );

  // Apply filter from notification deep-link
  useEffect(() => {
    const nextFilter = normalizeProductFilterParam(filterParam);
    if (nextFilter) {
      setFilterType(nextFilter);
    }
  }, [filterParam]);

  // Lien direct (e-mail d'activation, notification) : action=create ouvre le menu
  // d'ajout, action=import_text ouvre directement l'import de produits par texte.
  useEffect(() => {
    const action = Array.isArray(actionParam) ? actionParam[0] : actionParam;
    const source = Array.isArray(sourceParam) ? sourceParam[0] : sourceParam;
    if (action !== 'create' && action !== 'import_text') return;
    const actionKey = `${source || 'direct'}:${action}`;
    if (handledActionRef.current === actionKey) return;
    handledActionRef.current = actionKey;
    if (action === 'import_text') {
      setShowTextImportModal(true);
    } else {
      setShowAddMenu(true);
    }
  }, [actionParam, sourceParam]);

  const [restaurantCatalogTab, setRestaurantCatalogTab] = useState<'menu' | 'ingredients'>('menu');
  const restaurantMenuFilter = isRestaurant ? (restaurantCatalogTab === 'menu' ? true : false) : undefined;
  const serverProductStatus = filterType === 'deadstock' || filterType === 'all' ? undefined : filterType;
  const catalogRequestKey = JSON.stringify([selectedCategory, productSortMode, serverProductStatus, isRestaurant, restaurantCatalogTab, isConnected]);
  const catalogKeyRef = useRef(catalogRequestKey);
  catalogKeyRef.current = catalogRequestKey;
  const searchRequestKey = JSON.stringify([catalogRequestKey, debouncedSearch]);
  const searchKeyRef = useRef(searchRequestKey);
  searchKeyRef.current = searchRequestKey;
  const serverSearchResults = resolvedSearchKey === searchRequestKey ? searchItems : null;
  const catalogUpdating = isConnected && visibleCatalogKey !== catalogRequestKey && !catalogError;

  useEffect(() => {
    const source = typeof prefillSourceParam === 'string' ? prefillSourceParam : undefined;
    const token = typeof prefillTokenParam === 'string' ? prefillTokenParam : undefined;
    const name = typeof prefillNameParam === 'string' ? prefillNameParam : '';
    const categoryName = typeof prefillCategoryParam === 'string' ? prefillCategoryParam : '';
    const subcategory = typeof prefillSubcategoryParam === 'string' ? prefillSubcategoryParam : '';
    const purchasePrice = typeof prefillPurchasePriceParam === 'string' ? prefillPurchasePriceParam : '';
    const quantity = typeof prefillQuantityParam === 'string' ? prefillQuantityParam : '';
    const supplierId = typeof prefillSupplierIdParam === 'string' ? prefillSupplierIdParam : '';
    const deliveryOrderId = typeof deliveryOrderIdParam === 'string' ? deliveryOrderIdParam : '';
    const deliveryCatalogId = typeof deliveryCatalogIdParam === 'string' ? deliveryCatalogIdParam : '';

    if (source !== 'delivery_reception' || !token || !deliveryOrderId || !deliveryCatalogId) return;
    if (handledProductPrefillRef.current === token) return;

    handledProductPrefillRef.current = token;
    deliveryReturnContextRef.current = {
      orderId: deliveryOrderId,
      catalogId: deliveryCatalogId,
      token,
    };

    const normalizedCategory = categoryName.trim();
    const matchedCategory = normalizedCategory
      ? categoryList.find((category) => normalizeText(category.name) === normalizeText(normalizedCategory))
      : undefined;

    setEditingProduct(null);
    resetForm();
    setFormName(name.trim());
    setFormPurchasePrice(purchasePrice.trim() || '0');
    setFormQuantity(quantity.trim() || '0');
    setFormCategory(matchedCategory?.category_id);
    setFormCategoryName(normalizedCategory);
    setFormSubcategory(subcategory.trim());
    if (supplierId.trim()) {
      setFormSupplierIds([supplierId.trim()]);
      setFormPrimarySupplierId(supplierId.trim());
    }
    setShowAddModal(true);
  }, [
    categoryList,
    deliveryCatalogIdParam,
    deliveryOrderIdParam,
    prefillCategoryParam,
    prefillNameParam,
    prefillPurchasePriceParam,
    prefillQuantityParam,
    prefillSourceParam,
    prefillSubcategoryParam,
    prefillSupplierIdParam,
    prefillTokenParam,
  ]);

  useEffect(() => {
    if (!trackedImportJob?.job_id) return;
    if (trackedImportJob.status === 'completed') {
      if (lastImportNotificationRef.current === trackedImportJob.job_id) return;
      lastImportNotificationRef.current = trackedImportJob.job_id;
      loadData();
      Alert.alert(
        t('common.success'),
        t('bulk_import.success_desc', { count: trackedImportJob.inserted_count || 0 }),
      );
      return;
    }
    if (trackedImportJob.status === 'failed') {
      if (lastImportNotificationRef.current === `${trackedImportJob.job_id}:failed`) return;
      lastImportNotificationRef.current = `${trackedImportJob.job_id}:failed`;
      Alert.alert(
        t('common.error'),
        trackedImportJob.last_error || t('bulk_import.processing_failed_desc'),
      );
    }
  }, [t, trackedImportJob]);

  useEffect(() => {
    if (!trackedImportJob?.job_id) return;
    if (trackedImportJob.status !== 'queued' && trackedImportJob.status !== 'running') return;

    let cancelled = false;
    const interval = setInterval(async () => {
      try {
        const job = await productsApi.getImportJob(trackedImportJob.job_id);
        if (!cancelled) {
          setTrackedImportJob(job);
        }
      } catch (err) {
        if (!cancelled) {
          console.error('Import job polling failed:', err);
        }
      }
    }, 2000);

    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [trackedImportJob?.job_id, trackedImportJob?.status]);

  useEffect(() => {
    if (!trackedDeleteJob?.job_id) return;
    if (trackedDeleteJob.status === 'completed') {
      if (lastDeleteNotificationRef.current === trackedDeleteJob.job_id) return;
      lastDeleteNotificationRef.current = trackedDeleteJob.job_id;
      setBulkDeleteSaving(false);
      setBulkDeleteProcessedCount(trackedDeleteJob.processed_products);
      setBulkDeleteTotalCount(trackedDeleteJob.total_products);
      loadData();
      const restorableIds = lastBulkDeletedIdsRef.current;
      Alert.alert(
        t('common.success'),
        t('products.bulk_delete_completed', {
          deleted: trackedDeleteJob.deleted_count,
          failed: trackedDeleteJob.error_count,
        }),
        restorableIds.length > 0
          ? [
              { text: t('common.close', 'Fermer'), style: 'cancel' },
              {
                text: t('products.restore_cta', 'Restaurer'),
                onPress: async () => {
                  const idsToRestore = [...lastBulkDeletedIdsRef.current];
                  lastBulkDeletedIdsRef.current = [];
                  await restoreDeletedProducts(idsToRestore);
                },
              },
            ]
          : undefined,
      );
      return;
    }
    if (trackedDeleteJob.status === 'failed') {
      if (lastDeleteNotificationRef.current === `${trackedDeleteJob.job_id}:failed`) return;
      lastDeleteNotificationRef.current = `${trackedDeleteJob.job_id}:failed`;
      setBulkDeleteSaving(false);
      Alert.alert(
        t('common.error'),
        trackedDeleteJob.last_error || t('products.error_delete_failed'),
      );
    }
  }, [t, trackedDeleteJob]);

  useEffect(() => {
    if (!trackedDeleteJob?.job_id) return;
    if (trackedDeleteJob.status !== 'queued' && trackedDeleteJob.status !== 'running') return;

    let cancelled = false;
    const interval = setInterval(async () => {
      try {
        const job = await productsApi.getDeleteJob(trackedDeleteJob.job_id);
        if (!cancelled) {
          setTrackedDeleteJob(job);
          setBulkDeleteProcessedCount(job.processed_products);
          setBulkDeleteTotalCount(job.total_products);
        }
      } catch (err) {
        if (!cancelled) {
          console.error('Delete job polling failed:', err);
        }
      }
    }, 2000);

    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [trackedDeleteJob?.job_id, trackedDeleteJob?.status]);
  const [selectedProductIds, setSelectedProductIds] = useState<Set<string>>(new Set());
  const [isSelectionMode, setIsSelectionMode] = useState(false);
  const [showBulkPriceModal, setShowBulkPriceModal] = useState(false);
  const [bulkNameValues, setBulkNameValues] = useState<Record<string, string>>({});
  const [bulkPriceValues, setBulkPriceValues] = useState<Record<string, string>>({});
  const [bulkPriceSaving, setBulkPriceSaving] = useState(false);
  const [showBulkStockModal, setShowBulkStockModal] = useState(false);
  const [bulkStockValues, setBulkStockValues] = useState<Record<string, string>>({});
  const [bulkPurchaseValues, setBulkPurchaseValues] = useState<Record<string, string>>({});
  const [showBulkEditModal, setShowBulkEditModal] = useState(false);
  const [bulkEditSearch, setBulkEditSearch] = useState('');
  const [bulkQuickCreateName, setBulkQuickCreateName] = useState('');
  const [bulkQuickCreateSellingPrice, setBulkQuickCreateSellingPrice] = useState('');
  const [bulkQuickCreatePurchasePrice, setBulkQuickCreatePurchasePrice] = useState('');
  const [bulkQuickCreateStock, setBulkQuickCreateStock] = useState('');
  const [bulkQuickCreateSaving, setBulkQuickCreateSaving] = useState(false);
  const [bulkStockSaving, setBulkStockSaving] = useState(false);
  const [bulkDeleteSaving, setBulkDeleteSaving] = useState(false);
  const [bulkDeleteProcessedCount, setBulkDeleteProcessedCount] = useState(0);
  const [bulkDeleteTotalCount, setBulkDeleteTotalCount] = useState(0);
  const [showBulkImportModal, setShowBulkImportModal] = useState(false);
  const [accessDenied, setAccessDenied] = useState(false);
  const [locationList, setLocationList] = useState<Location[]>([]);
  const [recipeList, setRecipeList] = useState<Recipe[]>([]);

  const locationMap = useMemo(() => {
    const map = new Map<string, Location>();
    locationList.forEach((location) => map.set(location.location_id, location));
    return map;
  }, [locationList]);

  const categoryNameById = useMemo(() => {
    const map = new Map<string, string>();
    categoryList.forEach((category) => map.set(category.category_id, category.name));
    return map;
  }, [categoryList]);

  const getLocationPath = useCallback((locationId?: string | null) => {
    if (!locationId) return '';
    const parts: string[] = [];
    let cursor = locationMap.get(locationId);
    let guard = 0;
    while (cursor && guard < 12) {
      parts.push(cursor.name);
      cursor = cursor.parent_id ? locationMap.get(cursor.parent_id) : undefined;
      guard += 1;
    }
    return parts.reverse().join(' / ');
  }, [locationMap]);

  const activeLocationChoices = useMemo(
    () => [...locationList]
      .filter((location) => location.is_active !== false)
      .sort((a, b) => getLocationPath(a.location_id).localeCompare(getLocationPath(b.location_id), 'fr')),
    [getLocationPath, locationList],
  );

  const mergeUniqueProducts = useCallback((current: Product[], incoming: Product[]) => {
    const byId = new Map<string, Product>();
    current.forEach((product) => byId.set(product.product_id, product));
    incoming.forEach((product) => {
      if (product?.product_id) {
        byId.set(product.product_id, product);
      }
    });
    return Array.from(byId.values());
  }, []);

  useEffect(() => {
    const productId = Array.isArray(productIdParam) ? productIdParam[0] : productIdParam;
    if (!productId) return;

    const nextFilter = normalizeProductFilterParam(filterParam);
    const reminderType = Array.isArray(reminderTypeParam) ? reminderTypeParam[0] : reminderTypeParam;
    const source = Array.isArray(sourceParam) ? sourceParam[0] : sourceParam;
    const alertId = Array.isArray(alertIdParam) ? alertIdParam[0] : alertIdParam;
    const navigationKey = [productId, nextFilter || '', reminderType || '', source || '', alertId || ''].join(':');
    if (handledReminderProductRef.current === navigationKey) return;

    const focusProduct = (product: Product) => {
      handledReminderProductRef.current = navigationKey;
      setSearch('');
      setServerSearchResults(null);
      if (nextFilter) {
        setFilterType(nextFilter);
      } else if (source === 'notification' || source === 'alert' || source === 'dashboard_stock_status') {
        setFilterType('all');
      }
      setExpandedProductId(product.product_id);
      setFocusedProductId(product.product_id);
      if (reminderType) {
        openHistoryModal(product);
      }
    };

    const existing = productList.find((product) => product.product_id === productId);
    if (existing) {
      focusProduct(existing);
      return;
    }

    if (!isConnected) return;

    productsApi.get(productId)
      .then((product) => {
        setProductList((current) => mergeUniqueProducts(current, [product]));
        setProductsTotal((current) => Math.max(current, productList.length + 1));
        focusProduct(product);
      })
      .catch(() => null);
  }, [
    alertIdParam,
    filterParam,
    isConnected,
    mergeUniqueProducts,
    productIdParam,
    productList,
    reminderTypeParam,
    sourceParam,
  ]);

  // Add/Edit product form
  const [formName, setFormName] = useState('');
  const [formSku, setFormSku] = useState('');
  const [formQuantity, setFormQuantity] = useState('0');
  const [formProductType, setFormProductType] = useState('standard');
  const [formUnit, setFormUnit] = useState(t('products.default_unit'));
  const [formQuantityPrecision, setFormQuantityPrecision] = useState('1');
  const [formPurchasePrice, setFormPurchasePrice] = useState('0');
  const [formSellingPrice, setFormSellingPrice] = useState('0');
  const [formCompareAtPrice, setFormCompareAtPrice] = useState('');
  const [formWeightKg, setFormWeightKg] = useState('');
  const [formTemplate, setFormTemplate] = useState<'default' | 'alternate'>('default');
  const [formOnlineStatus, setFormOnlineStatus] = useState<'online' | 'draft'>('online');
  const [formMinStock, setFormMinStock] = useState('0');
  const [formMaxStock, setFormMaxStock] = useState('100');
  const [formCategory, setFormCategory] = useState<string | undefined>(undefined);
  const [formSubcategory, setFormSubcategory] = useState('');
  const [formCategoryName, setFormCategoryName] = useState('');
  const [formImage, setFormImage] = useState<string | null>(null);
  const [formImages, setFormImages] = useState<string[]>([]);

  const [formSupplierIds, setFormSupplierIds] = useState<string[]>([]);
  const [formPrimarySupplierId, setFormPrimarySupplierId] = useState<string | null>(null);
  const [formLocationId, setFormLocationId] = useState('');
  const [allSuppliers, setAllSuppliers] = useState<Supplier[]>([]);
  const [supplierLinksByProduct, setSupplierLinksByProduct] = useState<Record<string, SupplierProduct[]>>({});
  const [imageUploading, setImageUploading] = useState(false);
  const [formExpiryDate, setFormExpiryDate] = useState('');
  const [showExpiryPicker, setShowExpiryPicker] = useState(false);
  const [formLoading, setFormLoading] = useState(false);
  const [isInventoryMode, setIsInventoryMode] = useState(false);
  const [inventoryValues, setInventoryValues] = useState<Record<string, string>>({});
  const [forecastData, setForecastData] = useState<any>(null);

  const forecastByProductId = useMemo(() => {
    const map = new Map<string, any>();
    const entries = Array.isArray(forecastData?.products) ? forecastData.products : [];
    entries.forEach((forecast: any) => {
      if (forecast?.product_id) {
        map.set(forecast.product_id, forecast);
      }
    });
    return map;
  }, [forecastData]);

  // Variants
  const [formHasVariants, setFormHasVariants] = useState(false);
  const [formVariants, setFormVariants] = useState<ProductVariant[]>([]);
  const [formOptions, setFormOptions] = useState<ProductOptionDraft[]>([]);

  // AI auto-categorization & description
  const [aiCatLoading, setAiCatLoading] = useState(false);
  const [aiDescLoading, setAiDescLoading] = useState(false);
  const [aiPriceLoading, setAiPriceLoading] = useState(false);
  const [aiPriceReasoning, setAiPriceReasoning] = useState('');
  const [formDescription, setFormDescription] = useState('');
  const [formMenuCategory, setFormMenuCategory] = useState('');
  // Une seule source de stations : celles configurées dans les réglages du service.
  const [dishStations, setDishStations] = useState<string[]>([...DEFAULT_KITCHEN_STATIONS]);
  const [formKitchenStation, setFormKitchenStation] = useState<string>(DEFAULT_KITCHEN_STATIONS[0]);
  const [formAvailable, setFormAvailable] = useState(true);
  const [showAdvancedDish, setShowAdvancedDish] = useState(false);
  const [toggling86Id, setToggling86Id] = useState<string | null>(null);
  const [formProductionMode, setFormProductionMode] = useState<'prepped' | 'on_demand' | 'hybrid'>(isRestaurant ? 'on_demand' : 'prepped');
  const [formLinkedRecipeId, setFormLinkedRecipeId] = useState('');
  const [formModifierGroups, setFormModifierGroups] = useState<ProductModifierGroup[]>([]);
  const [formComboComponents, setFormComboComponents] = useState<ProductComboComponent[]>([]);

  // Category management modal
  const [showCategoryModal, setShowCategoryModal] = useState(false);
  const [catFormName, setCatFormName] = useState('');
  const [catFormColor, setCatFormColor] = useState('#6366f1');
  const [editingCategory, setEditingCategory] = useState<Category | null>(null);
  const [catFormLoading, setCatFormLoading] = useState(false);

  // Stock movement
  const [movType, setMovType] = useState<'in' | 'out'>('in');
  const [movQuantity, setMovQuantity] = useState('');
  const [movReason, setMovReason] = useState('');
  const [movKind, setMovKind] = useState<string | null>(null);
  // Quantité modifiée dans la fiche : une fenêtre propose les raisons, selon que le stock monte ou baisse.
  const [formStockChangeKind, setFormStockChangeKind] = useState<string | null>(null);
  const [showStockReasonModal, setShowStockReasonModal] = useState(false);
  const formStockDelta = editingProduct && !formHasVariants
    ? (parseFloat(formQuantity) || 0) - (Number(editingProduct.quantity) || 0)
    : 0;
  const formStockDirection: 'in' | 'out' | null = formStockDelta > 1e-9 ? 'in' : formStockDelta < -1e-9 ? 'out' : null;
  // Le sens change (ou la quantité revient à l'identique) : la raison choisie ne vaut plus.
  useEffect(() => { setFormStockChangeKind(null); }, [formStockDirection, editingProduct?.product_id]);
  const isFormZeroStock = Boolean(editingProduct && (Number(editingProduct.quantity) || 0) <= 1e-9);
  const isFormZeroPurchasePrice = Boolean(editingProduct && (Number(editingProduct.purchase_price) || 0) <= 1e-9);
  const canEditFormPurchasePrice = !editingProduct || formStockDirection === 'in' || isFormZeroStock || isFormZeroPurchasePrice;
  const editFormWacPreview = useMemo(() => {
    if (!editingProduct || formStockDirection !== 'in' || formStockDelta <= 1e-9) return null;
    const currentQty = Number(editingProduct.quantity || 0);
    const currentAvg = Number(editingProduct.purchase_price || 0);
    const parsedBuy = parseFloat(String(formPurchasePrice || '').replace(',', '.'));
    const incomingBuy = Number.isFinite(parsedBuy) && parsedBuy > 0 ? parsedBuy : 0;
    const parsedSell = parseFloat(String(formSellingPrice || '').replace(',', '.'));
    const effectiveSell = Number.isFinite(parsedSell) && parsedSell > 0 ? parsedSell : Number(editingProduct.selling_price || 0);

    let previewWac = currentAvg;
    if (incomingBuy > 0) {
      previewWac = currentQty <= 0 || currentAvg <= 0
        ? incomingBuy
        : (currentQty * currentAvg + formStockDelta * incomingBuy) / (currentQty + formStockDelta);
    }
    previewWac = Math.round(previewWac * 100) / 100;
    const marginAmount = effectiveSell - previewWac;
    const marginPct = effectiveSell > 0 ? (marginAmount / effectiveSell) * 100 : 0;
    const isLoss = effectiveSell > 0 && (previewWac > effectiveSell || (incomingBuy > 0 && incomingBuy > effectiveSell));

    return {
      currentQty,
      currentAvg,
      incomingQty: formStockDelta,
      incomingBuy,
      previewWac,
      effectiveSell,
      marginAmount,
      marginPct,
      isLoss,
    };
  }, [editingProduct, formStockDirection, formStockDelta, formPurchasePrice, formSellingPrice]);
  const [movBatchNumber, setMovBatchNumber] = useState('');
  const [movExpiryDate, setMovExpiryDate] = useState('');
  const [movPurchasePrice, setMovPurchasePrice] = useState('');
  const [movSellingPrice, setMovSellingPrice] = useState('');
  const [showMovExpiryPicker, setShowMovExpiryPicker] = useState(false);

  const stockInPreview = useMemo(() => {
    if (!selectedProduct || movType !== 'in') return null;
    const currentQty = Number(selectedProduct.quantity || 0);
    const currentAvg = Number(selectedProduct.purchase_price || 0);
    const currentSell = Number(selectedProduct.selling_price || 0);
    const parsedQty = parseFloat(movQuantity.replace(',', '.'));
    const incomingQty = Number.isFinite(parsedQty) && parsedQty > 0 ? parsedQty : 0;
    const parsedBuy = parseFloat(movPurchasePrice.replace(',', '.'));
    const incomingBuy = Number.isFinite(parsedBuy) && parsedBuy > 0 ? parsedBuy : 0;

    let previewWac = currentAvg;
    if (incomingQty > 0 && incomingBuy > 0) {
      previewWac = currentQty <= 0 || currentAvg <= 0
        ? incomingBuy
        : (currentQty * currentAvg + incomingQty * incomingBuy) / (currentQty + incomingQty);
    } else if (incomingBuy > 0 && (currentQty <= 0 || currentAvg <= 0)) {
      previewWac = incomingBuy;
    }
    previewWac = Math.round(previewWac * 100) / 100;

    const parsedSell = parseFloat(movSellingPrice.replace(',', '.'));
    const effectiveSell = Number.isFinite(parsedSell) && parsedSell > 0 ? parsedSell : currentSell;
    const marginAmount = effectiveSell - previewWac;
    const marginPct = effectiveSell > 0 ? (marginAmount / effectiveSell) * 100 : 0;
    const isLoss = effectiveSell > 0 && (previewWac > effectiveSell || (incomingBuy > 0 && incomingBuy > effectiveSell));
    const isLowMargin = !isLoss && effectiveSell > 0 && marginPct < 10;

    const currentMarginRatio = currentSell > 0 && currentAvg > 0 && currentSell > currentAvg
      ? (currentSell - currentAvg) / currentSell
      : 0;
    const suggestedSell = currentMarginRatio > 0 && currentMarginRatio < 0.99 && previewWac > currentAvg
      ? Math.round(previewWac / (1 - currentMarginRatio))
      : null;

    return {
      currentAvg,
      currentSell,
      previewWac,
      effectiveSell,
      marginAmount,
      marginPct,
      isLoss,
      isLowMargin,
      currentMarginPct: currentMarginRatio * 100,
      suggestedSell,
    };
  }, [selectedProduct, movType, movQuantity, movPurchasePrice, movSellingPrice]);

  // Scanner
  const [showScanner, setShowScanner] = useState(false);
  const [scannerMode, setScannerMode] = useState<'search' | 'form'>('search');
  const [openScannerAfterProductModalDismiss, setOpenScannerAfterProductModalDismiss] = useState(false);
  const restoreProductModalAfterScannerRef = useRef(false);
  const [showGuide, setShowGuide] = useState(false);
  const { isFirstVisit, markSeen } = useFirstVisit('products');

  // Global Catalog states
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [showCatalogPicker, setShowCatalogPicker] = useState(false);
  const [showTextImportModal, setShowTextImportModal] = useState(false);
  // Reprise des données d'un ancien logiciel : réservée au propriétaire du compte.
  const [showDataMigration, setShowDataMigration] = useState(false);
  const [migrationInitialFiles, setMigrationInitialFiles] = useState<MigrationQueuedFile[] | undefined>(undefined);
  const [migrationInitialMode, setMigrationInitialMode] = useState<'home' | 'website'>('home');
  const [migrationInitialUrl, setMigrationInitialUrl] = useState('');
  useEffect(() => subscribeDataMigration(() => { setMigrationInitialMode('home'); setMigrationInitialUrl(''); setShowDataMigration(true); }), []);
  // Défilement du formulaire produit : le guide de démarrage y amène chaque champ à l'écran.
  const productFormScrollRef = useRef<ScrollView>(null);
  const [showAddMenu, setShowAddMenu] = useState(false);
  const [showControlsPanel, setShowControlsPanel] = useState(false);
  const [showTrashModal, setShowTrashModal] = useState(false);
  const [deletedProducts, setDeletedProducts] = useState<ProductTrashItem[]>([]);
  const [userSector, setUserSector] = useState('');
  const [productsTotal, setProductsTotal] = useState(0);
  const [productsLoadingMore, setProductsLoadingMore] = useState(false);
  const [selectAllLoading, setSelectAllLoading] = useState(false);
  const [currentStore, setCurrentStore] = useState<any>(null);

  const productFormBaselineRef = useRef('');
  const stockMovementBaselineRef = useRef('');
  const categoryFormBaselineRef = useRef('');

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

  const getProductFormSnapshot = () => JSON.stringify({
    name: formName,
    sku: formSku,
    quantity: formQuantity,
    productType: formProductType,
    unit: formUnit,
    quantityPrecision: formQuantityPrecision,
    purchasePrice: formPurchasePrice,
    sellingPrice: formSellingPrice,
    minStock: formMinStock,
    maxStock: formMaxStock,
    category: formCategory || '',
    subcategory: formSubcategory,
    categoryName: formCategoryName,
    image: formImage || '',
    images: formImages,
    options: formOptions,

    supplierIds: [...formSupplierIds].sort(),
    primarySupplierId: formPrimarySupplierId || '',
    locationId: formLocationId,
    expiryDate: formExpiryDate,
    hasVariants: formHasVariants,
    variants: formVariants,
    description: formDescription,
    menuCategory: formMenuCategory,
    kitchenStation: formKitchenStation,
    productionMode: formProductionMode,
    linkedRecipeId: formLinkedRecipeId,
    inventoryMode: isInventoryMode,
    inventoryValues,
  });

  const getStockMovementSnapshot = () => JSON.stringify({
    type: movType,
    quantity: movQuantity,
    reason: movReason,
    batch: movBatchNumber,
    expiry: movExpiryDate,
    purchasePrice: movPurchasePrice,
    sellingPrice: movSellingPrice,
  });

  const getCategoryFormSnapshot = () => JSON.stringify({
    name: catFormName,
    color: catFormColor,
    editingId: editingCategory?.category_id || '',
  });

  const hasProductFormChanges = () => {
    if (!productFormBaselineRef.current) return false;
    return productFormBaselineRef.current !== getProductFormSnapshot();
  };

  const hasStockMovementChanges = () => {
    if (!stockMovementBaselineRef.current) return false;
    return stockMovementBaselineRef.current !== getStockMovementSnapshot();
  };

  const hasCategoryFormChanges = () => {
    if (!categoryFormBaselineRef.current) return false;
    return categoryFormBaselineRef.current !== getCategoryFormSnapshot();
  };

  const requestCloseAddModal = () => {
    if (!hasProductFormChanges()) {
      deliveryReturnContextRef.current = null;
      setShowAddModal(false);
      setEditingProduct(null);
      return;
    }
    confirmDiscardChanges(() => {
      deliveryReturnContextRef.current = null;
      setShowAddModal(false);
      setEditingProduct(null);
    });
  };

  const requestCloseStockModal = () => {
    if (!hasStockMovementChanges()) {
      setShowStockModal(false);
      return;
    }
    confirmDiscardChanges(() => setShowStockModal(false));
  };

  const requestCloseCategoryModal = () => {
    if (!hasCategoryFormChanges()) {
      setShowCategoryModal(false);
      return;
    }
    confirmDiscardChanges(() => setShowCategoryModal(false));
  };

  useEffect(() => {
    if (formSku.length >= 8 && !editingProduct && isConnected) {
      handleBarcodeLookup(formSku);
    }
  }, [formSku]);

  useEffect(() => {
    async function loadStore() {
      if (user?.active_store_id) {
        try {
          const storesList = await storesApi.list();
          const active = storesList.find((s: any) => s.store_id === user.active_store_id);
          if (active) setCurrentStore(active);
        } catch (e) { /* ignore */ }
      }
    }
    loadStore();
  }, [user?.active_store_id]);

  useEffect(() => {
    // On fresh native release installs, the onboarding modal can block the whole
    // screen before the user understands what happened. Keep guides accessible
    // from the help button, but only auto-open them on web/dev.
    if (isFirstVisit && (Platform.OS === 'web' || __DEV__)) {
      setShowGuide(true);
    }
  }, [isFirstVisit]);

  useEffect(() => {
    if (showAddModal) {
      productFormBaselineRef.current = getProductFormSnapshot();
    } else {
      productFormBaselineRef.current = '';
    }
  }, [showAddModal, editingProduct?.product_id]);

  useEffect(() => {
    if (showStockModal) {
      stockMovementBaselineRef.current = getStockMovementSnapshot();
    } else {
      stockMovementBaselineRef.current = '';
    }
  }, [showStockModal, selectedProduct?.product_id]);

  useEffect(() => {
    if (showCategoryModal) {
      categoryFormBaselineRef.current = getCategoryFormSnapshot();
    } else {
      categoryFormBaselineRef.current = '';
    }
  }, [showCategoryModal, editingCategory?.category_id]);

  // Search Debouncing
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search);
    }, 300);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    let current = true;
    setServerSearchLoadingMore(false);
    if (!debouncedSearch || !isConnected) {
      setServerSearchResults(null);
      setServerSearchTotal(0);
      setServerSearchLoading(false);
      return;
    }
    setServerSearchLoading(true);
    productsApi.list(selectedCategory ?? undefined, 0, PRODUCTS_PAGE_SIZE, restaurantMenuFilter, debouncedSearch, {
      sort_by: productSortMode,
      product_status: serverProductStatus,
    })
      .then((res) => {
        if (!current || searchKeyRef.current !== searchRequestKey) return;
        const items = (res.items ?? res) as Product[];
        setServerSearchResults(items);
        setServerSearchTotal(res.total ?? items.length);
        setResolvedSearchKey(searchRequestKey);
      })
      .catch(() => {
        if (!current || searchKeyRef.current !== searchRequestKey) return;
        setServerSearchResults(null);
        setServerSearchTotal(0);
        setResolvedSearchKey(searchRequestKey);
      })
      .finally(() => {
        if (current && searchKeyRef.current === searchRequestKey) setServerSearchLoading(false);
      });
    return () => { current = false; };
  }, [PRODUCTS_PAGE_SIZE, debouncedSearch, isConnected, isRestaurant, productSortMode, searchRequestKey, selectedCategory, serverProductStatus]);

  // LayoutAnimation triggered on filter changes (NOT search, to preserve keyboard focus)
  useEffect(() => {
    if (!loading) {
      LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    }
  }, [filterType, productSortMode, selectedCategory]);

  // History state
  const [showHistoryModal, setShowHistoryModal] = useState(false);
  const [historyPeriod, setHistoryPeriod] = useState<Period>(7);
  const [historyStartDate, setHistoryStartDate] = useState<Date | undefined>(undefined);
  const [historyEndDate, setHistoryEndDate] = useState<Date | undefined>(undefined);
  const [historyMovements, setHistoryMovements] = useState<StockMovement[]>([]);
  const [historySales, setHistorySales] = useState<Sale[]>([]);
  const [priceHistory, setPriceHistory] = useState<PriceHistory[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [priceHistoryLoading, setPriceHistoryLoading] = useState(false);
  const [historyTab, setHistoryTab] = useState<'stock' | 'finance' | 'price'>('stock');
  const [showAllMovements, setShowAllMovements] = useState(false);
  const [showAllSalesHistory, setShowAllSalesHistory] = useState(false);

  const loadCategories = useCallback((force: boolean) => {
    if (!isConnected) return;
    void productRefresh.current.run('categories', async (isCurrent) => {
      try {
        const categories = await categoriesApi.list();
        if (!isCurrent()) return false;
        setCategoryList(categories);
        void cache.set(KEYS.CATEGORIES, categories);
        return true;
      } catch {
        return false;
      }
    }, { force, replace: force });
  }, [isConnected]);

  const loadProductExtras = useCallback((force: boolean) => {
    if (!isConnected) return;
    const requestKey = JSON.stringify([hasEnterpriseLocations, isRestaurant, suppliersModuleOn]);
    void productRefresh.current.run('extras', async (isCurrent) => {
      const tasks = [
        salesApi.forecast().then((forecast) => { if (isCurrent()) setForecastData(forecast); }),
        ...(hasEnterpriseLocations ? [
          locationsApi.list().then((locations) => { if (isCurrent()) setLocationList(locations); }),
        ] : []),
        ...(isRestaurant ? [
          recipesApi.list().then((recipes) => {
            if (isCurrent()) setRecipeList(recipes.filter((recipe: Recipe) => recipe.recipe_type !== 'prep'));
          }),
        ] : [
          productsApi.listTrash(0, 200).then((response) => {
            if (isCurrent()) setDeletedProducts((response.items ?? response) as ProductTrashItem[]);
          }),
        ]),
        ...(suppliersModuleOn ? [
          suppliersApi.list(0, 200).then((response) => {
            if (isCurrent()) setAllSuppliers((response.items ?? response) as Supplier[]);
          }),
          spApi.list().then((links) => {
            if (!isCurrent()) return;
            const grouped: Record<string, SupplierProduct[]> = {};
            for (const link of links || []) {
              if (!link?.product_id) continue;
              (grouped[link.product_id] ??= []).push(link);
            }
            setSupplierLinksByProduct(grouped);
          }),
        ] : []),
      ];
      await Promise.allSettled(tasks);
      return true;
    }, { requestKey, force, replace: force });

    void productRefresh.current.run('insights', async (isCurrent) => {
      await new Promise<void>((resolve) => setTimeout(resolve, MOBILE_PRODUCTS_INSIGHTS_DELAY_MS));
      if (!isCurrent() || !catalogOnlineRef.current) return false;
      const [deadstock, seasonality, duplicates, correlations] = await Promise.allSettled([
        aiApi.deadstockAnalysis(),
        aiApi.seasonalityAlerts(),
        aiApi.detectDuplicates('products'),
        aiApi.productCorrelations(),
      ]);
      if (!isCurrent()) return false;
      if (deadstock.status === 'fulfilled' && deadstock.value?.deadstock) {
        setDeadstockIds(new Set(deadstock.value.deadstock.map((entry: any) => entry.product_id)));
        setDeadstockCount(deadstock.value.deadstock.length);
      }
      if (seasonality.status === 'fulfilled' && seasonality.value?.alerts) {
        const map: Record<string, any> = {};
        for (const alert of seasonality.value.alerts) map[alert.product_id] = alert;
        setSeasonalityMap(map);
      }
      if (duplicates.status === 'fulfilled') setDuplicatesCount(duplicates.value?.total_found || 0);
      if (correlations.status === 'fulfilled' && correlations.value?.pairs) {
        const map: Record<string, Array<{ name: string; lift: number }>> = {};
        for (const pair of correlations.value.pairs) {
          (map[pair.product_a_id] ??= []).push({ name: pair.product_b_name, lift: pair.lift });
          (map[pair.product_b_id] ??= []).push({ name: pair.product_a_name, lift: pair.lift });
        }
        setCorrelationsMap(map);
      }
      return true;
    }, { requestKey });
  }, [hasEnterpriseLocations, isConnected, isRestaurant, suppliersModuleOn]);

  const loadCatalog = useCallback((force: boolean) => {
    loadCategories(force);
    return productRefresh.current.run('catalog', async (isCurrent) => {
      const startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
      const canPublish = () => isCurrent() && catalogKeyRef.current === catalogRequestKey;
      let networkFinished = false;
      const publish = (items: Product[], total: number) => {
        catalogRevisionRef.current += 1;
        setProductsLoadingMore(false);
        setProductList(items);
        setProductsTotal(total);
        visibleCatalogRef.current = catalogRequestKey;
        setVisibleCatalogKey(catalogRequestKey);
        setCatalogError(false);
        setLoading(false);
      };

      if (!canPublish()) return false;
      setCatalogError(false);
      const readCachedCatalog = async (allowLegacy: boolean) => {
        const snapshot = await cache.get<{ scope: string; items: Product[] }>(KEYS.PRODUCTS_SNAPSHOT);
        const legacy = allowLegacy ? await cache.get<Product[] | { items: Product[] }>(KEYS.PRODUCTS) : null;
        const cached = allowLegacy
          ? (Array.isArray(legacy) ? legacy : legacy?.items) ?? (snapshot?.scope === catalogScope ? snapshot.items : null)
          : snapshot?.scope === catalogScope ? snapshot.items : null;
        if (!canPublish() || networkFinished || visibleCatalogRef.current === catalogRequestKey || !Array.isArray(cached)) return;
        const items = cached.filter((product) => (!isRestaurant || product.is_menu_item)
          && (!selectedCategory || product.category_id === selectedCategory));
        publish(items, items.length);
      };

      try {
        if (!isConnected) {
          const categories = cache.get<Category[]>(KEYS.CATEGORIES).then((cached) => {
            if (canPublish() && cached) setCategoryList(cached);
          });
          await readCachedCatalog(true);
          void categories;
          return true;
        }

        const cached = visibleCatalogRef.current === null ? readCachedCatalog(false) : undefined;
        try {
          const response = await productsApi.list(selectedCategory ?? undefined, 0, PRODUCTS_PAGE_SIZE, restaurantMenuFilter, undefined, {
            sort_by: productSortMode,
            product_status: serverProductStatus,
          });
          networkFinished = true;
          if (!canPublish()) return false;
          const items = (response.items ?? response) as Product[];
          publish(items, response.total ?? items.length);
          if (!selectedCategory && !serverProductStatus) {
            void cache.set(KEYS.PRODUCTS, items);
            if (!isRestaurant) void cache.set(KEYS.PRODUCTS_SNAPSHOT, { scope: catalogScope, items });
          }
          loadProductExtras(force);
          return true;
        } catch (error) {
          if (!canPublish()) return false;
          if (error instanceof ApiError && error.status === 403) {
            networkFinished = true;
            setAccessDenied(true);
          } else {
            await cached;
            if (canPublish()) setCatalogError(visibleCatalogRef.current !== catalogRequestKey);
          }
          return false;
        }
      } finally {
        if (canPublish()) {
          if (MOBILE_PERF_ENABLED) {
            const elapsed = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - startedAt;
            console.log(`[SCREEN PERF][MOBILE][products] category=${selectedCategory || 'all'} duration=${elapsed.toFixed(1)}ms`);
            const host = globalThis as unknown as { __stockmanScreenPerf?: any[] };
            (host.__stockmanScreenPerf ??= []).push({
              screen: 'products',
              category: selectedCategory || 'all',
              duration_ms: elapsed,
              ts: new Date().toISOString(),
            });
          }
          setLoading(false);
          setRefreshing(false);
        }
      }
    }, { requestKey: catalogRequestKey, force, replace: force });
  }, [MOBILE_PERF_ENABLED, PRODUCTS_PAGE_SIZE, catalogRequestKey, catalogScope, isConnected, isRestaurant,
    loadCategories, loadProductExtras, productSortMode, selectedCategory, serverProductStatus]);

  const loadCatalogRef = useRef(loadCatalog);
  loadCatalogRef.current = loadCatalog;
  const loadData = useCallback(() => loadCatalogRef.current(true), []);

  useEffect(() => {
    const refresh = productRefresh.current;
    refresh.activate();
    return () => refresh.dispose();
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const response = await productsApi.getActiveImportJob();
        if (!cancelled && response.job) {
          setTrackedImportJob(response.job);
        }
      } catch (err) {
        if (!cancelled) {
          console.error('Active import job lookup failed:', err);
        }
      }
    })();

    (async () => {
      try {
        const response = await productsApi.getActiveDeleteJob();
        if (!cancelled && response.job) {
          setTrackedDeleteJob(response.job);
          setBulkDeleteSaving(true);
          setBulkDeleteProcessedCount(response.job.processed_products);
          setBulkDeleteTotalCount(response.job.total_products);
        }
      } catch (err) {
        if (!cancelled) {
          console.error('Active delete job lookup failed:', err);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  // Load user sector for catalog import
  useEffect(() => {
    if (isConnected) {
      userFeaturesApi.get().then((f: any) => {
        setUserSector(f?.sector || '');
        const stations = f?.restaurant_settings?.kitchen_stations;
        if (Array.isArray(stations) && stations.length > 0) setDishStations(stations);
      }).catch(() => {});
    }
  }, [isConnected]);

  const handleImportCatalog = async () => {
    if (!userSector) {
      const msg = t('products.no_sector_defined');
      if (Platform.OS === 'web') window.alert(msg);
      else Alert.alert(t('common.info'), msg);
      return;
    }
    // Le commerçant choisit les produits : rien n'est ajouté automatiquement.
    setShowCatalogPicker(true);
  };

  const handleCatalogImported = async (count: number) => {
    setShowCatalogPicker(false);
    const msg = `${t('products.catalog_import_success', { count })}\n${t('products.catalog_picker.after_import')}`;
    if (Platform.OS === 'web') window.alert(msg);
    else Alert.alert(t('common.success'), msg);
    setCatalogLoading(true);
    try {
      await loadData();
    } finally {
      setCatalogLoading(false);
    }
  };

  const handleExportHistoryCSV = async () => {
    if (!selectedProduct) return;
    try {
      const token = await getToken();
      if (!token) return;

      const params = new URLSearchParams();
      params.set('product_id', selectedProduct.product_id);

      if (historyPeriod === 'custom' && historyStartDate && historyEndDate) {
        params.set('start_date', historyStartDate.toISOString().split('T')[0]);
        params.set('end_date', historyEndDate.toISOString().split('T')[0]);
      } else if (historyPeriod !== 'custom') {
        params.set('days', historyPeriod.toString());
      }

      params.set('token', token);
      const url = `${API_URL}/api/export/stock/csv?${params.toString()}`;
      Linking.openURL(url);
    } catch (error) {
      console.error(error);
      Alert.alert(t('common.error'), t('products.error_export_history'));
    }
  };

  async function loadHistory(period: Period, start?: Date, end?: Date) {
    if (!selectedProduct) return;
    setHistoryLoading(true);
    try {
      const days = period === 'custom' ? undefined : period;
      const sDate = start ? start.toISOString().split('T')[0] : undefined;
      const eDate = end ? end.toISOString().split('T')[0] : undefined;

      const [movsRes, salesRes] = await Promise.all([
        stockApi.getMovements(selectedProduct.product_id, days, sDate, eDate),
        salesApi.list(undefined, days, sDate, eDate, selectedProduct.product_id)
      ]);
      setHistoryMovements(movsRes.items ?? movsRes as any);
      setHistorySales(salesRes.items ?? salesRes as any);
    } catch (error) {
      console.error("Failed to load history", error);
    } finally {
      setHistoryLoading(false);
    }
  }

  async function loadPriceHistory() {
    if (!selectedProduct) return;
    setPriceHistoryLoading(true);
    try {
      const history = await productsApi.getPriceHistory(selectedProduct.product_id);
      setPriceHistory(history);
    } catch (error) {
      console.error("Failed to load price history", error);
    } finally {
      setPriceHistoryLoading(false);
    }
  }

  async function openHistoryModal(product: Product) {
    setSelectedProduct(product);
    setHistoryPeriod(7); // Default to 7 days
    setHistoryStartDate(undefined);
    setHistoryEndDate(undefined);
    setShowAllMovements(false);
    setShowAllSalesHistory(false);
    setShowHistoryModal(true);
    // Data will be loaded by the useEffect
  }

  // Effect to reload history when period changes
  useEffect(() => {
    if (showHistoryModal && selectedProduct) {
      if (historyPeriod !== 'custom') {
        loadHistory(historyPeriod);
      } else if (historyStartDate && historyEndDate) {
        loadHistory(historyPeriod, historyStartDate, historyEndDate);
      }
    }
  }, [historyPeriod, historyStartDate, historyEndDate, showHistoryModal, selectedProduct?.product_id]);

  useEffect(() => {
    if (showHistoryModal && selectedProduct && historyTab === 'price') {
      loadPriceHistory();
    }
  }, [showHistoryModal, selectedProduct?.product_id, historyTab]);

  useFocusEffect(
    useCallback(() => {
      void loadCatalog(false);
    }, [loadCatalog])
  );

  function onRefresh() {
    setRefreshing(true);
    loadData();
  }

  async function handleLoadMoreProducts() {
    if (!isConnected) return;

    if (debouncedSearch) {
      if (serverSearchLoading || serverSearchLoadingMore || serverSearchResults === null || serverSearchResults.length >= serverSearchTotal) {
        return;
      }

      setServerSearchLoadingMore(true);
      try {
        const response = await productsApi.list(
          selectedCategory ?? undefined,
          serverSearchResults.length,
          PRODUCTS_PAGE_SIZE,
          restaurantMenuFilter,
          debouncedSearch,
          {
            sort_by: productSortMode,
            product_status: serverProductStatus,
          },
        );
        if (searchKeyRef.current !== searchRequestKey) return;
        const items = (response.items ?? response) as Product[];
        setServerSearchResults((current) => mergeUniqueProducts(current ?? [], items));
        setServerSearchTotal(response.total ?? serverSearchTotal);
      } catch {
        // Laisser les resultats deja visibles.
      } finally {
        if (searchKeyRef.current === searchRequestKey) setServerSearchLoadingMore(false);
      }
      return;
    }

    if (visibleCatalogKey !== catalogRequestKey || productsLoadingMore || productList.length >= productsTotal) return;

    const revision = catalogRevisionRef.current;
    const isCurrentPage = () => catalogKeyRef.current === catalogRequestKey && catalogRevisionRef.current === revision;
    setProductsLoadingMore(true);
    try {
      const response = await productsApi.list(
        selectedCategory ?? undefined,
        productList.length,
        PRODUCTS_PAGE_SIZE,
        restaurantMenuFilter,
        undefined,
        {
          sort_by: productSortMode,
          product_status: serverProductStatus,
        },
      );
      if (!isCurrentPage()) return;
      const items = (response.items ?? response) as Product[];
      setProductList((current) => mergeUniqueProducts(current, items));
      setProductsTotal(response.total ?? productsTotal);
    } catch {
      // Garder la page actuelle si le chargement supplementaire echoue.
    } finally {
      if (isCurrentPage()) setProductsLoadingMore(false);
    }
  }

  function normalizeText(value?: string | null) {
    return (value || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function getSupplierMatchScore(supplier: Supplier) {
    const supplierText = normalizeText([
      supplier.name,
      supplier.products_supplied,
      supplier.notes,
    ].filter(Boolean).join(' '));
    if (!supplierText) return 0;

    const productTokens = normalizeText([
      formName,
      formCategoryName,
      formSubcategory,
    ].join(' ')).split(' ').filter((token) => token.length >= 3);
    if (productTokens.length === 0) return 0;

    let score = 0;
    for (const token of productTokens) {
      if (supplierText.includes(token)) score += 1;
    }
    return score;
  }

  const rankedSuppliers = useMemo(() => {
    return [...allSuppliers].sort((a, b) => {
      const scoreA = getSupplierMatchScore(a);
      const scoreB = getSupplierMatchScore(b);
      if (scoreA !== scoreB) return scoreB - scoreA;
      return (a.name || '').localeCompare(b.name || '', 'fr');
    });
  }, [allSuppliers, formName, formCategoryName, formSubcategory]);

  function toggleFormSupplier(supplierId: string) {
    setFormSupplierIds((current) => {
      const exists = current.includes(supplierId);
      const next = exists ? current.filter((id) => id !== supplierId) : [...current, supplierId];
      if (exists && formPrimarySupplierId === supplierId) {
        setFormPrimarySupplierId(next[0] || null);
      } else if (!exists && !formPrimarySupplierId) {
        setFormPrimarySupplierId(supplierId);
      }
      return next;
    });
  }

  function getSupplierNameById(supplierId?: string | null) {
    return allSuppliers.find((supplier) => supplier.supplier_id === supplierId)?.name || t('products.supplier', 'Fournisseur');
  }

  function getProductSupplyMeta(productId?: string | null) {
    const links = productId ? (supplierLinksByProduct[productId] || []) : [];
    const primaryLink = links.find((link) => link.is_preferred) || null;
    const primaryName = primaryLink ? getSupplierNameById(primaryLink.supplier_id) : '';

    if (links.length === 0) {
      return {
        tone: colors.danger,
        status: t('products.supplier_none_status', 'Aucun fournisseur'),
        subtitle: t('products.supplier_none_subtitle', 'Ajoutez un fournisseur pour préparer le réapprovisionnement.'),
      };
    }

    if (!primaryLink) {
      return {
        tone: colors.info,
        status: t('products.supplier_missing_primary_status', 'Principal manquant'),
        subtitle: t('products.supplier_missing_primary_subtitle', { count: links.length, defaultValue: '{{count}} fournisseur(s) lié(s), mais aucun principal défini.' }),
      };
    }

    return {
      tone: colors.success,
      status: links.length > 1
        ? t('products.supplier_ready_multi_status', 'Approvisionnement sécurisé')
        : t('products.supplier_ready_status', 'Approvisionnement prêt'),
      subtitle: links.length > 1
        ? t('products.supplier_ready_multi_subtitle', { primary: primaryName, count: links.length - 1, defaultValue: 'Principal : {{primary}} · {{count}} alternative(s)' })
        : t('products.supplier_ready_subtitle', { primary: primaryName, defaultValue: 'Principal : {{primary}}' }),
    };
  }

  const matchesActiveProductFilters = useCallback((product: Product) => {
    let matchesFilter = true;
    if (filterType === 'in_stock') matchesFilter = product.quantity > 0;
    else if (filterType === 'out_of_stock') matchesFilter = product.quantity === 0;
    else if (filterType === 'low_stock') matchesFilter = product.min_stock > 0 && product.quantity <= product.min_stock;
    else if (filterType === 'overstock') matchesFilter = product.max_stock > 0 && product.quantity >= product.max_stock;
    else if (filterType === 'deadstock') matchesFilter = deadstockIds.has(product.product_id);

    const productLinks = supplierLinksByProduct[product.product_id] || [];
    const hasSupplier = productLinks.length > 0;
    const hasPrimarySupplier = productLinks.some((link) => link.is_preferred);
    let matchesSupplierCoverage = true;
    if (supplierCoverageFilter === 'no_supplier') matchesSupplierCoverage = !hasSupplier;
    else if (supplierCoverageFilter === 'multi_supplier') matchesSupplierCoverage = productLinks.length > 1;
    else if (supplierCoverageFilter === 'missing_primary') matchesSupplierCoverage = hasSupplier && !hasPrimarySupplier;

    return matchesFilter && matchesSupplierCoverage;
  }, [deadstockIds, filterType, supplierCoverageFilter, supplierLinksByProduct]);

  const filtered = useMemo(() => {
    const sourceList = debouncedSearch && serverSearchResults !== null
      ? serverSearchResults
      : (productList || []);
    if (!Array.isArray(sourceList)) return [];
    return sourceList.filter((product) => (!isRestaurant || (restaurantCatalogTab === 'menu' ? product.is_menu_item !== false : product.is_menu_item === false))
      && (!selectedCategory || product.category_id === selectedCategory)
      && matchesActiveProductFilters(product)
      && (!debouncedSearch || serverSearchResults !== null || fuzzyMatch(
        [product.name, product.sku, product.subcategory, categoryNameById.get(product.category_id || '')].filter(Boolean).join(' '),
        debouncedSearch,
      )));
  }, [productList, serverSearchResults, debouncedSearch, selectedCategory, isRestaurant, restaurantCatalogTab, matchesActiveProductFilters, categoryNameById]);

  useEffect(() => {
    if (!focusedProductId || filtered.length === 0) return;
    const index = filtered.findIndex((product) => product.product_id === focusedProductId);
    if (index < 0) return;
    const task = InteractionManager.runAfterInteractions(() => {
      productListRef.current?.scrollToIndex({ index, animated: true, viewPosition: 0.12 });
    });
    return () => task.cancel();
  }, [filtered, focusedProductId]);

  const knownProducts = useMemo(() => {
    const map = new Map<string, Product>();
    [...(productList || []), ...(serverSearchResults || [])].forEach((product) => {
      if (!product?.product_id || map.has(product.product_id)) return;
      map.set(product.product_id, product);
    });
    return Array.from(map.values());
  }, [productList, serverSearchResults]);

  const selectedProducts = useMemo(
    () => Array.from(selectedProductIds)
      .map((productId) => knownProducts.find((product) => product.product_id === productId))
      .filter(Boolean) as Product[],
    [knownProducts, selectedProductIds],
  );

  const bulkEditVisibleProducts = useMemo(() => {
    const query = bulkEditSearch.trim();
    if (!query) return selectedProducts;
    return selectedProducts.filter((product) => fuzzyMatch(
      [
        product.name,
        product.sku,
        categoryNameById.get(product.category_id || '') || '',
        product.subcategory,
      ].filter(Boolean).join(' '),
      query,
    ));
  }, [bulkEditSearch, categoryNameById, selectedProducts]);

  const bulkNamePlaceholder = t('products.quick_add_name_placeholder', 'Nom du produit');

  const renderBulkEditHeader = useMemo(() => (
    <View>
      <View style={styles.bulkEditSearchWrap}>
        <Ionicons name="search-outline" size={18} color={colors.textMuted} />
        <TextInput
          style={styles.bulkEditSearchInput}
          value={bulkEditSearch}
          onChangeText={setBulkEditSearch}
          placeholder={t('products.bulk_edit_search_placeholder', 'Rechercher un produit sélectionné')}
          placeholderTextColor={colors.textMuted}
        />
      </View>
      <View style={styles.bulkQuickCreateCard}>
        <Text style={styles.bulkQuickCreateTitle}>{t('products.quick_add_title', 'Ajout rapide')}</Text>
        <TextInput
          style={styles.bulkQuickCreateNameInput}
          value={bulkQuickCreateName}
          onChangeText={setBulkQuickCreateName}
          placeholder={bulkNamePlaceholder}
          placeholderTextColor={colors.textMuted}
        />
        <View style={styles.bulkQuickCreateGrid}>
          <View style={styles.bulkQuickCreateField}>
            <Text style={styles.bulkQuickCreateLabel}>{t('products.field_purchase_price')}</Text>
            <TextInput
              style={styles.bulkPriceInput}
              value={bulkQuickCreatePurchasePrice}
              onChangeText={setBulkQuickCreatePurchasePrice}
              keyboardType="decimal-pad"
              placeholder="0"
              placeholderTextColor={colors.textMuted}
            />
          </View>
          <View style={styles.bulkQuickCreateField}>
            <Text style={styles.bulkQuickCreateLabel}>{t('products.field_selling_price')}</Text>
            <TextInput
              style={styles.bulkPriceInput}
              value={bulkQuickCreateSellingPrice}
              onChangeText={setBulkQuickCreateSellingPrice}
              keyboardType="decimal-pad"
              placeholder="0"
              placeholderTextColor={colors.textMuted}
            />
          </View>
          {!isRestaurant && (
            <View style={styles.bulkQuickCreateField}>
              <Text style={styles.bulkQuickCreateLabel}>{t('products.field_quantity')}</Text>
              <TextInput
                style={styles.bulkPriceInput}
                value={bulkQuickCreateStock}
                onChangeText={setBulkQuickCreateStock}
                keyboardType="decimal-pad"
                placeholder="0"
                placeholderTextColor={colors.textMuted}
              />
            </View>
          )}
        </View>
        <TouchableOpacity
          style={[styles.bulkQuickCreateButton, bulkQuickCreateSaving && styles.submitBtnDisabled]}
          onPress={handleQuickCreateBulkProduct}
          disabled={bulkQuickCreateSaving}
        >
          {bulkQuickCreateSaving ? (
            <ActivityIndicator color={colors.text} />
          ) : (
            <>
              <Ionicons name="add-circle-outline" size={18} color={colors.text} />
              <Text style={styles.bulkQuickCreateButtonText}>{t('products.quick_add_cta', 'Créer et ajouter')}</Text>
            </>
          )}
        </TouchableOpacity>
      </View>
    </View>
  ), [
    bulkEditSearch,
    bulkNamePlaceholder,
    bulkQuickCreateName,
    bulkQuickCreatePurchasePrice,
    bulkQuickCreateSaving,
    bulkQuickCreateSellingPrice,
    bulkQuickCreateStock,
    colors.text,
    colors.textMuted,
    handleQuickCreateBulkProduct,
    isRestaurant,
    styles,
    t,
  ]);

  const renderBulkEditItem = useCallback(({ item }: { item: Product }) => (
    <BulkEditProductRow
      item={item}
      categoryName={categoryNameById.get(item.category_id || '')}
      nameValue={bulkNameValues[item.product_id] ?? ''}
      sellingValue={bulkPriceValues[item.product_id] ?? ''}
      purchaseValue={bulkPurchaseValues[item.product_id] ?? ''}
      stockValue={bulkStockValues[item.product_id] ?? ''}
      sellingLabel={`${t('products.field_selling_price')} (${formatUserCurrency(item.selling_price, user)})`}
      purchaseLabel={`${t('products.field_purchase_price')} (${formatUserCurrency(item.purchase_price, user)})`}
      stockLabel={`${t('products.field_quantity')} (${formatMeasurementQuantity(item.quantity, item.display_unit || item.unit)})`}
      colors={colors}
      styles={styles}
      bulkPriceSaving={bulkPriceSaving}
      isRestaurant={isRestaurant}
      onNameChange={(value) => setBulkNameValues((prev) => ({ ...prev, [item.product_id]: value }))}
      onSellingChange={(value) => setBulkPriceValues((prev) => ({ ...prev, [item.product_id]: value }))}
      onPurchaseChange={(value) => setBulkPurchaseValues((prev) => ({ ...prev, [item.product_id]: value }))}
      onStockChange={(value) => setBulkStockValues((prev) => ({ ...prev, [item.product_id]: value }))}
      onRemove={() => removeProductFromBulkEdit(item.product_id)}
      namePlaceholder={bulkNamePlaceholder}
    />
  ), [
    bulkNamePlaceholder,
    bulkNameValues,
    bulkPriceSaving,
    bulkPriceValues,
    bulkPurchaseValues,
    bulkStockValues,
    categoryNameById,
    colors,
    isRestaurant,
    removeProductFromBulkEdit,
    styles,
    t,
    user,
  ]);

  const allVisibleProductsSelected = filtered.length > 0 && filtered.every((product) => selectedProductIds.has(product.product_id));

  const loadAllVisibleProducts = useCallback(async () => {
    const usingServerSearch = !!debouncedSearch;
    const revision = catalogRevisionRef.current;
    const isCurrent = () => searchKeyRef.current === searchRequestKey && catalogRevisionRef.current === revision;
    const initialItems = usingServerSearch
      ? (serverSearchResults ?? [])
      : (productList ?? []);

    let mergedItems = [...initialItems];
    let total = usingServerSearch ? serverSearchTotal : productsTotal;

    if (!isConnected || mergedItems.length >= total) {
      return { items: mergedItems, total };
    }

    let skip = mergedItems.length;
    while (skip < total) {
      const response = await productsApi.list(
        selectedCategory ?? undefined,
        skip,
        PRODUCTS_PAGE_SIZE,
        restaurantMenuFilter,
        usingServerSearch ? debouncedSearch : undefined,
        {
          sort_by: productSortMode,
          product_status: serverProductStatus,
        },
      );
      if (!isCurrent()) return null;
      const incomingItems = (response.items ?? response) as Product[];
      mergedItems = mergeUniqueProducts(mergedItems, incomingItems);
      total = response.total ?? total;
      if (incomingItems.length === 0) {
        break;
      }
      skip += incomingItems.length;
    }

    if (usingServerSearch) {
      setServerSearchResults(mergedItems);
      setServerSearchTotal(total);
    } else {
      setProductList(mergedItems);
      setProductsTotal(total);
    }

    return { items: mergedItems, total };
  }, [
    PRODUCTS_PAGE_SIZE,
    debouncedSearch,
    isConnected,
    isRestaurant,
    mergeUniqueProducts,
    productList,
    productsTotal,
    productSortMode,
    searchRequestKey,
    selectedCategory,
    serverProductStatus,
    serverSearchResults,
    serverSearchTotal,
  ]);

  async function toggleSelectAll() {
    if (allVisibleProductsSelected) {
      setSelectedProductIds(new Set());
      return;
    }

    if (!isConnected) {
      setSelectedProductIds(new Set(filtered.map((product) => product.product_id)));
      return;
    }
    if (visibleCatalogKey !== catalogRequestKey || (debouncedSearch && serverSearchResults === null)) return;
    setSelectAllLoading(true);
    try {
      const result = await loadAllVisibleProducts();
      if (!result) return;
      const { items } = result;
      const visibleProducts = items.filter(matchesActiveProductFilters);
      setSelectedProductIds(new Set(visibleProducts.map((product) => product.product_id)));
    } finally {
      setSelectAllLoading(false);
    }
  }

  const canLoadMoreVisibleProducts = debouncedSearch
    ? !!serverSearchResults && serverSearchResults.length < serverSearchTotal
    : visibleCatalogKey === catalogRequestKey && productList.length < productsTotal;
  const isLoadingMoreVisibleProducts = debouncedSearch ? serverSearchLoadingMore : productsLoadingMore;

  const serviceRecipes = useMemo(
    () => recipeList.filter((recipe) => recipe.recipe_type !== 'prep'),
    [recipeList]
  );

  const totalStockValue = useMemo(
    () => (Array.isArray(productList) ? productList.reduce((sum, p) => sum + (p.quantity * p.purchase_price), 0) : 0),
    [productList],
  );

  const selectionModeRef = useRef(isSelectionMode);
  selectionModeRef.current = isSelectionMode;
  const toggleSelectionRef = useRef(toggleSelection);
  toggleSelectionRef.current = toggleSelection;
  const handleCompactProductPress = useCallback((product: Product) => {
    if (selectionModeRef.current) {
      toggleSelectionRef.current(product.product_id);
      return;
    }
    setSelectedProduct(product);
    setExpandedProductId(product.product_id);
  }, []);

  const listExtraData = useMemo(() => ({
    isSelectionMode,
    selectedProductIds,
    expandedProductId,
    isInventoryMode,
    inventoryValues,
    forecastData,
    seasonalityMap,
    correlationsMap,
    supplierLinksByProduct,
    locationList,
    trackedDeleteJob,
    bulkDeleteProcessedCount,
  }), [
    isSelectionMode,
    selectedProductIds,
    expandedProductId,
    isInventoryMode,
    inventoryValues,
    forecastData,
    seasonalityMap,
    correlationsMap,
    supplierLinksByProduct,
    locationList,
    trackedDeleteJob,
    bulkDeleteProcessedCount,
  ]);

  const activeProductControlCount = useMemo(() => {
    let count = 0;
    if (filterType !== 'all') count += 1;
    if (productSortMode !== 'stock_priority') count += 1;
    if (supplierCoverageFilter !== 'all') count += 1;
    if (selectedCategory) count += 1;
    return count;
  }, [filterType, productSortMode, selectedCategory, supplierCoverageFilter]);

  function getMenuProductionModeLabel(product: Product) {
    switch (product.production_mode) {
      case 'on_demand':
        return t('pos.production_mode_on_demand', 'A la commande');
      case 'hybrid':
        return t('pos.production_mode_hybrid', 'Hybride');
      default:
        return t('pos.production_mode_prepped', 'A l’avance');
    }
  }

  function getMenuProductionModeColor(product: Product) {
    switch (product.production_mode) {
      case 'on_demand':
        return colors.warning;
      case 'hybrid':
        return colors.info;
      default:
        return colors.success;
    }
  }

  function getStatusColor(product: Product) {
    if (product.quantity === 0) return colors.danger;
    if (product.min_stock > 0 && product.quantity <= product.min_stock) return colors.warning;
    if (product.max_stock > 0 && product.quantity >= product.max_stock) return colors.info;
    return colors.success;
  }

  function getStatusLabel(product: Product) {
    if (product.quantity === 0) return t('products.out_of_stock');
    if (product.min_stock > 0 && product.quantity <= product.min_stock) return t('products.low_stock');
    if (product.max_stock > 0 && product.quantity >= product.max_stock) return t('products.overstock');
    return t('products.normal');
  }

  function toUnitChipValue(unit?: string) {
    const normalized = normalizeProductMeasurement({ unit }).unit;
    if (normalized === 'kg') return 'Kg';
    if (normalized === 'ml') return 'mL';
    if (normalized === 'cl') return 'cL';
    if (normalized === 'piece') return t('products.default_unit');
    if (normalized === 'l') return 'L';
    return unit || t('products.default_unit');
  }

  function isPieceUnitValue(unit?: string) {
    return normalizeProductMeasurement({ unit }).unit === 'piece';
  }

  function getExpiryWarningColor(expiryDate: string) {
    const now = new Date();
    const expiry = new Date(expiryDate);
    const diffDays = Math.ceil((expiry.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));

    if (diffDays < 0) return colors.danger;
    if (diffDays <= 7) return colors.warning;
    return colors.info;
  }

  function getExpiryLabel(expiryDate: string) {
    const now = new Date();
    const expiry = new Date(expiryDate);
    const diffDays = Math.ceil((expiry.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));

    if (diffDays < 0) return t('products.expired');
    if (diffDays === 0) return t('products.expiry_today');
    if (diffDays === 1) return t('products.expiry_tomorrow');
    if (diffDays <= 7) return t('products.expiry_in_days', { count: diffDays });
    return t('products.expiry_date', { date: expiry.toLocaleDateString() });
  }

  const handleExportCSV = async () => {
    try {
      const token = await getToken();
      if (!token) return;
      const params = new URLSearchParams();
      if (selectedCategory) params.set('category_id', selectedCategory);
      params.set('token', token);
      const url = `${API_URL}/api/export/products/csv?${params.toString()}`;
      Linking.openURL(url);
    } catch (error) {
      console.error(error);
      Alert.alert(t('common.error'), t('products.error_export_products'));
    }
  };

  async function handleAiCategorize() {
    const name = formName.trim();
    if (!name || name.length < 2) return;
    if (!isConnected) {
      Alert.alert(t('common.offline'), t('products.ai_offline'));
      return;
    }
    setAiCatLoading(true);
    try {
      const result = await aiApi.suggestCategory(name, i18n.language);
      const cat = result.category;
      const sub = result.subcategory;
      setFormCategoryName(cat);
      setFormSubcategory(sub);
      // Find or create category
      const existing = categoryList.find(c => c.name === cat || c.name === translateCatalogLabel(t, cat));
      if (existing) {
        setFormCategory(existing.category_id);
      } else {
        const info = SHARED_CATEGORIES[cat];
        if (info) {
          const created = await categoriesApi.create({ name: translateCatalogLabel(t, cat), color: info.color, icon: info.icon || 'cube-outline' });
          setFormCategory(created.category_id);
          loadData();
        }
      }
    } catch {
      Alert.alert(t('common.error'), t('products.ai_category_error'));
    } finally {
      setAiCatLoading(false);
    }
  }

  async function handleAiPrice() {
    if (!editingProduct) {
      Alert.alert(t('common.info'), t('products.ai_price_info'));
      return;
    }
    if (!isConnected) {
      Alert.alert(t('common.offline'), t('products.ai_offline'));
      return;
    }
    setAiPriceLoading(true);
    setAiPriceReasoning('');
    try {
      const result = await aiApi.suggestPrice(editingProduct.product_id, i18n.language);
      setFormSellingPrice(String(result.suggested_price));
      setAiPriceReasoning(result.reasoning);
    } catch {
      Alert.alert(t('common.error'), t('products.ai_price_error'));
    } finally {
      setAiPriceLoading(false);
    }
  }

  async function handleAiDescription() {
    const name = formName.trim();
    if (!name || name.length < 2) return;
    if (!isConnected) {
      Alert.alert(t('common.offline'), t('products.ai_offline'));
      return;
    }
    setAiDescLoading(true);
    try {
      const result = await aiApi.generateDescription(name, formCategoryName || undefined, formSubcategory || undefined, i18n.language);
      setFormDescription(result.description);
    } catch {
      Alert.alert(t('common.error'), t('products.ai_desc_error'));
    } finally {
      setAiDescLoading(false);
    }
  }

  async function handleBarcodeLookup(barcode: string) {
    if (!barcode || barcode.length < 8 || !isConnected || editingProduct) return;
    setCatalogLoading(true);
    try {
      const result = await catalogApi.lookupBarcode(barcode);
      const resultName = result?.display_name || result?.name;
      if (result && resultName) {
        if (!formName) setFormName(resultName);
        if (!formDescription && result.description) setFormDescription(result.description);
        if (!formPurchasePrice || formPurchasePrice === '0') setFormPurchasePrice(String(result.purchase_price || 0));
        if (!formSellingPrice || formSellingPrice === '0') setFormSellingPrice(String(result.selling_price || 0));
        if (!formCategory && result.category) {
          const existing = categoryList.find(c => c.name === result.category);
          if (existing) setFormCategory(existing.category_id);
        }
      }
    } catch (e) {
      console.log("Barcode lookup failed:", e);
    } finally {
      setCatalogLoading(false);
    }
  }

  // handleImportText is handled by TextImportModal component

  function resetForm() {
    setFormName('');
    setFormSku('');
    setFormQuantity('0');
    setFormUnit(t('products.default_unit'));
    setFormQuantityPrecision(String(defaultPrecisionForUnit(t('products.default_unit'))));
    setFormPurchasePrice('0');
    setFormSellingPrice('0');
    setFormCompareAtPrice('');
    setFormWeightKg('');
    setFormTemplate('default');
    setFormOnlineStatus('online');
    setFormMinStock('0');
    setFormMaxStock('100');
    setFormProductType('standard');
    setFormCategory(undefined);
    setFormSubcategory('');
    setFormCategoryName('');
    setFormImage(null);
    setFormImages([]);

    setFormExpiryDate('');
    setFormDescription('');
    setFormMenuCategory('');
    setFormKitchenStation(dishStations[0] || DEFAULT_KITCHEN_STATIONS[0]);
    setFormAvailable(true);
    setShowAdvancedDish(false);
    setFormProductionMode(isRestaurant && restaurantCatalogTab === 'menu' ? 'on_demand' : 'prepped');
    setFormLinkedRecipeId('');
    setFormModifierGroups([]);
    setFormComboComponents([]);
    setAiPriceReasoning('');
    setFormHasVariants(false);
    setFormVariants([]);
    setFormOptions([]);
    setFormSupplierIds([]);
    setFormPrimarySupplierId(null);
    setFormLocationId('');
  }

  function openNewProductModal(preset?: { sku?: string }) {
    deliveryReturnContextRef.current = null;
    setEditingProduct(null);
    resetForm();
    if (preset?.sku) {
      setFormSku(preset.sku);
    }
    setShowAddModal(true);
  }

  function openStockMovementModal(product: Product, type: 'in' | 'out') {
    setSelectedProduct(product);
    setMovType(type);
    setMovQuantity('');
    setMovReason('');
    setMovKind(null);
    setMovBatchNumber('');
    setMovExpiryDate('');
    setMovPurchasePrice(type === 'in' ? String(product.purchase_price || 0) : '');
    setMovSellingPrice(type === 'in' ? String(product.selling_price || 0) : '');
    setShowStockModal(true);
  }

  function openPriceHistoryFromEdit(product: Product) {
    setShowAddModal(false);
    setEditingProduct(null);
    openHistoryModal(product);
  }

  function openEditModal(product: Product) {
    deliveryReturnContextRef.current = null;
    setEditingProduct(product);
    setFormName(product.name);
    setFormSku(product.sku || '');
    setFormQuantity(String(product.quantity));
    setFormUnit(toUnitChipValue(product.display_unit || product.unit));
    setFormQuantityPrecision(String(product.quantity_precision || defaultPrecisionForUnit(product.pricing_unit || product.unit, product.measurement_type)));
    setFormPurchasePrice(String(product.purchase_price));
    setFormSellingPrice(String(product.selling_price));
    setFormCompareAtPrice(product.compare_at_price != null ? String(product.compare_at_price) : '');
    setFormWeightKg(product.weight_kg != null ? String(product.weight_kg) : '');
    setFormTemplate(product.template === 'alternate' ? 'alternate' : 'default');
    setFormOnlineStatus(product.online_status === 'draft' ? 'draft' : 'online');
    setFormMinStock(String(product.min_stock));
    setFormMaxStock(String(product.max_stock));
    setFormCategory(product.category_id);
    setFormSubcategory(product.subcategory || '');
    // Resolve category name from categoryList
    const cat = categoryList.find(c => c.category_id === product.category_id);
    setFormCategoryName(cat?.name || '');
    setFormProductType(product.product_type || 'standard');
    const productImages = Array.isArray(product.images) && product.images.length > 0
      ? product.images
      : (product.image ? [product.image] : []);
    setFormImages(productImages);
    setFormImage(productImages[0] || null);

    setFormExpiryDate(product.expiry_date ? product.expiry_date.split('T')[0] : '');
    setFormLocationId(product.location_id || '');
    setFormDescription(product.description || '');
    setFormMenuCategory(product.menu_category || '');
    setFormKitchenStation(normalizeKitchenStation(product.kitchen_station, dishStations));
    setFormAvailable(!product.is_sold_out);
    setShowAdvancedDish(false);
    setFormProductionMode((product.production_mode as 'prepped' | 'on_demand' | 'hybrid') || (isRestaurant ? 'on_demand' : 'prepped'));
    setFormLinkedRecipeId(product.linked_recipe_id || '');
    setFormModifierGroups(Array.isArray(product.modifier_groups) ? product.modifier_groups : []);
    setFormComboComponents(Array.isArray(product.combo_components) ? product.combo_components : []);
    setFormHasVariants(product.has_variants || false);
    setFormVariants(product.variants || []);
    setFormOptions(optionDraftsFromProduct(product.options));
    const existingLinks = supplierLinksByProduct[product.product_id] || [];
    const supplierIds = existingLinks.map((link) => link.supplier_id);
    const preferred = existingLinks.find((link) => link.is_preferred)?.supplier_id || supplierIds[0] || null;
    setFormSupplierIds(supplierIds);
    setFormPrimarySupplierId(preferred);
    setShowAddModal(true);
  }

  async function handleAdjustStock(product: Product, actualQuantityText: string) {
    const actualQuantity = parseFloat(actualQuantityText);
    if (isNaN(actualQuantity)) {
      Alert.alert(t('common.error'), t('products.error_invalid_quantity'));
      return;
    }

    const performAdjust = async () => {
      try {
        await productsApi.adjustStock(product.product_id, actualQuantity);

        // Update local state
        setProductList(prev => prev.map(p =>
          p.product_id === product.product_id
            ? { ...p, quantity: actualQuantity, updated_at: new Date().toISOString() }
            : p
        ));

        // Clear specific inventory value
        setInventoryValues(prev => {
          const next = { ...prev };
          delete next[product.product_id];
          return next;
        });
      } catch (error: any) {
        Alert.alert(t('common.error'), error.message || t('products.stock_adjust_error'));
      }
    };

    const msg = t('products.confirm_adjust_stock', {
      name: product.name,
      oldQty: product.quantity,
      newQty: actualQuantity
    });

    if (Platform.OS === 'web') {
      if (window.confirm(msg)) {
        await performAdjust();
      }
    } else {
      Alert.alert(
        t('products.confirm_inventory'),
        msg,
        [
          { text: t('common.cancel'), style: "cancel" },
          { text: t('common.confirm'), onPress: performAdjust }
        ]
      );
    }
  }

  async function createProductWithDuplicateReview(data: ProductCreate) {
    try {
      return await productsApi.create(data);
    } catch (error) {
      if (!(error instanceof ApiError) || error.status !== 409) throw error;
      let conflict;
      try { conflict = JSON.parse(error.message); } catch { throw error; }
      if (conflict?.code !== 'potential_product_duplicate' || !Array.isArray(conflict.products)) throw error;
      const names = conflict.products.map(({ name, unit }: { name: string; unit?: string }) =>
        unit ? `${name} (${unit})` : name
      ).join('\n');
      const message = `${conflict.message}\n\n${names}`;
      const confirmed = Platform.OS === 'web' ? window.confirm(message) : await new Promise<boolean>((resolve) => {
        Alert.alert(t('products.potential_duplicate_title'), message, [
          { text: t('common.cancel'), style: 'cancel', onPress: () => resolve(false) },
          { text: t('products.create_distinct_product'), onPress: () => resolve(true) },
        ], { cancelable: true, onDismiss: () => resolve(false) });
      });
      return confirmed ? productsApi.create({ ...data, confirm_distinct_product: true }) : null;
    }
  }

  // 86 depuis la Carte : état visible, bascule sans ouvrir le formulaire.
  const toggleDish86 = async (product: Product) => {
    if (toggling86Id) return;
    try {
      setToggling86Id(product.product_id);
      const res = await kitchenApi.toggle86(product.product_id, !product.is_sold_out);
      setProductList((prev) => prev.map((p) => (p.product_id === product.product_id ? { ...p, is_sold_out: res.is_sold_out } : p)));
    } catch (error: any) {
      Alert.alert(t('common.error', 'Erreur'), error?.message || 'Impossible de modifier la disponibilité du plat.');
    } finally {
      setToggling86Id(null);
    }
  };
  const soldOutMenuDishes = isRestaurant ? soldOutDishes(productList) : [];
  const showDishAdvanced = !isRestaurant || restaurantCatalogTab !== 'menu' || showAdvancedDish;

  async function handleSubmitProduct() {
    if (!formName.trim()) return;
    // Recette jamais obligatoire : un plat « à la commande » est vendable tel quel,
    // la fiche technique reste un enrichissement (coût/marge) dans les options avancées.
    // Quantité d'un produit simple modifiée : la raison choisie sous le champ est obligatoire.
    const stockChangeKind = formStockDirection ? formStockChangeKind : null;
    if (formStockDirection && !stockChangeKind) {
      setShowStockReasonModal(true);
      return;
    }
    setFormLoading(true);
    try {
      // Options déclarées : les variantes sont régénérées depuis les
      // combinaisons, en conservant prix, stock et codes déjà saisis.
      const productOptions = optionsFromDrafts(formOptions);
      let productVariants: ProductVariant[] = formVariants
        .filter((variant) => String(variant?.name || '').trim())
        .map((variant) => ({
          ...variant,
          name: String(variant.name || '').trim(),
          sku: String(variant.sku || '').trim() || null,
          barcode: String(variant.barcode || '').trim() || null,
        }));
      if (productOptions.length > 0) {
        const regenerated = regenerateVariants(productOptions, productVariants, {
          selling_price: parseFloat(formSellingPrice) || null,
          purchase_price: parseFloat(formPurchasePrice) || null,
        });
        if (!regenerated) {
          Alert.alert(
            t('common.error', 'Erreur'),
            t('products.too_many_variants', '{{count}} combinaisons dépassent le maximum de {{max}} variantes : réduisez les valeurs.', {
              count: productOptions.reduce((total, option) => total * option.values.length, 1),
              max: MAX_PRODUCT_VARIANTS,
            }),
          );
          return;
        }
        productVariants = regenerated as ProductVariant[];
      }
      const measurement = normalizeProductMeasurement({
        unit: formUnit,
        display_unit: formUnit,
        pricing_unit: formUnit,
        measurement_type: inferMeasurementType(formUnit),
        allows_fractional_sale: inferMeasurementType(formUnit) !== 'unit',
        quantity_precision: parseFloat(formQuantityPrecision) || defaultPrecisionForUnit(formUnit),
      });
      const data: ProductCreate = {
        name: formName.trim(),
        description: formDescription.trim() || undefined,
        sku: formSku.trim() || undefined,
        product_type: formProductType,
        quantity: parseFloat(formQuantity) || 0,
        unit: measurement.unit,
        measurement_type: measurement.measurement_type,
        display_unit: measurement.display_unit,
        pricing_unit: measurement.pricing_unit,
        allows_fractional_sale: measurement.allows_fractional_sale,
        quantity_precision: measurement.quantity_precision,
        purchase_price: parseFloat(formPurchasePrice) || 0,
        selling_price: parseFloat(formSellingPrice) || 0,
        compare_at_price: formCompareAtPrice.trim() ? parseFloat(formCompareAtPrice.replace(',', '.')) : null,
        weight_kg: formWeightKg.trim() ? parseFloat(formWeightKg.replace(',', '.')) : null,
        template: formTemplate,
        online_status: formOnlineStatus,
        min_stock: parseFloat(formMinStock) || 0,
        max_stock: parseFloat(formMaxStock) || 100,
        category_id: isRestaurant
          ? (categoryList.find((c) => c.name.trim().toLowerCase() === formMenuCategory.trim().toLowerCase())?.category_id || undefined)
          : (formCategory || undefined),
        subcategory: formSubcategory.trim() || undefined,
        images: formImages,
        image: formImages[0] || null,
        options: productVariants.length > 0 ? productOptions : [],

        expiry_date: formExpiryDate ? new Date(formExpiryDate).toISOString() : undefined,
        variants: productVariants,
        has_variants: productVariants.length > 0,
        location_id: hasEnterpriseLocations && !isRestaurant ? (formLocationId || undefined) : undefined,
        // Une seule catégorie en restaurant : la catégorie de carte (menu_category).
        // Un ingrédient (is_menu_item=false) n'apparaît jamais en caisse.
        is_menu_item: isRestaurant ? (editingProduct ? editingProduct.is_menu_item !== false : restaurantCatalogTab === 'menu') : undefined,
        menu_category: isRestaurant && restaurantCatalogTab === 'menu' ? (formMenuCategory.trim() || undefined) : undefined,
        kitchen_station: isRestaurant && restaurantCatalogTab === 'menu' ? normalizeKitchenStation(formKitchenStation, dishStations) : undefined,
        production_mode: isRestaurant && restaurantCatalogTab === 'menu' ? formProductionMode : undefined,
        linked_recipe_id: isRestaurant && restaurantCatalogTab === 'menu' ? (formLinkedRecipeId || undefined) : undefined,
        modifier_groups: isRestaurant && restaurantCatalogTab === 'menu' ? formModifierGroups : undefined,
        combo_components: isRestaurant && restaurantCatalogTab === 'menu' ? formComboComponents : undefined,
        ...(stockChangeKind ? { stock_change_kind: stockChangeKind } : {}),
      } as ProductCreate;

      if (isConnected) {
        let savedProductId: string | undefined;
        const shouldReturnToDelivery = !editingProduct && !!deliveryReturnContextRef.current;
        if (editingProduct) {
          const { location_id: nextLocationId, ...updatePayload } = data;
          await productsApi.update(editingProduct.product_id, updatePayload);
          if (hasEnterpriseLocations && !isRestaurant && editingProduct.location_id !== (nextLocationId || undefined)) {
            await productsApi.transferLocation(editingProduct.product_id, {
              to_location_id: nextLocationId || null,
              note: t('products_screen.location_note'),
            });
          }
          savedProductId = editingProduct.product_id;
        } else {
          const created = await createProductWithDuplicateReview(data);
          if (!created) return;
          savedProductId = created.product_id;
          guideSignal('product.created', { product_id: created.product_id, name: created.name || data.name });
        }
        // Disponibilité du plat (86) : appliquée via l'endpoint dédié si elle a changé.
        if (savedProductId && isRestaurant && restaurantCatalogTab === 'menu') {
          const desiredSoldOut = !formAvailable;
          const wasSoldOut = Boolean(editingProduct?.is_sold_out);
          if (desiredSoldOut !== wasSoldOut) {
            try { await kitchenApi.toggle86(savedProductId, desiredSoldOut); } catch { /* plat enregistré, 86 ajustable depuis la Carte */ }
          }
        }
        // Sync supplier links (multi-suppliers + primary supplier)
        if (savedProductId && !isRestaurant && suppliersModuleOn) {
          const desiredSupplierIds = Array.from(new Set(formSupplierIds));
          const existingLinks = supplierLinksByProduct[savedProductId] || [];
          const existingBySupplierId = new Map(existingLinks.map((link) => [link.supplier_id, link]));
          const supplierSyncErrors: string[] = [];

          for (const existingLink of existingLinks) {
            if (!desiredSupplierIds.includes(existingLink.supplier_id)) {
              try {
                await spApi.unlink(existingLink.link_id);
              } catch (error: any) {
                supplierSyncErrors.push(
                  error?.message || t('products_screen.supplier_unlink_failed', { name: getSupplierNameById(existingLink.supplier_id) })
                );
              }
            }
          }

          for (const supplierId of desiredSupplierIds) {
            const shouldBePrimary = formPrimarySupplierId === supplierId;
            const existingLink = existingBySupplierId.get(supplierId);
            if (!existingLink) {
              try {
                await spApi.link({
                  supplier_id: supplierId,
                  product_id: savedProductId,
                  is_preferred: shouldBePrimary,
                });
              } catch (error: any) {
                supplierSyncErrors.push(
                  error?.message || t('products_screen.supplier_link_failed', { name: getSupplierNameById(supplierId) })
                );
              }
              continue;
            }

            if (existingLink.is_preferred !== shouldBePrimary) {
              try {
                await spApi.update(existingLink.link_id, { is_preferred: shouldBePrimary });
              } catch (error: any) {
                supplierSyncErrors.push(
                  error?.message || t('products_screen.supplier_update_failed', { name: getSupplierNameById(supplierId) })
                );
              }
            }
          }

          if (supplierSyncErrors.length > 0) {
            Alert.alert(
              t('common.warning', 'Attention'),
              t('products_screen.saved_supplier_links_failed', { error: supplierSyncErrors[0] })
            );
          }
        }
        // Reload data from server
        await loadData();
        if (savedProductId && shouldReturnToDelivery) {
          const context = deliveryReturnContextRef.current;
          deliveryReturnContextRef.current = null;
          if (context) {
            router.push({
              pathname: '/(tabs)/supplier-orders',
              params: {
                delivery_order_id: context.orderId,
                delivery_catalog_id: context.catalogId,
                delivery_product_id: savedProductId,
                delivery_link_token: context.token,
              },
            } as any);
          }
        }
      } else {
        // Offline: Queue & Optimistic Update
        const offlineId = editingProduct ? editingProduct.product_id : `offline_${Date.now()}`;

        await syncService.addToQueue({
          entity: 'product',
          type: editingProduct ? 'update' : 'create',
          payload: editingProduct ? { product_id: offlineId, data } : data,
        });

        const categoryObj = categoryList.find(c => c.category_id === data.category_id);

        const optimisticProduct: Product = {
          product_id: offlineId,
          user_id: 'offline', // Placeholder
          is_active: true,
          ...data,
          created_at: editingProduct ? editingProduct.created_at : new Date().toISOString(),
          updated_at: new Date().toISOString(),
          // Optimistic UI fields
          category_name: categoryObj?.name,
          category_color: categoryObj?.color,
          supplier_name: undefined,
        } as Product;

        setProductList((prev) => {
          let updatedList;
          if (editingProduct) {
            updatedList = prev.map(p => p.product_id === offlineId ? optimisticProduct : p);
          } else {
            updatedList = [optimisticProduct, ...prev];
          }
          // Update cache
          cache.set(KEYS.PRODUCTS, updatedList);
          return updatedList;
        });

        Alert.alert(t('common.offline_mode'), t('products.offline_saved'));
      }

      deliveryReturnContextRef.current = null;
      setShowAddModal(false);
      setEditingProduct(null);
      resetForm();
    } catch (err: any) {
      if (
        editingProduct &&
        err instanceof ApiError &&
        err.message === 'purchase_price_locked_use_stock_in'
      ) {
        Alert.alert(
          t('products.wac_locked_alert'),
          t('products.wac_locked_hint'),
          [
            { text: t('common.cancel'), style: 'cancel' },
            {
              text: t('products.wac_go_to_stock_in'),
              onPress: () => {
                setShowAddModal(false);
                setEditingProduct(null);
                openStockMovementModal(editingProduct, 'in');
              },
            },
          ]
        );
      } else if (err instanceof ApiError && err.message === 'duplicate_sku_in_store') {
        Alert.alert(
          t('common.error'),
          t('products.duplicate_sku_in_store', 'Ce code-barres est déjà utilisé par un autre produit de cette boutique.')
        );
      } else {
        Alert.alert(t('common.error'), err?.message || t('products.create_error'));
      }
    } finally {
      setFormLoading(false);
    }
  }

  async function handleStockMovement() {
    if (!selectedProduct || !movQuantity) return;
    if (!movKind) {
      Alert.alert(t('common.error'), t('products.stock_change_required'));
      return;
    }
    setFormLoading(true);
    try {
      if (isConnected) {
        const previousWac = selectedProduct.purchase_price || 0;
        const previousSell = selectedProduct.selling_price || 0;
        const parsedPurchasePrice = parseFloat(movPurchasePrice.replace(',', '.'));
        const parsedSellingPrice = parseFloat(movSellingPrice.replace(',', '.'));
        const hasSellingChange = movType === 'in'
          && Number.isFinite(parsedSellingPrice)
          && parsedSellingPrice > 0
          && Math.abs(parsedSellingPrice - previousSell) > 1e-6;
        let batch_id = undefined;

        // If adding stock and batch info provided, create batch first
        if (movType === 'in' && movBatchNumber) {
          const batch = await batches.create({
            product_id: selectedProduct.product_id,
            batch_number: movBatchNumber,
            quantity: 0, // Movement will add it
            expiry_date: movExpiryDate ? new Date(movExpiryDate).toISOString() : undefined
          });
          batch_id = batch.batch_id;
        }

        const movement = await stockApi.createMovement({
          product_id: selectedProduct.product_id,
          type: movType,
          quantity: parseInt(movQuantity),
          kind: movKind || undefined,
          reason: movReason,
          batch_id: batch_id,
          purchase_price: movType === 'in' && Number.isFinite(parsedPurchasePrice)
            ? parsedPurchasePrice
            : undefined,
          selling_price: hasSellingChange ? parsedSellingPrice : undefined,
        });
        await loadData();
        if (
          movType === 'in' &&
          (movement.new_purchase_price != null || movement.new_selling_price != null)
        ) {
          const parts: string[] = [];
          if (movement.new_purchase_price != null) {
            parts.push(t('products.wac_updated_toast', {
              old: formatUserCurrency(previousWac, user),
              new: formatUserCurrency(movement.new_purchase_price, user),
            }));
          }
          if (movement.new_selling_price != null) {
            parts.push(`Prix de vente : ${formatUserCurrency(previousSell, user)} → ${formatUserCurrency(movement.new_selling_price, user)}`);
          }
          Alert.alert(t('common.success'), parts.join('\n'));
        }
      } else {
        Alert.alert(t('common.offline'), t('products.movements_offline'));
      }
      setShowStockModal(false);
      setMovQuantity('');
      setMovReason('');
      setMovKind(null);
      setMovBatchNumber('');
      setMovExpiryDate('');
      setMovPurchasePrice('');
      setMovSellingPrice('');
      setSelectedProduct(null);
    } catch (error) {
      console.error(error);
      Alert.alert(t('common.error'), t('products.stock_update_error'));
    } finally {
      setFormLoading(false);
    }
  }

  async function handleReverseMovement(movementId: string, qty: number, type: string) {
    const performReverse = async () => {
      try {
        await stockApi.reverseMovement(movementId);
        Alert.alert(t('common.success'), t('products.movement_reversed'));
        await loadData();
        if (selectedProduct) {
          loadHistory(historyPeriod);
        }
      } catch (err: any) {
        Alert.alert(t('common.error'), err?.message || t('products.reverse_movement_error'));
      }
    };
    const msg = t('products.confirm_reverse_movement', { qty, type: type === 'in' ? t('products.mov_in') : t('products.mov_out') });
    if (Platform.OS === 'web') {
      if (window.confirm(msg)) await performReverse();
    } else {
      Alert.alert(t('common.confirmation'), msg, [
        { text: t('common.cancel'), style: 'cancel' },
        { text: t('common.confirm'), style: 'destructive', onPress: performReverse },
      ]);
    }
  }

  const CAT_COLORS = ['#6366f1', '#8b5cf6', '#ec4899', '#ef4444', '#f97316', '#eab308', '#22c55e', '#14b8a6', '#3b82f6', '#64748b'];

  function openEditCategory(cat: Category) {
    setEditingCategory(cat);
    setCatFormName(cat.name);
    setCatFormColor(cat.color);
  }

  function resetCatForm() {
    setEditingCategory(null);
    setCatFormName('');
    setCatFormColor('#6366f1');
  }

  async function handleSubmitCategory() {
    const trimmedName = catFormName.trim();
    if (!trimmedName) return;
    if (!isConnected) {
      Alert.alert(t('common.offline'), t('products.categories_offline'));
      return;
    }
    const normalized = trimmedName.toLowerCase();
    const duplicate = categoryList.some((cat) => {
      if (editingCategory && cat.category_id === editingCategory.category_id) return false;
      return (cat.name || '').trim().toLowerCase() === normalized;
    });
    if (duplicate) {
      Alert.alert(t('common.warning'), t('products.category_duplicate_error'));
      return;
    }
    setCatFormLoading(true);
    try {
      if (editingCategory) {
        await categoriesApi.update(editingCategory.category_id, { name: trimmedName, color: catFormColor });
      } else {
        await categoriesApi.create({ name: trimmedName, color: catFormColor, icon: 'cube-outline' });
      }
      resetCatForm();
      const cats = await categoriesApi.list();
      setCategoryList(cats);
      await cache.set(KEYS.CATEGORIES, cats);
    } catch (error: any) {
      const message = error?.message || t('products.category_save_error');
      Alert.alert(t('common.error'), message);
    } finally {
      setCatFormLoading(false);
    }
  }

  async function handleImportDefaults() {
    if (!isConnected) {
      Alert.alert(t('common.offline'), t('products.import_offline'));
      return;
    }

    // Check if categories already exist to warn user
    if (categoryList.length > 5) {
      Alert.alert(
        t('common.warning'),
        t('products.confirm_import_msg'),
        [
          { text: t('common.cancel'), style: 'cancel' },
          { text: t('common.import'), onPress: processImport }
        ]
      );
    } else {
      processImport();
    }
  }

  async function processImport() {
    setCatFormLoading(true);
    try {
      const categoriesForSector = getDefaultCategoriesForSector(userSector);
      // Find existing names to avoid duplicates (case insensitive)
      const existingNames = new Set(categoryList.map(c => c.name.toLowerCase()));
      const hasCategory = (canonicalName: string, translatedName: string) =>
        existingNames.has(canonicalName.toLowerCase()) || existingNames.has(translatedName.toLowerCase());
      let importedCount = 0;

      for (const defCat of categoriesForSector) {
        const translatedName = translateCategoryName(t, defCat.name);
        if (!hasCategory(defCat.name, translatedName)) {
          await categoriesApi.create({ ...defCat, name: translatedName });
          importedCount++;
        }
      }

      if (importedCount > 0) {
        const cats = await categoriesApi.list();
        setCategoryList(cats);
        await cache.set(KEYS.CATEGORIES, cats);
        Alert.alert(t('common.success'), `${importedCount} ${t('products.categories_imported')}`);
      } else {
        Alert.alert(t('common.info'), t('products.categories_exist'));
      }
    } catch (e) {
      console.error(e);
      Alert.alert(t('common.error'), t('products.import_error'));
    } finally {
      setCatFormLoading(false);
    }
  }

  async function handleDeleteCategory(catId: string) {
    if (!isConnected) {
      Alert.alert(t('common.offline'), t('products.categories_offline'));
      return;
    }
    try {
      await categoriesApi.delete(catId);
      if (selectedCategory === catId) setSelectedCategory(null);
      const cats = await categoriesApi.list();
      setCategoryList(cats);
      await cache.set(KEYS.CATEGORIES, cats);
    } catch {
      Alert.alert(t('common.error'), t('products.delete_category_error'));
    }
  }

  async function restoreDeletedProducts(productIds: string[]) {
    if (productIds.length === 0) return;
    if (!isConnected) {
      Alert.alert(t('common.offline'), t('products.restore_offline_error', 'La restauration demande une connexion internet.'));
      return;
    }
    try {
      setLoading(true);
      for (const id of productIds) {
        await productsApi.restore(id);
      }
      await loadData();
      Alert.alert(
        t('common.success'),
        productIds.length > 1
          ? t('products.restore_bulk_success', 'Produits restaurés avec succès.')
          : t('products.restore_success', 'Produit restauré avec succès.')
      );
    } catch (err) {
      Alert.alert(t('common.error'), err instanceof ApiError && err.status === 409
        ? err.message
        : t('products.restore_error', 'Impossible de restaurer le produit.'));
      await loadData();
    } finally {
      setLoading(false);
    }
  }

  function handlePermanentDelete(productId: string, productName?: string) {
    Alert.alert(
      t('products.delete_permanent_title', 'Suppression définitive'),
      t('products.delete_permanent_msg', {
        name: productName ?? t('common.this_product'),
        defaultValue: 'Supprimer définitivement {{name}} de la corbeille ?',
      }),
      [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: t('products.delete_permanent', 'Supprimer définitivement'),
          style: 'destructive',
          onPress: async () => {
            if (!isConnected) {
              Alert.alert(t('common.offline'), t('products.delete_permanent_offline', 'Cette action demande une connexion internet.'));
              return;
            }
            try {
              setLoading(true);
              await productsApi.deletePermanent(productId);
              await loadData();
              Alert.alert(t('common.success'), t('products.delete_permanent_success', 'Produit supprimé définitivement.'));
            } catch {
              Alert.alert(t('common.error'), t('products.delete_permanent_error', 'Impossible de supprimer définitivement le produit.'));
              await loadData();
            } finally {
              setLoading(false);
            }
          }
        },
      ]
    );
  }

  function handleDelete(productId: string) {
    const product = productList.find(p => p.product_id === productId);
    Alert.alert(
      t('products.confirm_delete_title'),
      t('products.confirm_delete_msg', { name: product?.name ?? t('common.this_product') }),
      [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: t('common.delete'),
          style: 'destructive',
          onPress: async () => {
            if (isConnected) {
              try {
                await productsApi.delete(productId);
                await loadData();
                Alert.alert(
                  t('products.delete_confirmed_title', 'Produit supprimé'),
                  t('products.delete_restore_hint', 'Le produit a été supprimé. Vous pouvez le restaurer si besoin.'),
                  [
                    { text: t('common.close', 'Fermer'), style: 'cancel' },
                    {
                      text: t('products.restore_cta', 'Restaurer'),
                      onPress: async () => {
                        await restoreDeletedProducts([productId]);
                      }
                    },
                  ]
                );
              } catch {
                Alert.alert(t('common.error'), t('products.delete_error'));
              }
            } else {
              try {
                await syncService.addToQueue({
                  entity: 'product',
                  type: 'delete',
                  payload: { product_id: productId }
                });
                setProductList(prev => {
                  const updated = prev.filter(p => p.product_id !== productId);
                  cache.set(KEYS.PRODUCTS, updated);
                  return updated;
                });
                Alert.alert(t('common.offline_mode'), t('products.offline_delete_queued'));
              } catch {
                Alert.alert(t('common.error'), t('products.offline_delete_error'));
              }
            }
          }
        }
      ]
    );
  }

  function runAfterScannerClosed(action?: () => void) {
    setShowScanner(false);
    InteractionManager.runAfterInteractions(() => {
      action?.();
    });
  }

  function handleScannerClose() {
    const shouldRestoreForm = scannerMode === 'form' && restoreProductModalAfterScannerRef.current;
    restoreProductModalAfterScannerRef.current = false;
    runAfterScannerClosed(shouldRestoreForm ? () => setShowAddModal(true) : undefined);
  }

  function getProductScanCodes(product: Product) {
    return [product.sku, (product as any).barcode]
      .map(code => String(code || '').trim())
      .filter(Boolean);
  }

  function handleBarCodeScanned(data: string) {
    if (scannerMode === 'search') {
      const code = String(data || '').trim();
      const matches = productList.filter(product => getProductScanCodes(product).includes(code));
      runAfterScannerClosed(() => {
        if (matches.length === 1) {
          openEditModal(matches[0]);
        } else if (matches.length > 1) {
          Alert.alert(
            t('common.error'),
            t('products.duplicate_sku_in_store', 'Ce code-barres est déjà utilisé par un autre produit de cette boutique.')
          );
        } else {
          openNewProductModal({ sku: code });
        }
      });
    } else {
      setFormSku(data);
      const shouldRestoreForm = restoreProductModalAfterScannerRef.current;
      restoreProductModalAfterScannerRef.current = false;
      runAfterScannerClosed(shouldRestoreForm ? () => setShowAddModal(true) : undefined);
    }
  }

  function handleProductModalDismiss() {
    if (!openScannerAfterProductModalDismiss) return;
    setOpenScannerAfterProductModalDismiss(false);
    InteractionManager.runAfterInteractions(() => setShowScanner(true));
  }

  function openScanner(mode: 'search' | 'form') {
    setScannerMode(mode);
    if (mode === 'form' && showAddModal) {
      restoreProductModalAfterScannerRef.current = true;
      if (Platform.OS === 'ios') {
        setOpenScannerAfterProductModalDismiss(true);
        setShowAddModal(false);
        return;
      }
      setShowAddModal(false);
      InteractionManager.runAfterInteractions(() => setShowScanner(true));
      return;
    }
    restoreProductModalAfterScannerRef.current = false;
    setShowScanner(true);
  }

  async function uploadToServer(base64: string) {
    setImageUploading(true);
    const appendImage = (image: string) => {
      setFormImages((prev) => {
        const next = [...prev, image].slice(0, MAX_PRODUCT_IMAGES);
        setFormImage(next[0] || null);
        return next;
      });
    };
    try {
      const result = await uploads.image(base64, 'products');
      appendImage(result.url);
    } catch {
      // Fallback: store base64 locally if upload fails
      appendImage('data:image/jpeg;base64,' + base64);
    } finally {
      setImageUploading(false);
    }
  }

  async function pickImage() {
    Alert.alert(
      t('products.add_photo_title'),
      t('products.choose_source'),
      [
        {
          text: t('products.camera'),
          onPress: async () => {
            const permission = await ImagePicker.requestCameraPermissionsAsync();
            if (permission.granted) {
              const result = await ImagePicker.launchCameraAsync({
                mediaTypes: ImagePicker.MediaTypeOptions.Images,
                allowsEditing: true,
                aspect: [1, 1],
                quality: 0.6,
                base64: true,
              });
              if (!result.canceled && result.assets[0].base64) {
                uploadToServer(result.assets[0].base64);
              }
            }
          }
        },
        {
          text: t('products.gallery'),
          onPress: async () => {
            const result = await ImagePicker.launchImageLibraryAsync({
              mediaTypes: ImagePicker.MediaTypeOptions.Images,
              allowsEditing: true,
              aspect: [1, 1],
              quality: 0.6,
              base64: true,
            });
            if (!result.canceled && result.assets[0].base64) {
              uploadToServer(result.assets[0].base64);
            }
          }
        },
        { text: t('common.cancel'), style: "cancel" }
      ]
    );
  }

  function toggleSelection(id: string) {
    setSelectedProductIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function openBulkEditModal() {
    if (selectedProducts.length === 0) return;
    const initialNames: Record<string, string> = {};
    const initialPrices: Record<string, string> = {};
    const initialPurchases: Record<string, string> = {};
    const initialStocks: Record<string, string> = {};
    selectedProducts.forEach((product) => {
      initialNames[product.product_id] = String(product.name ?? '');
      initialPrices[product.product_id] = String(product.selling_price ?? '');
      initialPurchases[product.product_id] = String(product.purchase_price ?? '');
      initialStocks[product.product_id] = String(product.quantity ?? '');
    });
    setBulkNameValues(initialNames);
    setBulkPriceValues(initialPrices);
    setBulkPurchaseValues(initialPurchases);
    setBulkStockValues(initialStocks);
    setShowBulkEditModal(true);
  }

  function closeBulkEditModal() {
    setShowBulkEditModal(false);
    setBulkEditSearch('');
    setBulkNameValues({});
    setBulkPriceValues({});
    setBulkPurchaseValues({});
    setBulkStockValues({});
    setBulkQuickCreateName('');
    setBulkQuickCreatePurchasePrice('');
    setBulkQuickCreateSellingPrice('');
    setBulkQuickCreateStock('');
    setBulkQuickCreateSaving(false);
    setBulkPriceSaving(false);
  }

  function removeProductFromBulkEdit(productId: string) {
    setBulkNameValues((prev) => {
      const next = { ...prev };
      delete next[productId];
      return next;
    });
    setSelectedProductIds((prev) => {
      const next = new Set(prev);
      next.delete(productId);
      if (next.size === 0) {
        setIsSelectionMode(false);
        setShowBulkEditModal(false);
      }
      return next;
    });
    setBulkPriceValues((prev) => {
      const next = { ...prev };
      delete next[productId];
      return next;
    });
    setBulkPurchaseValues((prev) => {
      const next = { ...prev };
      delete next[productId];
      return next;
    });
    setBulkStockValues((prev) => {
      const next = { ...prev };
      delete next[productId];
      return next;
    });
  }

  async function handleQuickCreateBulkProduct() {
    const trimmedName = bulkQuickCreateName.trim();
    if (!trimmedName) {
      Alert.alert(t('common.error'), t('products.quick_add_name_required', 'Ajoutez d’abord le nom du produit.'));
      return;
    }
    if (!isConnected) {
      Alert.alert(t('common.error'), t('products.quick_add_connection_required', 'Une connexion internet est nécessaire pour créer ce produit rapidement.'));
      return;
    }

    const parseField = (value: string, fieldKey: string) => {
      const normalized = value.replace(',', '.').trim();
      if (!normalized) return 0;
      const parsed = Number(normalized);
      if (!Number.isFinite(parsed) || parsed < 0) {
        throw new Error(t(fieldKey));
      }
      return parsed;
    };

    try {
      setBulkQuickCreateSaving(true);
      const purchasePrice = parseField(bulkQuickCreatePurchasePrice, 'products.quick_add_purchase_invalid');
      const sellingPrice = parseField(bulkQuickCreateSellingPrice, 'products.quick_add_selling_invalid');
      const quantity = parseField(bulkQuickCreateStock, 'products.quick_add_stock_invalid');
      const measurement = normalizeProductMeasurement({
        unit: 'piece',
        display_unit: 'piece',
        pricing_unit: 'piece',
        measurement_type: inferMeasurementType('piece'),
        allows_fractional_sale: false,
        quantity_precision: 1,
      });
      const created = await createProductWithDuplicateReview({
        name: trimmedName,
        purchase_price: purchasePrice,
        selling_price: sellingPrice,
        quantity,
        unit: measurement.unit,
        measurement_type: measurement.measurement_type,
        display_unit: measurement.display_unit,
        pricing_unit: measurement.pricing_unit,
        allows_fractional_sale: measurement.allows_fractional_sale,
        quantity_precision: measurement.quantity_precision,
        min_stock: 0,
      });
      if (!created) return;

      setProductList((prev) => [created, ...prev.filter((product) => product.product_id !== created.product_id)]);
      setServerSearchResults((prev) => prev ? [created, ...prev.filter((product) => product.product_id !== created.product_id)] : prev);
      setProductsTotal((prev) => prev + 1);
      setSelectedProductIds((prev) => {
        const next = new Set(prev);
        next.add(created.product_id);
        return next;
      });
      setBulkPriceValues((prev) => ({ ...prev, [created.product_id]: String(created.selling_price ?? sellingPrice) }));
      setBulkPurchaseValues((prev) => ({ ...prev, [created.product_id]: String(created.purchase_price ?? purchasePrice) }));
      setBulkStockValues((prev) => ({ ...prev, [created.product_id]: String(created.quantity ?? quantity) }));
      setBulkQuickCreateName('');
      setBulkQuickCreatePurchasePrice('');
      setBulkQuickCreateSellingPrice('');
      setBulkQuickCreateStock('');
      setBulkEditSearch(trimmedName);
      Alert.alert(t('common.success'), t('products.quick_add_success', 'Produit ajouté à la sélection.'));
    } catch (error: any) {
      Alert.alert(t('common.error'), error?.message || t('products.quick_add_error', 'Impossible de créer le produit.'));
    } finally {
      setBulkQuickCreateSaving(false);
    }
  }

  function updateLocalProductSellingPrices(updates: Array<{ product_id: string; selling_price: number }>) {
    if (updates.length === 0) return;
    const updatesMap = new Map(updates.map((entry) => [entry.product_id, entry.selling_price]));
    const applyUpdates = (items: Product[]) =>
      items.map((product) => {
        const nextSellingPrice = updatesMap.get(product.product_id);
        if (nextSellingPrice === undefined) return product;
        return {
          ...product,
          selling_price: nextSellingPrice,
          updated_at: new Date().toISOString(),
        };
      });

    setProductList((prev) => applyUpdates(prev));
    setServerSearchResults((prev) => (prev ? applyUpdates(prev) : prev));
  }

  function updateLocalProductNames(updates: Array<{ product_id: string; name: string }>) {
    if (updates.length === 0) return;
    const updatesMap = new Map(updates.map((entry) => [entry.product_id, entry.name]));
    const applyUpdates = (items: Product[]) =>
      items.map((product) => {
        const nextName = updatesMap.get(product.product_id);
        if (!nextName) return product;
        return {
          ...product,
          name: nextName,
          updated_at: new Date().toISOString(),
        };
      });

    setProductList((prev) => applyUpdates(prev));
    setServerSearchResults((prev) => (prev ? applyUpdates(prev) : prev));
  }

  function updateLocalProductQuantities(updates: Array<{ product_id: string; quantity: number }>) {
    if (updates.length === 0) return;
    const updatesMap = new Map(updates.map((entry) => [entry.product_id, entry.quantity]));
    const applyUpdates = (items: Product[]) =>
      items.map((product) => {
        const nextQuantity = updatesMap.get(product.product_id);
        if (nextQuantity === undefined) return product;
        return {
          ...product,
          quantity: nextQuantity,
          updated_at: new Date().toISOString(),
        };
      });

    setProductList((prev) => applyUpdates(prev));
    setServerSearchResults((prev) => (prev ? applyUpdates(prev) : prev));
  }

  function removeProductsLocally(productIds: string[]) {
    if (productIds.length === 0) return;
    const idsToRemove = new Set(productIds);
    setProductList((prev) => prev.filter((product) => !idsToRemove.has(product.product_id)));
    setServerSearchResults((prev) => (
      prev ? prev.filter((product) => !idsToRemove.has(product.product_id)) : prev
    ));
    setProductsTotal((prev) => Math.max(0, prev - productIds.length));
    setDeletedProducts((prev) => prev.filter((product) => !idsToRemove.has(product.product_id)));
    cache.get<Product[]>(KEYS.PRODUCTS)
      .then((cached) => {
        if (!cached) return;
        return cache.set(
          KEYS.PRODUCTS,
          cached.filter((product) => !idsToRemove.has(product.product_id))
        );
      })
      .catch(() => { /* ignore cache write errors */ });
  }

  async function handleBulkEditUpdate() {
    if (selectedProducts.length === 0) return;

    const priceUpdates: Array<{ product_id: string; selling_price?: number; purchase_price?: number }> = [];
    const stockMovements: Array<{ product_id: string; name: string; type: 'in' | 'out'; quantity: number }> = [];
    const targetQuantities: Array<{ product_id: string; quantity: number }> = [];

    for (const product of selectedProducts) {
      let hasPriceUpdate = false;
      const updatePayload: { product_id: string; selling_price?: number; purchase_price?: number } = { product_id: product.product_id };

      // Selling price
      const rawSelling = bulkPriceValues[product.product_id];
      if (rawSelling != null) {
        const normSelling = rawSelling.replace(',', '.').trim();
        if (normSelling) {
          const parsedSelling = Number(normSelling);
          if (!Number.isFinite(parsedSelling) || parsedSelling < 0) {
            Alert.alert(t('common.error'), t('products.bulk_price_invalid_value', { name: product.name }));
            return;
          }
          if (parsedSelling !== Number(product.selling_price ?? 0)) {
            updatePayload.selling_price = parsedSelling;
            hasPriceUpdate = true;
          }
        }
      }

      // Purchase price
      const rawPurchase = bulkPurchaseValues[product.product_id];
      if (rawPurchase != null) {
        const normPurchase = rawPurchase.replace(',', '.').trim();
        if (normPurchase) {
          const parsedPurchase = Number(normPurchase);
          if (!Number.isFinite(parsedPurchase) || parsedPurchase < 0) {
            Alert.alert(t('common.error'), t('products.bulk_price_invalid_value', { name: product.name }));
            return;
          }
          if (parsedPurchase !== Number(product.purchase_price ?? 0)) {
            updatePayload.purchase_price = parsedPurchase;
            hasPriceUpdate = true;
          }
        }
      }

      if (hasPriceUpdate) {
        priceUpdates.push(updatePayload);
      }

      // Stock
      const rawStock = bulkStockValues[product.product_id];
      if (rawStock != null) {
        const normStock = rawStock.replace(',', '.').trim();
        if (normStock) {
          const targetQuantity = Number(normStock);
          if (!Number.isFinite(targetQuantity) || targetQuantity < 0) {
            Alert.alert(t('common.error'), t('products.bulk_stock_invalid_value', { name: product.name }));
            return;
          }
          const currentQuantity = Number(product.quantity ?? 0);
          const delta = targetQuantity - currentQuantity;
          if (Math.abs(delta) > 0.000001) {
            stockMovements.push({
              product_id: product.product_id,
              name: product.name,
              type: delta > 0 ? 'in' : 'out',
              quantity: Math.abs(delta),
            });
            targetQuantities.push({ product_id: product.product_id, quantity: targetQuantity });
          }
        }
      }
    }

    if (priceUpdates.length === 0 && stockMovements.length === 0) {
      Alert.alert(t('common.info'), t('products.bulk_no_changes', "Aucune modification détectée."));
      return;
    }

    setBulkPriceSaving(true);
    try {
      if (priceUpdates.length > 0) {
        if (isConnected) {
          await productsApi.bulkUpdatePrices(priceUpdates as any);
        } else {
          await syncService.addToQueue({
            entity: 'product',
            type: 'update',
            endpoint: '/products/bulk-update-prices',
            method: 'POST',
            payload: { updates: priceUpdates },
          });
        }
        
        // Update local price values
        setProductList((prev) => prev.map(p => {
          const update = priceUpdates.find(u => u.product_id === p.product_id);
          if (update) {
            return {
              ...p,
              ...(update.selling_price !== undefined && { selling_price: update.selling_price }),
              ...(update.purchase_price !== undefined && { purchase_price: update.purchase_price })
            };
          }
          return p;
        }));
      }

      if (stockMovements.length > 0) {
        const successfulTargetQuantities: Array<{ product_id: string; quantity: number }> = [];
        for (const movement of stockMovements) {
          try {
            await stockApi.createMovement({
              product_id: movement.product_id,
              type: movement.type,
              quantity: movement.quantity,
              reason: t('products.bulk_stock_reason'),
            });
            const target = targetQuantities.find((item) => item.product_id === movement.product_id);
            if (target) successfulTargetQuantities.push(target);
          } catch (error) {
            console.error("Stock update error:", error);
          }
        }
        updateLocalProductQuantities(successfulTargetQuantities);
      }

      closeBulkEditModal();
      setSelectedProductIds(new Set());
      setIsSelectionMode(false);
      await loadData();
      Alert.alert(t('common.success'), t('products.bulk_success', "Mise à jour réussie"));
    } catch (error: any) {
      Alert.alert(t('common.error'), error?.message || t('products.bulk_error', "Erreur lors de la mise à jour"));
    } finally {
      setBulkPriceSaving(false);
    }
  }



  async function handleBulkDelete() {
    if (selectedProductIds.size === 0) return;
    Alert.alert(
      t('products.bulk_delete_title'),
      t('products.bulk_delete_msg', { count: selectedProductIds.size }),
      [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: t('common.delete'),
          style: 'destructive',
          onPress: async () => {
            const ids = Array.from(selectedProductIds);
            setBulkDeleteSaving(true);
            setBulkDeleteProcessedCount(0);
            setBulkDeleteTotalCount(ids.length);
            lastBulkDeletedIdsRef.current = ids;
            removeProductsLocally(ids);
            try {
              const job = await productsApi.createDeleteJob(ids);
              setTrackedDeleteJob(job);
              setBulkDeleteProcessedCount(job.processed_products);
              setBulkDeleteTotalCount(job.total_products);
              setSelectedProductIds(new Set());
              setIsSelectionMode(false);
              Alert.alert(
                t('products.bulk_delete_started_title'),
                t('products.bulk_delete_started_msg', { count: job.total_products }),
              );
            } catch (error) {
              lastBulkDeletedIdsRef.current = [];
              Alert.alert(t('common.error'), t('products.error_delete_failed'));
              await loadData();
              setBulkDeleteSaving(false);
              setBulkDeleteProcessedCount(0);
              setBulkDeleteTotalCount(0);
              setSelectedProductIds(new Set());
              setIsSelectionMode(false);
            }
          }
        }
      ]
    );
  }

  async function handleBulkEditUpdateEnhanced() {
    if (selectedProducts.length === 0) return;

    const nameUpdates: Array<{ product_id: string; name: string }> = [];
    const priceUpdates: Array<{ product_id: string; selling_price?: number; purchase_price?: number }> = [];
    const stockMovements: Array<{ product_id: string; name: string; type: 'in' | 'out'; quantity: number }> = [];
    const targetQuantities: Array<{ product_id: string; quantity: number }> = [];

    for (const product of selectedProducts) {
      const nextName = String(bulkNameValues[product.product_id] ?? product.name ?? '').trim();
      if (!nextName) {
        Alert.alert(
          t('common.error'),
          t('products.bulk_name_required', { name: product.name, defaultValue: 'Le nom du produit {{name}} ne peut pas être vide.' }),
        );
        return;
      }
      if (nextName !== product.name) {
        nameUpdates.push({ product_id: product.product_id, name: nextName });
      }

      let hasPriceUpdate = false;
      const updatePayload: { product_id: string; selling_price?: number; purchase_price?: number } = { product_id: product.product_id };

      const rawSelling = bulkPriceValues[product.product_id];
      if (rawSelling != null) {
        const normSelling = rawSelling.replace(',', '.').trim();
        if (normSelling) {
          const parsedSelling = Number(normSelling);
          if (!Number.isFinite(parsedSelling) || parsedSelling < 0) {
            Alert.alert(t('common.error'), t('products.bulk_price_invalid_value', { name: product.name }));
            return;
          }
          if (parsedSelling !== Number(product.selling_price ?? 0)) {
            updatePayload.selling_price = parsedSelling;
            hasPriceUpdate = true;
          }
        }
      }

      const rawPurchase = bulkPurchaseValues[product.product_id];
      if (rawPurchase != null) {
        const normPurchase = rawPurchase.replace(',', '.').trim();
        if (normPurchase) {
          const parsedPurchase = Number(normPurchase);
          if (!Number.isFinite(parsedPurchase) || parsedPurchase < 0) {
            Alert.alert(t('common.error'), t('products.bulk_price_invalid_value', { name: product.name }));
            return;
          }
          if (parsedPurchase !== Number(product.purchase_price ?? 0)) {
            updatePayload.purchase_price = parsedPurchase;
            hasPriceUpdate = true;
          }
        }
      }

      if (hasPriceUpdate) {
        priceUpdates.push(updatePayload);
      }

      const rawStock = bulkStockValues[product.product_id];
      if (rawStock != null) {
        const normStock = rawStock.replace(',', '.').trim();
        if (normStock) {
          const targetQuantity = Number(normStock);
          if (!Number.isFinite(targetQuantity) || targetQuantity < 0) {
            Alert.alert(t('common.error'), t('products.bulk_stock_invalid_value', { name: product.name }));
            return;
          }
          const currentQuantity = Number(product.quantity ?? 0);
          const delta = targetQuantity - currentQuantity;
          if (Math.abs(delta) > 0.000001) {
            stockMovements.push({
              product_id: product.product_id,
              name: nextName,
              type: delta > 0 ? 'in' : 'out',
              quantity: Math.abs(delta),
            });
            targetQuantities.push({ product_id: product.product_id, quantity: targetQuantity });
          }
        }
      }
    }

    if (nameUpdates.length === 0 && priceUpdates.length === 0 && stockMovements.length === 0) {
      Alert.alert(t('common.info'), t('products.bulk_no_changes', 'Aucune modification détectée.'));
      return;
    }

    setBulkPriceSaving(true);
    try {
      if (nameUpdates.length > 0) {
        for (const update of nameUpdates) {
          await productsApi.update(update.product_id, { name: update.name });
        }
        updateLocalProductNames(nameUpdates);
      }

      if (priceUpdates.length > 0) {
        if (isConnected) {
          await productsApi.bulkUpdatePrices(priceUpdates as any);
        } else {
          await syncService.addToQueue({
            entity: 'product',
            type: 'update',
            endpoint: '/products/bulk-update-prices',
            method: 'POST',
            payload: { updates: priceUpdates },
          });
        }

        setProductList((prev) => prev.map((product) => {
          const update = priceUpdates.find((entry) => entry.product_id === product.product_id);
          if (update) {
            return {
              ...product,
              ...(update.selling_price !== undefined && { selling_price: update.selling_price }),
              ...(update.purchase_price !== undefined && { purchase_price: update.purchase_price }),
            };
          }
          return product;
        }));
      }

      if (stockMovements.length > 0) {
        const successfulTargetQuantities: Array<{ product_id: string; quantity: number }> = [];
        for (const movement of stockMovements) {
          try {
            await stockApi.createMovement({
              product_id: movement.product_id,
              type: movement.type,
              quantity: movement.quantity,
              reason: t('products.bulk_stock_reason'),
            });
            const target = targetQuantities.find((item) => item.product_id === movement.product_id);
            if (target) successfulTargetQuantities.push(target);
          } catch (error) {
            console.error('Stock update error:', error);
          }
        }
        updateLocalProductQuantities(successfulTargetQuantities);
      }

      closeBulkEditModal();
      setSelectedProductIds(new Set());
      setIsSelectionMode(false);
      await loadData();
      Alert.alert(t('common.success'), t('products.bulk_success', 'Mise à jour réussie'));
    } catch (error: any) {
      Alert.alert(t('common.error'), error?.message || t('products.bulk_error', 'Erreur lors de la mise à jour'));
    } finally {
      setBulkPriceSaving(false);
    }
  }

  async function handleBulkCategoryUpdate(catId: string) {
    if (selectedProductIds.size === 0) return;
    setLoading(true);
    try {
      const ids = Array.from(selectedProductIds);
      for (const id of ids) {
        await productsApi.update(id, { category_id: catId } as any);
      }
      setSelectedProductIds(new Set());
      setIsSelectionMode(false);
      await loadData();
      Alert.alert(t('common.success'), t('products.success_categories_updated'));
    } catch (error) {
      Alert.alert(t('common.error'), t('products.error_categories_update_failed'));
    } finally {
      setLoading(false);
    }
  }

  async function exportCatalog() {
    const list = selectedProductIds.size > 0
      ? selectedProducts
      : filtered;

    if (list.length === 0) {
      Alert.alert(t('common.info'), t('products.error_no_products_to_export'));
      return;
    }

    const html = `
      <html>
        <head>
          <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, minimum-scale=1.0, user-scalable=no" />
          <style>
            body { 
              font-family: 'Helvetica', sans-serif; 
              padding: 20px; 
              background-color: #ffffff; 
              margin: 0;
            }
            h1 { text-align: center; color: #7c3aed; margin-bottom: 30px; font-size: 24px; }
            .grid { 
              display: flex;
              flex-wrap: wrap;
              gap: 20px;
              justify-content: center;
            }
            .card { 
              border: 1px solid #f0f0f0; 
              border-radius: 12px; 
              padding: 15px; 
              text-align: center; 
              width: 160px;
              background-color: #ffffff;
            }
            .price { font-weight: bold; color: #7c3aed; margin-top: 10px; font-size: 18px; }
            .name { font-weight: 600; margin-top: 10px; font-size: 14px; color: #333; height: 40px; overflow: hidden; }
            img { width: 140px; height: 140px; object-fit: cover; border-radius: 8px; background-color: #f9f9f9; }
            .placeholder { width: 140px; height: 140px; background: #f8f9fa; border-radius: 8px; margin: auto; display: flex; align-items: center; justify-content: center; font-size: 40px; }
          </style>
        </head>
        <body>
          <h1>${user?.name || t('common.my_store')} - ${t('products.catalog_title')}</h1>
          <div class="grid">
            ${list.map(p => `
              <div class="card">
                ${p.image ? `<img src="${uploads.getFullUrl(p.image) || p.image}" />` : '<div class="placeholder">📦</div>'}
                <div class="name">${p.name}</div>
                <div class="price">${formatUserCurrency(p.selling_price, user)}</div>
              </div>
            `).join('')}
          </div>
        </body>
      </html>
    `;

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
    } catch (error) {
      Alert.alert(t('common.error'), t('products.error_export_catalog_failed'));
    }
  }

  async function printLabel(product: Product) {
    const html = `
      <html>
        <head>
          <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, minimum-scale=1.0, user-scalable=no" />
          <style>
            @page { size: 50mm 30mm; margin: 0; }
            body { 
              margin: 0; 
              padding: 0; 
              background-color: #ffffff; 
              width: 50mm; 
              height: 30mm; 
              display: flex; 
              flex-direction: column; 
              align-items: center; 
              justify-content: center;
              font-family: 'Helvetica', sans-serif;
            }
            .container {
              width: 100%;
              text-align: center;
              padding: 2mm;
              box-sizing: border-box;
            }
            h1 { font-size: 14px; margin: 0; color: #000; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
            .price { font-size: 16px; font-weight: bold; color: #7c3aed; margin: 1mm 0; }
            .qr { width: 14mm; height: 14mm; margin: 1mm auto; display: block; }
            .sku { font-size: 8px; color: #666; margin-top: 1mm; }
          </style>
        </head>
        <body>
          <div class="container">
            <h1>${product.name}</h1>
            <div class="price">${formatUserCurrency(product.selling_price, user)}</div>
            <img class="qr" src="https://api.qrserver.com/v1/create-qr-code/?size=100x100&data=${product.sku || product.product_id}" />
            <div class="sku">SKU: ${product.sku || product.product_id.slice(-6).toUpperCase()}</div>
          </div>
        </body>
      </html>
    `;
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
    } catch (error) {
      Alert.alert(t('common.error'), t('products.error_print_label_failed'));
    }
  }

  async function exportInventoryPdf() {
    if (filtered.length === 0) {
      Alert.alert(t('common.info'), t('products.error_no_products_to_export'));
      return;
    }
    const totalValue = filtered.reduce((s, p) => s + p.quantity * p.purchase_price, 0);
    const lowStock = filtered.filter((p) => p.quantity <= p.min_stock).length;
    const outOfStock = filtered.filter((p) => p.quantity === 0).length;

    try {
      await generateAndSharePdf({
        storeName: user?.name || t('common.my_store'),
        reportTitle: t('products.inventory_report_title'),
        subtitle: t('products.product_count', { count: filtered.length }),
        kpis: [
          { label: t('products.kpi_products'), value: filtered.length.toString() },
          { label: t('products.kpi_stock_value'), value: formatUserCurrency(totalValue, user) },
          { label: t('products.kpi_low_stock'), value: lowStock.toString(), color: '#FF9800' },
          { label: t('products.kpi_out_of_stock'), value: outOfStock.toString(), color: '#f44336' },
        ],
        sections: [{
          title: t('products.report_section_stock'),
          headers: [
            t('products.pdf_headers.product'),
            t('products.pdf_headers.category'),
            t('products.pdf_headers.qty'),
            t('products.pdf_headers.unit'),
            t('products.pdf_headers.purchase_price'),
            t('products.pdf_headers.selling_price'),
            t('products.pdf_headers.value')
          ],
          alignRight: [2, 4, 5, 6],
          rows: filtered.map((p) => {
            const cat = categoryList.find((c: Category) => c.category_id === p.category_id);
            return [
              p.name,
              cat?.name || '-',
              p.quantity.toString(),
              p.unit,
              formatUserCurrency(p.purchase_price, user),
              formatUserCurrency(p.selling_price, user),
              formatUserCurrency(p.quantity * p.purchase_price, user),
            ];
          }),
        }],
      });
    } catch {
      Alert.alert(t('common.error'), t('products.pdf_error'));
    }
  }

  function renderProductsHeader() {
    return (
      <>
        {isRestaurant && (
          <View style={{
            flexDirection: 'row',
            gap: 6,
            padding: 4,
            marginBottom: Spacing.sm,
            borderRadius: BorderRadius.md,
            borderWidth: 1,
            borderColor: colors.glassBorder,
            backgroundColor: colors.glass,
          }}>
            <TouchableOpacity
              onPress={() => setRestaurantCatalogTab('menu')}
              style={{
                flex: 1,
                paddingVertical: 9,
                borderRadius: BorderRadius.sm,
                alignItems: 'center',
                backgroundColor: restaurantCatalogTab === 'menu' ? colors.primary : 'transparent',
              }}
            >
              <Text style={{ fontSize: 12, fontWeight: '800', color: restaurantCatalogTab === 'menu' ? '#fff' : colors.textSecondary }}>
                La Carte
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => setRestaurantCatalogTab('ingredients')}
              style={{
                flex: 1,
                paddingVertical: 9,
                borderRadius: BorderRadius.sm,
                alignItems: 'center',
                backgroundColor: restaurantCatalogTab === 'ingredients' ? colors.primary : 'transparent',
              }}
            >
              <Text style={{ fontSize: 12, fontWeight: '800', color: restaurantCatalogTab === 'ingredients' ? '#fff' : colors.textSecondary }}>
                Ingrédients
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => setShowRestaurantProduction(true)}
              style={{
                flex: 1,
                paddingVertical: 9,
                borderRadius: BorderRadius.sm,
                alignItems: 'center',
                backgroundColor: 'transparent',
              }}
            >
              <Text style={{ fontSize: 12, fontWeight: '800', color: colors.textSecondary }}>
                Fiches tech.
              </Text>
            </TouchableOpacity>
          </View>
        )}
        {isRestaurant && restaurantCatalogTab === 'menu' && soldOutMenuDishes.length > 0 && (
          <View style={{ padding: 10, borderRadius: BorderRadius.md, backgroundColor: colors.danger + '12', borderWidth: 1, borderColor: colors.danger + '45', marginBottom: Spacing.sm, gap: 6 }}>
            <Text style={{ color: colors.danger, fontSize: 12, fontWeight: '800' }}>
              Plats épuisés (86) : {soldOutMenuDishes.length} — touchez pour remettre disponible
            </Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              {soldOutMenuDishes.map((dish) => (
                <TouchableOpacity
                  key={dish.product_id}
                  onPress={() => void toggleDish86(dish)}
                  disabled={toggling86Id === dish.product_id}
                  style={{ paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999, borderWidth: 1, borderColor: colors.danger + '60', backgroundColor: colors.danger + '16' }}
                >
                  <Text style={{ color: colors.danger, fontSize: 12, fontWeight: '700' }}>{dish.name} · Épuisé — remettre</Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>
        )}
        {trackedDeleteJob && (trackedDeleteJob.status === 'queued' || trackedDeleteJob.status === 'running') && (
          <View style={[styles.supplyCard, { borderColor: colors.danger + '40', backgroundColor: colors.danger + '12' }]}>
            <ActivityIndicator color={colors.danger} />
            <View style={{ flex: 1 }}>
              <Text style={[styles.supplyTitle, { color: colors.danger }]}>
                {t('products.bulk_delete_running_title')}
              </Text>
              <Text style={styles.supplySubtitle}>
                {t('products.bulk_delete_running_msg', {
                  processed: bulkDeleteProcessedCount || trackedDeleteJob.processed_products,
                  total: bulkDeleteTotalCount || trackedDeleteJob.total_products,
                })}
              </Text>
            </View>
          </View>
        )}
        <View style={styles.headerActionRow}>
          <View style={styles.headerActionRowGroup}>
            {!isRestaurant && (
              <TouchableOpacity
                style={[styles.headerActionChip, isInventoryMode && { backgroundColor: colors.primary + '20', borderColor: colors.primary }]}
                onPress={() => {
                  setIsInventoryMode(!isInventoryMode);
                  if (!isInventoryMode) {
                    setInventoryValues({});
                  }
                  Alert.alert(
                    isInventoryMode ? t('products.normal_mode') : t('products.inventory_mode'),
                    isInventoryMode ? t('products.normal_mode_desc') : t('products.inventory_mode_desc')
                  );
                }}
              >
                <Ionicons name="clipboard-outline" size={20} color={isInventoryMode ? colors.primary : colors.text} />
                <Text numberOfLines={1} style={[styles.headerActionText, isInventoryMode && { color: colors.primary }]}>
                  {isInventoryMode ? 'Inventaire actif' : 'Inventaire'}
                </Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity
              style={[styles.headerActionChip, { backgroundColor: colors.success + '18', borderColor: colors.success + '40' }]}
              onPress={handleExportCSV}
            >
              <Ionicons name="download-outline" size={20} color={colors.primary} />
              <Text numberOfLines={1} style={styles.headerActionText}>{t('products_screen.exporter')}</Text>
            </TouchableOpacity>
            {canWrite && (
              <TouchableOpacity
                style={[styles.headerActionChip, { backgroundColor: colors.danger + '16', borderColor: colors.danger + '40' }]}
                onPress={() => setShowTrashModal(true)}
              >
                <Ionicons name="trash-outline" size={20} color={colors.danger} />
                {deletedProducts.length > 0 && (
                  <Text numberOfLines={1} style={[styles.headerActionText, { color: colors.danger }]}>
                    {deletedProducts.length}
                  </Text>
                )}
              </TouchableOpacity>
            )}
          </View>
          {canWrite && (
            <View style={styles.headerActionRowGroup}>
              <TouchableOpacity
                style={[styles.headerActionChip, isSelectionMode && { backgroundColor: colors.primary + '20', borderColor: colors.primary }]}
                onPress={() => {
                  setIsSelectionMode(!isSelectionMode);
                  if (isSelectionMode) setSelectedProductIds(new Set());
                }}
              >
                <Ionicons name={isSelectionMode ? "close" : "list-outline"} size={20} color={isSelectionMode ? colors.primaryLight : colors.text} />
                <Text numberOfLines={1} style={[styles.headerActionText, isSelectionMode && { color: colors.primary }]}>
                  {isSelectionMode ? t('products_screen.fermer_la_selection') : t('products_screen.selection')}
                </Text>
              </TouchableOpacity>
              <GuideTarget id="products.add">
                <TouchableOpacity
                  style={[styles.headerActionChip, styles.headerActionPrimaryChip]}
                  onPress={() => setShowAddMenu(!showAddMenu)}
                >
                  <Ionicons name={showAddMenu ? "close" : "add"} size={20} color="#fff" />
                  <Text numberOfLines={1} style={styles.headerActionPrimaryText}>{showAddMenu ? 'Fermer' : 'Ajouter'}</Text>
                </TouchableOpacity>
              </GuideTarget>
            </View>
          )}
        </View>
        {showAddMenu && canWrite && (
          <View style={{ backgroundColor: colors.glass, borderRadius: BorderRadius.md, borderWidth: 1, borderColor: colors.glassBorder, padding: Spacing.sm, marginTop: Spacing.xs, gap: 6 }}>
            {!user?.parent_user_id && (
              <TouchableOpacity
                style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, paddingVertical: 8, paddingHorizontal: Spacing.sm }}
                onPress={() => { setShowAddMenu(false); setMigrationInitialMode('home'); setMigrationInitialUrl(''); setShowDataMigration(true); }}
              >
                <Ionicons name="swap-horizontal-outline" size={20} color={colors.primary} />
                <View style={{ flex: 1 }}>
                  <Text style={{ color: colors.text, fontSize: FontSize.md }}>{t('data_migration.menu_label')}</Text>
                  <Text style={{ color: colors.textMuted, fontSize: FontSize.xs }}>{t('data_migration.menu_hint')}</Text>
                </View>
              </TouchableOpacity>
            )}
            <GuideTarget id="products.menu.add">
            <TouchableOpacity
              style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, paddingVertical: 8, paddingHorizontal: Spacing.sm }}
              onPress={() => { setShowAddMenu(false); openNewProductModal(); }}
            >
              <Ionicons name="add-circle-outline" size={20} color={colors.primary} />
              <Text style={{ color: colors.text, fontSize: FontSize.md }}>{isRestaurant ? t('restaurant.add_dish', 'Ajouter un plat') : t('products.add_product')}</Text>
            </TouchableOpacity>
            </GuideTarget>
            {!isRestaurant && !user?.parent_user_id && (
              <TouchableOpacity
                style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, paddingVertical: 8, paddingHorizontal: Spacing.sm }}
                onPress={() => {
                  setShowAddMenu(false);
                  setMigrationInitialFiles(undefined);
                  setMigrationInitialMode('website');
                  setMigrationInitialUrl('');
                  setShowDataMigration(true);
                }}
              >
                <Ionicons name="globe-outline" size={20} color={colors.info} />
                <View style={{ flex: 1 }}>
                  <Text style={{ color: colors.text, fontSize: FontSize.md }}>{t('data_migration.website_menu_label', 'Ajouter à partir de mon site')}</Text>
                  <Text style={{ color: colors.textMuted, fontSize: FontSize.xs }}>{t('data_migration.website_menu_hint', 'Importe produits, catégories, variantes, photos et collections.')}</Text>
                </View>
              </TouchableOpacity>
            )}
            {!isRestaurant && (
              <GuideTarget id="products.menu.text">
              <TouchableOpacity
                style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, paddingVertical: 8, paddingHorizontal: Spacing.sm }}
                onPress={() => { setShowAddMenu(false); setShowTextImportModal(true); }}
              >
                <Ionicons name="text-outline" size={20} color={colors.primary} />
                <Text style={{ color: colors.text, fontSize: FontSize.md }}>{t('products.text_import', 'Import texte')}</Text>
              </TouchableOpacity>
              </GuideTarget>
            )}
            {!isRestaurant && (
              <GuideTarget id="products.menu.csv">
              <TouchableOpacity
                style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, paddingVertical: 8, paddingHorizontal: Spacing.sm }}
                onPress={() => { setShowAddMenu(false); setShowBulkImportModal(true); }}
              >
                <Ionicons name="cloud-upload-outline" size={20} color={colors.warning} />
                <Text style={{ color: colors.text, fontSize: FontSize.md }}>{t('products.import_csv', 'Import CSV')}</Text>
              </TouchableOpacity>
              </GuideTarget>
            )}
            {!isRestaurant && (
              <GuideTarget id="products.menu.scan">
              <TouchableOpacity
                style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, paddingVertical: 8, paddingHorizontal: Spacing.sm }}
                onPress={() => { setShowAddMenu(false); router.push('/inventory/batch-scan'); }}
              >
                <Ionicons name="scan-outline" size={20} color={colors.info} />
                <Text style={{ color: colors.text, fontSize: FontSize.md }}>{t('products.batch_scan', 'Scan en lot')}</Text>
              </TouchableOpacity>
              </GuideTarget>
            )}
            {!isRestaurant && userSector && (
              <GuideTarget id="products.menu.catalog">
              <TouchableOpacity
                style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, paddingVertical: 8, paddingHorizontal: Spacing.sm }}
                onPress={() => { setShowAddMenu(false); handleImportCatalog(); }}
                disabled={catalogLoading}
              >
                {catalogLoading ? (
                  <ActivityIndicator size="small" color={colors.success} />
                ) : (
                  <Ionicons name="storefront-outline" size={20} color={colors.success} />
                )}
                <Text style={{ color: colors.text, fontSize: FontSize.md }}>{t('products.import_catalog', 'Import catalogue')}</Text>
              </TouchableOpacity>
              </GuideTarget>
            )}
            {!isRestaurant && (
              <TouchableOpacity
                style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, paddingVertical: 8, paddingHorizontal: Spacing.sm }}
                onPress={() => { setShowAddMenu(false); exportInventoryPdf(); }}
              >
                <Ionicons name="document-text-outline" size={20} color={colors.danger} />
                <Text style={{ color: colors.text, fontSize: FontSize.md }}>{t('products.export_pdf', 'Export PDF inventaire')}</Text>
              </TouchableOpacity>
            )}
          </View>
        )}

        {user?.role === 'shopkeeper' && !user?.parent_user_id && !isRestaurant && !user?.is_demo && (
          <WebsiteImportBanner onImported={() => loadData()} />
        )}

        <View style={styles.searchWrapper}>
          {serverSearchLoading
            ? <ActivityIndicator size="small" color={colors.primary} />
            : <Ionicons name="search-outline" size={20} color={colors.textMuted} />
          }
          <TextInput
            style={styles.searchInput}
            placeholder={t('products.search_placeholder')}
            placeholderTextColor={colors.textMuted}
            value={search}
            onChangeText={setSearch}
          />
          {canWrite && (
            <TouchableOpacity onPress={() => openScanner('search')}>
              <Ionicons name="barcode-outline" size={24} color={colors.primary} />
            </TouchableOpacity>
          )}
        </View>
        {!isRestaurant && (
          <View style={styles.stockFocusCard}>
            <View style={styles.stockFocusHeader}>
              <View style={styles.stockFocusCopy}>
                <Text style={styles.stockFocusTitle} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.82}>{t('products.stock_view_title', 'Vue stock')}</Text>
                <Text style={styles.stockFocusSubtitle} numberOfLines={2} ellipsizeMode="tail">{t('products.stock_view_subtitle', 'Les produits utiles remontent en premier.')}</Text>
              </View>
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.filterScroll}>
              <TouchableOpacity style={[styles.filterChip, filterType === 'all' && styles.filterChipActive]} onPress={() => setFilterType('all')}>
                <Text style={[styles.filterChipText, filterType === 'all' && styles.filterChipTextActive]}>{t('common.all')}</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.filterChip, filterType === 'in_stock' && styles.filterChipActive, { borderColor: colors.success }]} onPress={() => setFilterType('in_stock')}>
                <Text style={[styles.filterChipText, filterType === 'in_stock' && styles.filterChipTextActive, { color: filterType === 'in_stock' ? '#fff' : colors.success }]}>
                  {t('products.in_stock', 'En stock')}
                </Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.filterChip, filterType === 'low_stock' && styles.filterChipActive, { borderColor: colors.warning }]} onPress={() => setFilterType('low_stock')}>
                <Text style={[styles.filterChipText, filterType === 'low_stock' && styles.filterChipTextActive, { color: filterType === 'low_stock' ? '#fff' : colors.warning }]}>{t('products.low_stock')}</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.filterChip, filterType === 'out_of_stock' && styles.filterChipActive, { borderColor: colors.danger }]} onPress={() => setFilterType('out_of_stock')}>
                <Text style={[styles.filterChipText, filterType === 'out_of_stock' && styles.filterChipTextActive, { color: filterType === 'out_of_stock' ? '#fff' : colors.danger }]}>{t('products.out_of_stock')}</Text>
              </TouchableOpacity>
            </ScrollView>
          </View>
        )}
        {!isRestaurant && (
          <View style={styles.sectionToggleCard}>
            <TouchableOpacity
              style={styles.sectionToggleMain}
              onPress={() => setShowControlsPanel((current) => !current)}
              activeOpacity={0.85}
            >
              <View style={styles.sectionToggleCopy}>
                <Text style={styles.sectionToggleTitle} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.82}>{t('products.sort_and_filters', 'Trier et filtrer')}</Text>
                <Text style={styles.sectionToggleDescription} numberOfLines={2} ellipsizeMode="tail">
                  {`${t('products_screen.visible_products', { count: filtered.length })} - ${activeProductControlCount > 0 ? t('products_screen.active_settings', { count: activeProductControlCount }) : t('products_screen.aucun_reglage_avance')}`}
                </Text>
              </View>
              <Ionicons
                name={showControlsPanel ? 'chevron-up-outline' : 'chevron-down-outline'}
                size={20}
                color={colors.textMuted}
              />
            </TouchableOpacity>
            <View style={styles.sectionToggleActions}>
              {canWrite && (
                <TouchableOpacity
                  style={styles.persistentManageCatBtn}
                  onPress={() => { resetCatForm(); setShowCategoryModal(true); }}
                >
                  <Ionicons name="settings-outline" size={16} color={colors.primaryLight} />
                </TouchableOpacity>
              )}
            </View>
          </View>
        )}

        {!isRestaurant && showControlsPanel && (
          <View style={styles.filterWrapper}>
            <Text style={styles.controlGroupLabel}>{t('products.sort_label', 'Trier par')}</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.filterScroll}>
              <TouchableOpacity style={[styles.filterChip, productSortMode === 'stock_priority' && styles.filterChipActive]} onPress={() => setProductSortMode('stock_priority')}>
                <Text style={[styles.filterChipText, productSortMode === 'stock_priority' && styles.filterChipTextActive]}>{t('products.sort_stock_priority', 'Priorité stock')}</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.filterChip, productSortMode === 'quantity_desc' && styles.filterChipActive]} onPress={() => setProductSortMode('quantity_desc')}>
                <Text style={[styles.filterChipText, productSortMode === 'quantity_desc' && styles.filterChipTextActive]}>{t('products.sort_quantity_desc', 'Stock élevé')}</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.filterChip, productSortMode === 'name_asc' && styles.filterChipActive]} onPress={() => setProductSortMode('name_asc')}>
                <Text style={[styles.filterChipText, productSortMode === 'name_asc' && styles.filterChipTextActive]}>{t('products.sort_name_asc', 'Nom A-Z')}</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.filterChip, productSortMode === 'recently_added' && styles.filterChipActive]} onPress={() => setProductSortMode('recently_added')}>
                <Text style={[styles.filterChipText, productSortMode === 'recently_added' && styles.filterChipTextActive]}>{t('products.sort_recently_added', 'Récents')}</Text>
              </TouchableOpacity>
            </ScrollView>
            <Text style={styles.controlGroupLabel}>{t('products.stock_filter_label', 'Afficher')}</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.filterScroll}>
              <TouchableOpacity style={[styles.filterChip, filterType === 'all' && styles.filterChipActive]} onPress={() => setFilterType('all')}>
                <Text style={[styles.filterChipText, filterType === 'all' && styles.filterChipTextActive]}>{t('common.all')}</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.filterChip, filterType === 'in_stock' && styles.filterChipActive, { borderColor: colors.success }]} onPress={() => setFilterType('in_stock')}>
                <Text style={[styles.filterChipText, filterType === 'in_stock' && styles.filterChipTextActive, { color: filterType === 'in_stock' ? '#fff' : colors.success }]}>{t('products.in_stock', 'En stock')}</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.filterChip, filterType === 'out_of_stock' && styles.filterChipActive, { borderColor: colors.danger }]} onPress={() => setFilterType('out_of_stock')}>
                <Text style={[styles.filterChipText, filterType === 'out_of_stock' && styles.filterChipTextActive, { color: filterType === 'out_of_stock' ? '#fff' : colors.danger }]}>{t('products.out_of_stock')}</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.filterChip, filterType === 'low_stock' && styles.filterChipActive, { borderColor: colors.warning }]} onPress={() => setFilterType('low_stock')}>
                <Text style={[styles.filterChipText, filterType === 'low_stock' && styles.filterChipTextActive, { color: filterType === 'low_stock' ? '#fff' : colors.warning }]}>{t('products.low_stock')}</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.filterChip, filterType === 'overstock' && styles.filterChipActive, { borderColor: colors.info }]} onPress={() => setFilterType('overstock')}>
                <Text style={[styles.filterChipText, filterType === 'overstock' && styles.filterChipTextActive, { color: filterType === 'overstock' ? '#fff' : colors.info }]}>{t('products.overstock')}</Text>
              </TouchableOpacity>
              {deadstockCount > 0 && (
                <TouchableOpacity style={[styles.filterChip, filterType === 'deadstock' && styles.filterChipActive, { borderColor: colors.warning }]} onPress={() => setFilterType('deadstock')}>
                  <Text style={[styles.filterChipText, filterType === 'deadstock' && styles.filterChipTextActive, { color: filterType === 'deadstock' ? '#fff' : colors.warning }]}>
                    {t('products.deadstock', 'Dormants')} ({deadstockCount})
                  </Text>
                </TouchableOpacity>
              )}
            </ScrollView>
            {suppliersModuleOn && (<>
            <Text style={styles.controlGroupLabel}>{t('products.supplier_filter_label', 'Fournisseur')}</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.filterScroll}>
              <TouchableOpacity style={[styles.filterChip, supplierCoverageFilter === 'all' && styles.filterChipActive]} onPress={() => setSupplierCoverageFilter('all')}>
                <Text style={[styles.filterChipText, supplierCoverageFilter === 'all' && styles.filterChipTextActive]}>{t('products.supplier_filter_all', 'Tous fournisseurs')}</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.filterChip, supplierCoverageFilter === 'no_supplier' && styles.filterChipActive, { borderColor: colors.danger }]} onPress={() => setSupplierCoverageFilter('no_supplier')}>
                <Text style={[styles.filterChipText, supplierCoverageFilter === 'no_supplier' && styles.filterChipTextActive, { color: supplierCoverageFilter === 'no_supplier' ? '#fff' : colors.danger }]}>{t('products.supplier_filter_none', 'Sans fournisseur')}</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.filterChip, supplierCoverageFilter === 'multi_supplier' && styles.filterChipActive, { borderColor: colors.warning }]} onPress={() => setSupplierCoverageFilter('multi_supplier')}>
                <Text style={[styles.filterChipText, supplierCoverageFilter === 'multi_supplier' && styles.filterChipTextActive, { color: supplierCoverageFilter === 'multi_supplier' ? '#fff' : colors.warning }]}>{t('products.supplier_filter_multiple', 'Plusieurs fournisseurs')}</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.filterChip, supplierCoverageFilter === 'missing_primary' && styles.filterChipActive, { borderColor: colors.info }]} onPress={() => setSupplierCoverageFilter('missing_primary')}>
                <Text style={[styles.filterChipText, supplierCoverageFilter === 'missing_primary' && styles.filterChipTextActive, { color: supplierCoverageFilter === 'missing_primary' ? '#fff' : colors.info }]}>{t('products.supplier_filter_missing_primary', 'Principal manquant')}</Text>
              </TouchableOpacity>
            </ScrollView>
            </>)}
          </View>
        )}

        <View>
          {showControlsPanel && (
            <View style={styles.categoryRow}>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={[styles.categoryScroll, { flex: 1 }]}>
                <TouchableOpacity style={[styles.categoryChip, !selectedCategory && styles.categoryChipActive]} onPress={() => setSelectedCategory(null)}>
                  <Text style={[styles.categoryChipText, !selectedCategory && styles.categoryChipTextActive]}>{t('common.all')}</Text>
                </TouchableOpacity>
                {categoryList.map((cat) => (
                  <TouchableOpacity key={cat.category_id} style={[styles.categoryChip, selectedCategory === cat.category_id && styles.categoryChipActive]} onPress={() => setSelectedCategory(cat.category_id)}>
                    <View style={[styles.categoryDot, { backgroundColor: cat.color }]} />
                    <Text style={[styles.categoryChipText, selectedCategory === cat.category_id && styles.categoryChipTextActive]}>{cat.name}</Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            </View>
          )}

          {!isRestaurant && hasEnterpriseLocations && showControlsPanel && (
            <TouchableOpacity style={styles.locationModuleCard} onPress={() => router.push('/(tabs)/locations' as never)} activeOpacity={0.9}>
              <View style={styles.locationModuleIcon}>
                <Ionicons name="location-outline" size={22} color={colors.primary} />
              </View>
              <View style={styles.locationModuleContent}>
                <Text style={styles.locationModuleTitle}>{t('products.location_module_title')}</Text>
                <Text style={styles.locationModuleDescription}>{t('products.location_module_description')}</Text>
              </View>
              <Ionicons name="chevron-forward" size={20} color={colors.textMuted} />
            </TouchableOpacity>
          )}

          {!isRestaurant && showControlsPanel && (
            <View style={styles.valuationCard}>
              <View style={styles.valuationInfo}>
                <Text style={styles.valuationLabel}>{t('products.total_stock_value_label')}</Text>
                <Text style={styles.valuationValue}>
                  {formatUserCurrency(totalStockValue, user)}
                </Text>
              </View>
              <View style={styles.valuationBadge}>
                <Ionicons name="trending-up" size={20} color={colors.success} />
              </View>
            </View>
          )}

          <Text style={styles.resultCount}>
            {isRestaurant ? t(filtered.length > 1 ? 'pos.dish_count_plural' : 'pos.dish_count', { count: filtered.length }) : t('products.product_count', { count: filtered.length })}
          </Text>
        </View>
      </>
    );
  }

  function renderProductsEmptyState() {
    if (catalogUpdating || (debouncedSearch && serverSearchLoading)) {
      return <ActivityIndicator style={{ padding: Spacing.lg }} color={colors.primary} />;
    }
    if (catalogError) {
      return <EmptyState title={t('common.error')} message={t('products.catalog_unavailable')} icon="cloud-offline-outline" actionLabel={t('common.retry')} onAction={() => { void loadData(); }} />;
    }
    return (
      <EmptyState
        title={debouncedSearch ? t('common.no_results') : isRestaurant ? t('restaurant.no_dish', 'Aucun plat') : t('products.no_products')}
        message={debouncedSearch
          ? t('products.no_results_for', { query: debouncedSearch })
          : isRestaurant ? t('restaurant.first_dish_hint', 'Commencez par créer votre premier plat de menu.') : t('products.no_products_desc')}
        icon={debouncedSearch ? "search-outline" : "cube-outline"}
        actionLabel={
          debouncedSearch
            ? t('common.clear_search')
            : canWrite
              ? isRestaurant
                ? t('restaurant.add_dish', 'Ajouter un plat')
                : t('products.add_product')
              : undefined
        }
        onAction={() => {
          if (debouncedSearch) {
            setSearch('');
          } else if (canWrite) {
            if (isRestaurant) {
              openNewProductModal();
            } else {
              setShowAddMenu(true);
              productListRef.current?.scrollToOffset({ offset: 0, animated: true });
            }
          }
        }}
      />
    );
  }

  function renderProductsFooter() {
    return (
      <>
        {filtered.length > 0 && (
          <View style={styles.loadMoreSection}>
            {isLoadingMoreVisibleProducts || catalogUpdating ? (
              <View style={styles.loadMoreSpinner}>
                <ActivityIndicator size="small" color={colors.primary} />
                <Text style={styles.loadMoreText}>{t('products.loading_more')}</Text>
              </View>
            ) : canLoadMoreVisibleProducts ? (
              <TouchableOpacity style={styles.loadMoreButton} onPress={handleLoadMoreProducts}>
                <Ionicons name="chevron-down-outline" size={18} color={colors.primary} />
                <Text style={styles.loadMoreText}>
                  {t('products.load_more', {
                    count: Math.min(
                      PRODUCTS_PAGE_SIZE,
                      Math.max(
                        debouncedSearch
                          ? serverSearchTotal - (serverSearchResults?.length ?? 0)
                          : productsTotal - productList.length,
                        0,
                      ),
                    ),
                  })}
                </Text>
              </TouchableOpacity>
            ) : (
              <Text style={styles.loadMoreHint}>
                {debouncedSearch
                  ? t('products.all_search_results_loaded', { count: filtered.length })
                  : t('products.all_products_loaded', { loaded: productList.length, total: productsTotal })}
              </Text>
            )}
          </View>
        )}
        <View style={{ height: Spacing.xl }} />
      </>
    );
  }

  function renderQuickProductCard(product: Product) {
    const stockColor = product.quantity <= 0
      ? colors.danger
      : product.min_stock > 0 && product.quantity <= product.min_stock
        ? colors.warning
        : colors.success;

    return (
      <TouchableOpacity
        key={product.product_id}
        style={styles.quickProductCard}
        onPress={() => openEditModal(product)}
        activeOpacity={0.85}
      >
        <View style={styles.quickProductImageBox}>
          {product.image ? (
            <Image
              source={{ uri: getProductThumbnailUri(product.image) }}
              resizeMethod="resize"
              fadeDuration={0}
              style={styles.quickProductImage}
            />
          ) : (
            <Ionicons name={isRestaurant ? 'restaurant-outline' : 'cube-outline'} size={24} color={colors.textMuted} />
          )}
        </View>
        <Text style={styles.quickProductName} numberOfLines={2}>{product.name}</Text>
        {!isRestaurant && (
          <Text style={[styles.quickProductStateText, { color: stockColor }]} numberOfLines={1}>
            {getStatusLabel(product)}
          </Text>
        )}
        <Text style={styles.quickProductHintText} numberOfLines={1}>
          {t('products.tap_for_details', 'Appuyer pour détails')}
        </Text>
        <View style={styles.quickProductMetaRow}>
          <Text style={styles.quickProductPrice} numberOfLines={1}>{formatUserCurrency(product.selling_price, user)}</Text>
          {!isRestaurant && (
            <View style={[styles.quickProductStockBadge, { backgroundColor: stockColor + '18' }]}>
              <Text style={[styles.quickProductStockText, { color: stockColor }]} numberOfLines={1}>
                {formatMeasurementQuantity(product.quantity, product.display_unit || product.unit)}
              </Text>
            </View>
          )}
        </View>
      </TouchableOpacity>
    );
  }

  function renderProductItem({ item: product }: { item: Product }) {
    const margin = product.selling_price - product.purchase_price;
    const isExpanded = expandedProductId === product.product_id;
    const stockColor = isRestaurant ? colors.primary : getStatusColor(product);

    if (!isInventoryMode && !isExpanded) {
      return (
        <CompactProductRow
          product={product}
          isSelected={selectedProductIds.has(product.product_id)}
          isSelectionMode={isSelectionMode}
          isRestaurant={isRestaurant}
          stockColor={stockColor}
          statusLabel={isRestaurant ? '' : getStatusLabel(product)}
          formattedPrice={formatUserCurrency(product.selling_price, user)}
          formattedQuantity={isRestaurant ? '' : formatMeasurementQuantity(product.quantity, product.display_unit || product.unit)}
          tapHint={t('products.tap_for_details', 'Appuyer pour détails')}
          thumbnailUri={getProductThumbnailUri(product.image)}
          primaryColor={colors.primary}
          textMutedColor={colors.textMuted}
          styles={styles}
          onPressProduct={handleCompactProductPress}
        />
      );
    }

    return (
      <TouchableOpacity
        style={[styles.productCard, isSelectionMode && selectedProductIds.has(product.product_id) && { borderColor: colors.primary, borderWidth: 1 }]}
        onPress={() => isSelectionMode ? toggleSelection(product.product_id) : setExpandedProductId(product.product_id)}
        activeOpacity={isSelectionMode ? 0.7 : 1}
      >
        {isSelectionMode && (
          <View style={styles.selectionIndicator}>
            <Ionicons
              name={selectedProductIds.has(product.product_id) ? "checkbox" : "square-outline"}
              size={24}
              color={selectedProductIds.has(product.product_id) ? colors.primary : colors.textMuted}
            />
          </View>
        )}
        <View style={styles.productHeader}>
          <View>
            {product.image ? (
              <Image
                source={{ uri: getProductThumbnailUri(product.image) }}
                resizeMethod="resize"
                fadeDuration={0}
                style={styles.productThumb}
              />
            ) : (
              <View style={[styles.productThumb, { justifyContent: 'center', alignItems: 'center' }]}>
                <Ionicons name="image-outline" size={24} color={colors.textMuted} />
              </View>
            )}
          </View>
          <View style={styles.productInfo}>
            <Text style={styles.productName} numberOfLines={1}>{product.name}</Text>
            {isRestaurant ? (
              <>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <View style={[styles.marginBadge, { backgroundColor: getMenuProductionModeColor(product) + '15' }]}>
                    <Text style={[styles.marginText, { color: getMenuProductionModeColor(product) }]}>
                      {getMenuProductionModeLabel(product)}
                    </Text>
                  </View>
                  {product.menu_category ? (
                    <View style={[styles.locationBadge, { backgroundColor: colors.secondary + '18' }]}>
                      <Text style={[styles.locationBadgeText, { color: colors.secondary }]} numberOfLines={1}>
                        {product.menu_category}
                      </Text>
                    </View>
                  ) : null}
                </View>
                <Text style={[styles.productSku, { marginTop: 6 }]}>
                  {t('restaurant.station_label', 'Station')}: {normalizeKitchenStation(product.kitchen_station, dishStations)}{product.linked_recipe_id ? ` · ${t('restaurant.recipe_linked', 'Recette liée')}` : ''}
                </Text>
                {product.is_menu_item !== false && (
                  <TouchableOpacity
                    onPress={() => void toggleDish86(product)}
                    disabled={toggling86Id === product.product_id}
                    style={{
                      marginTop: 6, alignSelf: 'flex-start', paddingHorizontal: 10, paddingVertical: 5,
                      borderRadius: 999, borderWidth: 1,
                      borderColor: product.is_sold_out ? colors.success + '70' : colors.danger + '55',
                      backgroundColor: product.is_sold_out ? colors.success + '16' : colors.danger + '10',
                    }}
                  >
                    <Text style={{ fontSize: 11, fontWeight: '800', color: product.is_sold_out ? colors.success : colors.danger }}>
                      {product.is_sold_out ? 'Épuisé (86) · Remettre disponible' : 'Disponible · Marquer épuisé (86)'}
                    </Text>
                  </TouchableOpacity>
                )}
              </>
            ) : (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                {product.sku && <Text style={styles.productSku}>{product.sku}</Text>}
                <View style={[styles.marginBadge, { backgroundColor: margin > 0 ? colors.success + '15' : colors.danger + '15' }]}>
                  <Text style={[styles.marginText, { color: margin > 0 ? colors.success : colors.danger }]}>
                    +{formatUserCurrency(margin, user)}
                  </Text>
                </View>
                {hasEnterpriseLocations && product.location_id && (() => {
                  const loc = locationMap.get(product.location_id);
                  return loc ? (
                    <View style={[styles.locationBadge, { backgroundColor: colors.info + '20' }]}>
                      <Ionicons name="location-outline" size={10} color={colors.info} />
                      <Text style={[styles.locationBadgeText, { color: colors.info }]} numberOfLines={1}>
                        {getLocationPath(loc.location_id) || loc.name}
                      </Text>
                    </View>
                  ) : null;
                })()}
              </View>
            )}
          </View>
          {!isRestaurant && (
            <View style={[styles.statusBadge, { backgroundColor: getStatusColor(product) + '20' }]}>
              <Text style={[styles.statusText, { color: getStatusColor(product) }]}>
                {getStatusLabel(product)}
              </Text>
            </View>
          )}
          {!isRestaurant && product.expiry_date && (
            <View style={[styles.expiryBadge, { backgroundColor: getExpiryWarningColor(product.expiry_date) }]}>
              <Ionicons name="time-outline" size={12} color="#fff" />
              <Text style={styles.expiryBadgeText}>{getExpiryLabel(product.expiry_date)}</Text>
            </View>
          )}
        </View>

        {isInventoryMode ? (
          <View style={styles.inventoryReconciliation}>
            <View style={styles.inventoryInfo}>
              <Text style={styles.detailLabel}>{t('products.current_stock')}</Text>
              <Text style={styles.detailValue}>{product.quantity}</Text>
            </View>
            <View style={styles.inventoryInputContainer}>
              <Text style={styles.detailLabel}>{t('products.actual_stock')}</Text>
              <TextInput
                style={styles.inventoryInput}
                keyboardType="numeric"
                value={inventoryValues[product.product_id] !== undefined ? inventoryValues[product.product_id] : product.quantity.toString()}
                onChangeText={(val) => setInventoryValues(prev => ({ ...prev, [product.product_id]: val }))}
                placeholder="..."
              />
            </View>
            <View style={styles.inventoryActions}>
              {(inventoryValues[product.product_id] === undefined || parseInt(inventoryValues[product.product_id]) === product.quantity) ? (
                <TouchableOpacity style={[styles.inventoryBtn, { backgroundColor: colors.success + '20' }]} onPress={() => handleAdjustStock(product, product.quantity.toString())}>
                  <Ionicons name="checkmark-circle-outline" size={24} color={colors.success} />
                </TouchableOpacity>
              ) : (
                <TouchableOpacity style={[styles.inventoryBtn, { backgroundColor: colors.primary + '20' }]} onPress={() => handleAdjustStock(product, inventoryValues[product.product_id])}>
                  <Ionicons name="save-outline" size={24} color={colors.primary} />
                </TouchableOpacity>
              )}
            </View>
          </View>
        ) : (
          <>
            {isRestaurant && (
              <View style={styles.productDetails}>
                <View style={styles.detailItem}>
                  <Text style={styles.detailLabel}>{t('restaurant.sale_price', 'Prix de vente')}</Text>
                  <Text style={styles.detailValue}>{formatUserCurrency(product.selling_price, user)}</Text>
                </View>
                <View style={styles.detailItem}>
                  <Text style={styles.detailLabel}>{t('common.recipe', 'Recette')}</Text>
                  <Text style={styles.detailValue}>{product.linked_recipe_id ? t('restaurant.recipe_linked', 'Recette liée') : 'Sans recette (optionnel)'}</Text>
                </View>
                <View style={styles.detailItem}>
                  <Text style={styles.detailLabel}>{t('restaurant.production_label', 'Production')}</Text>
                  <Text style={styles.detailValue}>{getMenuProductionModeLabel(product)}</Text>
                </View>
              </View>
            )}
            {!isRestaurant && (
              <View style={styles.productDetails}>
                <View style={styles.detailItem}>
                  <Text style={styles.detailLabel}>{t('products.stock_label')}</Text>
                  <Text style={styles.detailValue}>
                    {formatMeasurementQuantity(product.quantity, product.display_unit || product.unit)}
                  </Text>
                </View>
                <View style={styles.detailItem}>
                  <Text style={styles.detailLabel}>{t('products.trend_forecast')}</Text>
                  {(() => {
                    const forecast = forecastByProductId.get(product.product_id);
                    if (!forecast) {
                      return <Text style={styles.detailValue}>--</Text>;
                    }
                    const trendIcon = forecast.trend === 'up' ? 'trending-up' : forecast.trend === 'down' ? 'trending-down' : 'remove';
                    const trendColor = forecast.trend === 'up' ? colors.success : forecast.trend === 'down' ? colors.danger : colors.textMuted;

                    return (
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                        <Ionicons name={trendIcon as any} size={16} color={trendColor} />
                        <Text style={[styles.detailValue, { color: trendColor }]}>
                          {t('products.forecast_7d_unit', { count: forecast.predicted_sales_7d })}
                        </Text>
                      </View>
                    );
                  })()}
                </View>
                <View style={styles.detailItem}>
                  <Text style={styles.detailLabel}>{t('products.stock_value')}</Text>
                  <Text style={styles.detailValue}>{formatUserCurrency(product.quantity * product.purchase_price, user)}</Text>
                </View>
              </View>
            )}

            {correlationsMap[product.product_id]?.length > 0 && (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 16, marginBottom: 8, flexWrap: 'wrap' }}>
                <Ionicons name="link-outline" size={13} color={colors.primary} />
                <Text style={{ fontSize: 11, color: colors.textMuted }}>{t('products_screen.achete_avec')} </Text>
                {correlationsMap[product.product_id].slice(0, 3).map((c, i) => (
                  <View key={i} style={{ backgroundColor: colors.primary + '15', borderRadius: 6, paddingHorizontal: 7, paddingVertical: 2 }}>
                    <Text style={{ fontSize: 11, color: colors.primary, fontWeight: '700' }}>{c.name}</Text>
                  </View>
                ))}
              </View>
            )}

            {!isRestaurant && seasonalityMap[product.product_id]?.urgency === 'high' && (() => {
              const season = seasonalityMap[product.product_id];
              return (
                <View style={{ backgroundColor: colors.warning + '15', borderWidth: 1, borderColor: colors.warning + '30', borderRadius: 12, padding: 10, marginHorizontal: 16, marginBottom: 8, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <Ionicons name="flame-outline" size={16} color={colors.warning} />
                  <Text style={{ fontSize: 12, fontWeight: '700', color: colors.warning, flex: 1 }}>
                    {t('products.season_peak_alert', { month: season.upcoming_peak_name, demand: season.expected_demand, gap: season.stock_gap, defaultValue: 'Pic saisonnier {{month}} — prévoir {{demand}} unités (manque {{gap}})' })}
                  </Text>
                </View>
              );
            })()}

            {!isRestaurant && suppliersModuleOn && (() => {
              const supplyMeta = getProductSupplyMeta(product.product_id);
              return (
                <View style={[styles.supplyCard, { borderColor: supplyMeta.tone + '35', backgroundColor: supplyMeta.tone + '12' }]}>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.supplyTitle, { color: supplyMeta.tone }]}>{supplyMeta.status}</Text>
                    <Text style={styles.supplySubtitle}>{supplyMeta.subtitle}</Text>
                  </View>
                  <TouchableOpacity style={[styles.supplyManageBtn, { borderColor: supplyMeta.tone + '45' }]} onPress={() => openEditModal(product)}>
                    <Text style={[styles.supplyManageBtnText, { color: supplyMeta.tone }]}>
                      {t('products.manage_supply_cta', 'Gérer')}
                    </Text>
                  </TouchableOpacity>
                </View>
              );
            })()}

            {!isRestaurant && product.has_variants && product.variants && product.variants.length > 0 && (
              <View style={{ marginTop: Spacing.sm, padding: Spacing.sm, backgroundColor: colors.glass, borderRadius: BorderRadius.sm, borderWidth: 1, borderColor: colors.glassBorder }}>
                <Text style={{ color: colors.textMuted, fontSize: 10, fontWeight: '700', textTransform: 'uppercase', marginBottom: 4 }}>{t('products.variants')}</Text>
                {product.variants.map(v => (
                  <View key={v.variant_id} style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 3 }}>
                    <Text style={{ color: colors.text, fontSize: 12 }}>{v.name}</Text>
                    <Text style={{ color: colors.textMuted, fontSize: 12 }}>{formatMeasurementQuantity(v.quantity, product.display_unit || product.unit)}{v.selling_price != null ? ` · ${formatUserCurrency(v.selling_price, user)}` : ''}</Text>
                  </View>
                ))}
              </View>
            )}

            {!isSelectionMode && (
              <View style={{ borderTopWidth: 1, borderTopColor: colors.divider, paddingTop: Spacing.sm, flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {!isRestaurant && (
                  <TouchableOpacity style={[styles.actionBtn, { backgroundColor: colors.info + '18', borderWidth: 1, borderColor: colors.info + '38', paddingVertical: 6, paddingHorizontal: 10, borderRadius: 8 }]} onPress={() => openHistoryModal(product)}>
                    <Ionicons name="time-outline" size={16} color={colors.info} />
                    <Text style={[styles.actionText, { color: colors.info }]}>{t('products.history')}</Text>
                  </TouchableOpacity>
                )}

                <TouchableOpacity style={[styles.actionBtn, { backgroundColor: colors.primary + '15', paddingVertical: 6, paddingHorizontal: 10, borderRadius: 8 }]} onPress={() => openEditModal(product)}>
                  <Ionicons name="create-outline" size={16} color={colors.primary} />
                  <Text style={[styles.actionText, { color: colors.primary }]}>{t('products.edit')}</Text>
                </TouchableOpacity>

                {!isRestaurant && canWrite && (
                  <>
                    <TouchableOpacity
                      style={[styles.actionBtn, { backgroundColor: colors.success + '15', paddingVertical: 6, paddingHorizontal: 10, borderRadius: 8 }]}
                      onPress={() => openStockMovementModal(product, 'in')}
                    >
                      <Ionicons name="add-circle-outline" size={16} color={colors.success} />
                      <Text style={[styles.actionText, { color: colors.success }]}>{t('products.add_stock')}</Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={[styles.actionBtn, { backgroundColor: colors.warning + '15', paddingVertical: 6, paddingHorizontal: 10, borderRadius: 8 }]}
                      onPress={() => openStockMovementModal(product, 'out')}
                    >
                      <Ionicons name="remove-circle-outline" size={16} color={colors.warning} />
                      <Text style={[styles.actionText, { color: colors.warning }]}>{t('products.remove_stock')}</Text>
                    </TouchableOpacity>
                  </>
                )}

                {!isRestaurant && (
                  <TouchableOpacity style={[styles.actionBtn, { backgroundColor: colors.textMuted + '15', paddingVertical: 6, paddingHorizontal: 10, borderRadius: 8 }]} onPress={() => printLabel(product)}>
                    <Ionicons name="print-outline" size={16} color={colors.textMuted} />
                  </TouchableOpacity>
                )}

                {canWrite && (
                  <TouchableOpacity style={[styles.actionBtn, { backgroundColor: colors.danger + '15', paddingVertical: 6, paddingHorizontal: 10, borderRadius: 8 }]} onPress={() => handleDelete(product.product_id)}>
                    <Ionicons name="trash-outline" size={16} color={colors.danger} />
                  </TouchableOpacity>
                )}
              </View>
            )}
          </>
        )}
      </TouchableOpacity>
    );
  }

  // If production mode → show the ProductionView instead (or when toggled from restaurant menu)
  if ((hasProduction && !isRestaurant) || (isRestaurant && showRestaurantProduction)) {
    return (
      <View style={{ flex: 1 }}>
        {isRestaurant && (
          <View style={{ paddingHorizontal: Spacing.md, paddingTop: insets.top + 6, paddingBottom: 6, backgroundColor: colors.bgDark, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <Text style={{ color: colors.text, fontWeight: '800', fontSize: FontSize.sm }}>Fiches techniques & Recettes</Text>
            <TouchableOpacity
              onPress={() => setShowRestaurantProduction(false)}
              style={{ paddingHorizontal: 12, paddingVertical: 6, borderRadius: BorderRadius.full, backgroundColor: colors.primary + '22', borderWidth: 1, borderColor: colors.primary }}
            >
              <Text style={{ color: colors.primary, fontWeight: '700', fontSize: 12 }}>Retour à la Carte</Text>
            </TouchableOpacity>
          </View>
        )}
        <ProductionView currency={user?.currency || 'XOF'} />
      </View>
    );
  }

  if (accessDenied) {
    return <AccessDenied onRetry={() => { setAccessDenied(false); loadData(); }} />;
  }

  if (loading) {
    return (
      <LinearGradient colors={[colors.bgDark, colors.bgMid, colors.bgLight]} style={styles.gradient}>
        <View style={styles.content}>
          <View style={[styles.headerRow, { marginTop: insets.top }]}>
            <Skeleton width={150} height={28} />
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Skeleton circle width={40} height={40} />
              <Skeleton circle width={40} height={40} />
            </View>
          </View>
          <Skeleton width="100%" height={50} style={{ marginBottom: 20, borderRadius: BorderRadius.md }} />
          {[1, 2, 3, 4, 5].map((i) => (
            <Skeleton key={i} width="100%" height={120} style={{ marginBottom: 12, borderRadius: BorderRadius.md }} />
          ))}
        </View>
      </LinearGradient>
    );
  }

  return (
    <LinearGradient colors={[colors.bgDark, colors.bgMid, colors.bgLight]} style={styles.gradient}>
      <FlatList
        ref={productListRef}
        style={styles.container}
        data={filtered}
        keyExtractor={(item) => item.product_id}
        renderItem={renderProductItem}
        ListHeaderComponent={renderProductsHeader()}
        ListEmptyComponent={renderProductsEmptyState}
        ListFooterComponent={renderProductsFooter}
        initialNumToRender={12}
        maxToRenderPerBatch={8}
        windowSize={5}
        updateCellsBatchingPeriod={50}
        removeClippedSubviews={Platform.OS === 'android'}
        keyboardShouldPersistTaps="handled"
        onScrollToIndexFailed={(info) => {
          const offset = Math.max(0, info.averageItemLength * info.index);
          setTimeout(() => productListRef.current?.scrollToOffset({ offset, animated: true }), 250);
        }}
        extraData={listExtraData}
        contentContainerStyle={[
          styles.content,
          isSelectionMode && styles.contentWithSelectionToolbar,
        ]}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />}
        onScroll={trackTabScroll}
        scrollEventThrottle={100}
      />

      {isSelectionMode && (
        <View style={[styles.selectionToolbarDock, { paddingBottom: insets.bottom + Spacing.sm }]}>
          <View style={styles.selectionToolbar}>
            <View style={styles.selectionInfo}>
              <TouchableOpacity onPress={toggleSelectAll} style={styles.selectAllBtn} disabled={selectAllLoading}>
                {selectAllLoading ? (
                  <ActivityIndicator size="small" color={colors.primaryLight} />
                ) : (
                  <Ionicons
                    name={allVisibleProductsSelected ? "checkbox" : "square-outline"}
                    size={20}
                    color={colors.primaryLight}
                  />
                )}
                <Text style={styles.selectAllText}>
                  {t('products.select_all', 'Tout sélectionner')} ({selectedProductIds.size}/{filtered.length})
                </Text>
              </TouchableOpacity>
            </View>
            <View style={styles.selectionActions}>
              {canWrite && (
                <TouchableOpacity
                  style={[
                    styles.selectionActionBtn,
                    styles.selectionActionBtnPrimary,
                    (selectedProductIds.size === 0 || bulkDeleteSaving) && styles.selectionActionBtnDisabled,
                  ]}
                  onPress={openBulkEditModal}
                  disabled={selectedProductIds.size === 0 || bulkDeleteSaving}
                >
                  <Ionicons name="create-outline" size={20} color={colors.primaryLight} />
                  <Text style={styles.selectionActionText}>{t('products.bulk_edit_cta', 'Prix et stock')}</Text>
                </TouchableOpacity>
              )}
              <TouchableOpacity
                style={[
                  styles.selectionActionBtn,
                  styles.selectionActionBtnPrimary,
                  bulkDeleteSaving && styles.selectionActionBtnDisabled,
                ]}
                onPress={exportCatalog}
                disabled={bulkDeleteSaving}
              >
                <Ionicons name="share-social-outline" size={20} color={colors.primaryLight} />
                <Text style={styles.selectionActionText}>{t('products.bulk_share_catalog')}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[
                  styles.selectionActionBtn,
                  styles.selectionActionBtnDanger,
                  (selectedProductIds.size === 0 || bulkDeleteSaving) && styles.selectionActionBtnDisabled,
                ]}
                onPress={handleBulkDelete}
                disabled={selectedProductIds.size === 0 || bulkDeleteSaving}
              >
                {bulkDeleteSaving ? (
                  <ActivityIndicator color={colors.danger} />
                ) : (
                  <Ionicons name="trash-outline" size={20} color={colors.danger} />
                )}
                <Text style={[styles.selectionActionText, { color: colors.danger }]}>
                  {bulkDeleteSaving
                    ? `${t('products.delete')} (${bulkDeleteProcessedCount}/${bulkDeleteTotalCount})`
                    : t('products.delete')}
                </Text>
              </TouchableOpacity>
            </View></View>
        </View>
      )}

      <Modal visible={showBulkEditModal} animationType="slide" transparent onRequestClose={closeBulkEditModal}>
        <KeyboardOverlay style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <View style={{ flex: 1, paddingRight: Spacing.md }}>
                <Text style={styles.modalTitle}>{t('products.bulk_edit_modal_title', 'Édition en masse')}</Text>
                <Text style={styles.modalSubtitle}>
                  {t('products.bulk_edit_modal_subtitle', { count: selectedProducts.length })}
                </Text>
              </View>
              <TouchableOpacity onPress={closeBulkEditModal} disabled={bulkPriceSaving}>
                <Ionicons name="close" size={24} color={colors.text} />
              </TouchableOpacity>
            </View>
            <View style={{ flex: 1 }}>
              <FlatList
                data={bulkEditVisibleProducts}
                keyExtractor={(item) => item.product_id}
                ListHeaderComponent={renderBulkEditHeader}
                keyboardShouldPersistTaps="always"
                keyboardDismissMode="none"
                removeClippedSubviews={false}
                contentContainerStyle={{ paddingBottom: Spacing.sm }}
                renderItem={renderBulkEditItem}
                ListEmptyComponent={(
                  <View style={styles.bulkEmptyState}>
                    <Text style={styles.bulkEmptyStateText}>
                      {selectedProducts.length === 0
                        ? t('products.bulk_edit_empty_selection', 'Aucun produit sélectionné.')
                        : t('products.bulk_edit_no_search_match', 'Aucun produit ne correspond à votre recherche.')}
                    </Text>
                  </View>
                )}
              />
              <View style={{ paddingHorizontal: Spacing.md, paddingTop: Spacing.sm, paddingBottom: Spacing.md, borderTopWidth: 1, borderTopColor: colors.glassBorder }}>
                <TouchableOpacity
                  style={[styles.submitBtn, (bulkPriceSaving || selectedProducts.length === 0) && styles.submitBtnDisabled, { marginBottom: 0 }]}
                  onPress={handleBulkEditUpdateEnhanced}
                  disabled={bulkPriceSaving || selectedProducts.length === 0}
                >
                  {bulkPriceSaving ? (
                    <ActivityIndicator color={colors.text} />
                  ) : (
                    <Text style={styles.submitBtnText}>{t('products.bulk_price_save')}</Text>
                  )}
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </KeyboardOverlay>
      </Modal>


      {/* Add Product Modal */}
      < Modal visible={showAddModal} animationType="slide" transparent onRequestClose={requestCloseAddModal} onDismiss={handleProductModalDismiss} >
        <KeyboardOverlay style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>
                {isRestaurant
                  ? editingProduct ? t('restaurant.edit_dish', 'Modifier le plat') : t('restaurant.add_dish', 'Ajouter un plat')
                  : editingProduct ? t('products.edit_product', 'Modifier le produit') : t('products.add_product')}
              </Text>
              <TouchableOpacity onPress={requestCloseAddModal}>
                <Ionicons name="close" size={24} color={colors.text} />
              </TouchableOpacity>
            </View>
            <View style={{ flex: 1 }}>
              <ScrollView
                ref={productFormScrollRef}
                style={styles.modalScroll}
                contentContainerStyle={{ paddingBottom: insets.bottom + 20 }}
                keyboardShouldPersistTaps="handled"
              >
{(showDishAdvanced) && (<>
                <ProductGalleryEditor
                  images={formImages}
                  variants={formVariants}
                  uploading={imageUploading}
                  resolveImage={(image) => uploads.getFullUrl(image) || image}
                  onAddPhoto={pickImage}
                  onChange={(images, variants) => {
                    setFormImages(images);
                    setFormImage(images[0] || null);
                    setFormVariants(variants as ProductVariant[]);
                  }}
                />
</>)}
                <View style={styles.inputRowWithAction}>
                  <View style={{ flex: 1 }}>
                    <GuideTarget id="product.name" value={formName} scrollRef={productFormScrollRef}>
                      <FormField label={t('products.field_name')} value={formName} onChangeText={setFormName} placeholder={t('products.field_name_placeholder')} colors={colors} styles={styles} />
                    </GuideTarget>
                  </View>
                  <TouchableOpacity
                    style={[styles.scanBtnMini, { backgroundColor: colors.primary + '15' }]}
                    onPress={handleAiCategorize}
                    disabled={aiCatLoading || !formName.trim()}
                  >
                    {aiCatLoading ? (
                      <ActivityIndicator size="small" color={colors.primary} />
                    ) : (
                      <Ionicons name="sparkles" size={20} color={!formName.trim() ? colors.textMuted : colors.primary} />
                    )}
                  </TouchableOpacity>
                </View>
                {/* AI hint for categorization */}
                {!formCategoryName && formName.trim().length > 0 && !aiCatLoading && (
                  <Text style={{ fontSize: 10, color: colors.textMuted, marginBottom: 4, marginTop: -2 }}>
                    {t('products.ai_cat_hint')}
                  </Text>
                )}
                {isRestaurant && restaurantCatalogTab === 'menu' && (
                  <View style={{ gap: 4, marginBottom: Spacing.sm }}>
                    <FormField
                      label={t('restaurant.sale_price', 'Prix de vente')}
                      value={formSellingPrice}
                      onChangeText={setFormSellingPrice}
                      keyboardType="numeric"
                      colors={colors}
                      styles={styles}
                    />
                    <FormField
                      label={t('restaurant.menu_category', 'Catégorie')}
                      value={formMenuCategory}
                      onChangeText={setFormMenuCategory}
                      placeholder={t('restaurant.menu_category_placeholder', 'Ex: Grillades, Entrées, Desserts')}
                      colors={colors}
                      styles={styles}
                    />
                    <Text style={[styles.formLabel, { marginBottom: 6 }]}>{t('restaurant.station_label', 'Station cuisine')}</Text>
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 10 }}>
                      {dishStations.map((station) => (
                        <TouchableOpacity
                          key={station}
                          onPress={() => setFormKitchenStation(station)}
                          style={{
                            paddingHorizontal: 12, paddingVertical: 8, marginRight: 8, borderRadius: 20, borderWidth: 1,
                            backgroundColor: formKitchenStation === station ? colors.primary : colors.glass,
                            borderColor: formKitchenStation === station ? colors.primary : colors.glassBorder,
                          }}
                        >
                          <Text style={{ color: formKitchenStation === station ? '#fff' : colors.text, fontSize: 13 }}>{station}</Text>
                        </TouchableOpacity>
                      ))}
                    </ScrollView>
                    <View style={{ flexDirection: 'row', gap: 8, marginBottom: 6 }}>
                      {[
                        { value: true, label: 'Disponible' },
                        { value: false, label: 'Épuisé (86)' },
                      ].map((opt) => (
                        <TouchableOpacity
                          key={String(opt.value)}
                          onPress={() => setFormAvailable(opt.value)}
                          style={{
                            flex: 1, paddingVertical: 10, borderRadius: 12, borderWidth: 1.5, alignItems: 'center',
                            backgroundColor: formAvailable === opt.value ? (opt.value ? colors.success + '20' : colors.danger + '20') : 'transparent',
                            borderColor: formAvailable === opt.value ? (opt.value ? colors.success : colors.danger) : colors.glassBorder,
                          }}
                        >
                          <Text style={{ color: formAvailable === opt.value ? (opt.value ? colors.success : colors.danger) : colors.textMuted, fontWeight: '700', fontSize: 13 }}>
                            {opt.label}
                          </Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                    <Text style={{ color: colors.textMuted, fontSize: 11, lineHeight: 16 }}>
                      Préparé à la commande par défaut : vendable immédiatement, sans recette obligatoire.
                    </Text>
                    <TouchableOpacity
                      onPress={() => setShowAdvancedDish((v) => !v)}
                      style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 10 }}
                    >
                      <Text style={{ color: colors.primary, fontSize: 13, fontWeight: '700' }}>
                        Options avancées (photo, recette, suppléments, stock…)
                      </Text>
                      <Ionicons name={showAdvancedDish ? 'chevron-up' : 'chevron-down'} size={16} color={colors.primary} />
                    </TouchableOpacity>
                  </View>
                )}
                {isRestaurant && restaurantCatalogTab === 'ingredients' && (
                  <View style={{ backgroundColor: colors.info + '12', borderRadius: BorderRadius.md, padding: Spacing.sm, marginBottom: Spacing.md, borderWidth: 1, borderColor: colors.info + '30' }}>
                    <Text style={{ color: colors.text, fontSize: 12, lineHeight: 18 }}>
                      Ingrédient de cuisine : il sert aux fiches techniques et au stock, il n'apparaîtra jamais en caisse.
                    </Text>
                  </View>
                )}
{(showDishAdvanced) && (<>
                <View>
                  <View style={styles.inputRowWithAction}>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.formLabel, { marginBottom: 5 }]}>{t('products.field_description')}</Text>
                    </View>
                    <TouchableOpacity
                      onPress={handleAiDescription}
                      disabled={aiDescLoading || !formName.trim()}
                      style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 3, paddingHorizontal: 8, borderRadius: BorderRadius.full, backgroundColor: colors.primary + '15' }}
                    >
                      {aiDescLoading ? (
                        <ActivityIndicator size="small" color={colors.primary} />
                      ) : (
                        <Ionicons name="sparkles" size={13} color={!formName.trim() ? colors.textMuted : colors.primary} />
                      )}
                      <Text style={{ fontSize: 11, color: !formName.trim() ? colors.textMuted : colors.primary, fontWeight: '600' }}>{t('common.generate')}</Text>
                    </TouchableOpacity>
                  </View>
                  <TextInput
                    style={{
                      backgroundColor: colors.glass,
                      color: colors.text,
                      borderRadius: BorderRadius.md,
                      padding: 12,
                      fontSize: 13,
                      borderWidth: 1,
                      borderColor: colors.glassBorder,
                      minHeight: 60,
                      textAlignVertical: 'top',
                      marginBottom: 15,
                    }}
                    placeholder={t('products.field_description_placeholder')}
                    placeholderTextColor={colors.textMuted}
                    value={formDescription}
                    onChangeText={setFormDescription}
                    multiline
                    numberOfLines={3}
                  />
                </View>
                {isRestaurant && (
                  <View style={{ backgroundColor: colors.primary + '10', borderRadius: BorderRadius.md, padding: Spacing.sm, marginBottom: Spacing.md, borderWidth: 1, borderColor: colors.primary + '25' }}>
                    <Text style={{ color: colors.text, fontSize: 12, lineHeight: 18 }}>
                      {t('restaurant.menu_form_hint', 'Ce formulaire crée un article de menu. Le stock sera piloté selon le mode choisi : préparation à l\'avance, à la commande ou hybride.')}
                    </Text>
                  </View>
                )}
                {isRestaurant && (
                  <>
                    <View style={{ marginBottom: 16 }}>
                      <Text style={[styles.formLabel, { marginBottom: 8 }]}>{t('restaurant.production_label', 'Production')}</Text>
                      <View style={{ flexDirection: 'row', gap: 8 }}>
                        {[
                          { value: 'prepped', label: t('pos.production_mode_prepped', 'A l’avance') },
                          { value: 'on_demand', label: t('pos.production_mode_on_demand', 'A la commande') },
                          { value: 'hybrid', label: t('pos.production_mode_hybrid', 'Hybride') },
                        ].map((opt) => (
                          <TouchableOpacity
                            key={opt.value}
                            onPress={() => setFormProductionMode(opt.value as 'prepped' | 'on_demand' | 'hybrid')}
                            style={{
                              flex: 1,
                              paddingVertical: 10,
                              borderRadius: 12,
                              borderWidth: 1.5,
                              alignItems: 'center',
                              backgroundColor: formProductionMode === opt.value ? colors.primary + '20' : 'transparent',
                              borderColor: formProductionMode === opt.value ? colors.primary : colors.glassBorder,
                            }}
                          >
                            <Text style={{ color: formProductionMode === opt.value ? colors.primary : colors.textMuted, fontWeight: '600', fontSize: 12 }}>
                              {opt.label}
                            </Text>
                          </TouchableOpacity>
                        ))}
                      </View>
                    </View>
                    <View style={{ marginBottom: 16 }}>
                      <Text style={[styles.formLabel, { marginBottom: 8 }]}>{t('restaurant.service_recipe', 'Recette de service')}</Text>
                      <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                        <TouchableOpacity
                          onPress={() => setFormLinkedRecipeId('')}
                          style={{
                            paddingHorizontal: 12,
                            paddingVertical: 8,
                            backgroundColor: formLinkedRecipeId === '' ? colors.primary : colors.glass,
                            borderRadius: 20,
                            marginRight: 8,
                            borderWidth: 1,
                            borderColor: formLinkedRecipeId === '' ? colors.primary : colors.glassBorder,
                          }}
                        >
                          <Text style={{ color: formLinkedRecipeId === '' ? '#fff' : colors.text, fontSize: 13 }}>
                            {t('restaurant.no_recipe', 'Aucune')}
                          </Text>
                        </TouchableOpacity>
                        {serviceRecipes.map((recipe) => (
                          <TouchableOpacity
                            key={recipe.recipe_id}
                            onPress={() => setFormLinkedRecipeId(recipe.recipe_id)}
                            style={{
                              paddingHorizontal: 12,
                              paddingVertical: 8,
                              backgroundColor: formLinkedRecipeId === recipe.recipe_id ? colors.primary : colors.glass,
                              borderRadius: 20,
                              marginRight: 8,
                              borderWidth: 1,
                              borderColor: formLinkedRecipeId === recipe.recipe_id ? colors.primary : colors.glassBorder,
                            }}
                          >
                            <Text style={{ color: formLinkedRecipeId === recipe.recipe_id ? '#fff' : colors.text, fontSize: 13 }}>
                              {recipe.name}
                            </Text>
                          </TouchableOpacity>
                        ))}
                      </ScrollView>
                      {!formLinkedRecipeId && (
                        <Text style={{ color: colors.textMuted, fontSize: 11, marginTop: 6 }}>
                          Recette optionnelle : elle sert au coût et à la marge, le plat reste vendable sans.
                        </Text>
                      )}
                    </View>
                  </>
                )}
</>)}
{(showDishAdvanced) && (<>
                <View style={styles.inputRowWithAction}>
                  <View style={{ flex: 1 }}>
                    <FormField label={t('products.field_sku')} value={formSku} onChangeText={setFormSku} placeholder={t('products.field_sku_placeholder')} colors={colors} styles={styles} />
                  </View>
                  <TouchableOpacity style={styles.scanBtnMini} onPress={() => openScanner('form')}>
                    <Ionicons name="barcode-outline" size={24} color={colors.text} />
                  </TouchableOpacity>
                </View>

</>)}
                {!isRestaurant && suppliersModuleOn && allSuppliers.length > 0 && (
                  <View style={styles.supplySection}>
                    <View style={styles.supplySectionHeader}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.formLabel}>{t('products.supply_section_title', 'Approvisionnement')}</Text>
                        <Text style={styles.supplySectionHelp}>
                          {t('products.supply_section_help', 'Définissez un fournisseur principal, puis ajoutez si besoin des alternatives pour sécuriser vos commandes.')}
                        </Text>
                      </View>
                      <View
                        style={[
                          styles.supplyStatusPill,
                          {
                            borderColor: formSupplierIds.length === 0 ? colors.danger + '45' : (!formPrimarySupplierId ? colors.info + '45' : colors.success + '45'),
                            backgroundColor: formSupplierIds.length === 0 ? colors.danger + '14' : (!formPrimarySupplierId ? colors.info + '14' : colors.success + '14'),
                          }
                        ]}
                      >
                        <Text
                          style={[
                            styles.supplyStatusPillText,
                            { color: formSupplierIds.length === 0 ? colors.danger : (!formPrimarySupplierId ? colors.info : colors.success) }
                          ]}
                        >
                          {formSupplierIds.length === 0
                            ? t('products.no_supplier', 'Aucun fournisseur')
                            : !formPrimarySupplierId
                              ? t('products.primary_missing_short', 'Principal à définir')
                              : t('products.primary_supplier_named', { name: getSupplierNameById(formPrimarySupplierId), defaultValue: 'Principal : {{name}}' })}
                        </Text>
                      </View>
                    </View>

                    {formSupplierIds.length > 0 && (
                      <View style={{ marginTop: 10, gap: 8 }}>
                        {formSupplierIds.map((supplierId) => {
                          const supplier = allSuppliers.find((item) => item.supplier_id === supplierId);
                          if (!supplier) return null;
                          const isPrimary = formPrimarySupplierId === supplierId;
                          return (
                            <View
                              key={supplierId}
                              style={[
                                styles.supplySelectedCard,
                                {
                                  borderColor: isPrimary ? colors.success + '45' : colors.glassBorder,
                                  backgroundColor: isPrimary ? colors.success + '12' : colors.glass,
                                }
                              ]}
                            >
                              <View style={{ flex: 1 }}>
                                <Text style={styles.supplySelectedName}>{supplier.name}</Text>
                                <Text style={styles.supplySelectedSubtitle}>
                                  {isPrimary
                                    ? t('products.primary_supplier_help', 'Fournisseur principal utilisé pour le réapprovisionnement.')
                                    : t('products.alt_supplier_help', 'Fournisseur alternatif disponible pour ce produit.')}
                                </Text>
                              </View>
                              <View style={styles.supplySelectedActions}>
                                {!isPrimary && (
                                  <TouchableOpacity
                                    style={[styles.supplyActionBtn, { borderColor: colors.success + '45' }]}
                                    onPress={() => setFormPrimarySupplierId(supplierId)}
                                  >
                                    <Text style={[styles.supplyActionBtnText, { color: colors.success }]}>
                                      {t('products.set_primary', 'Définir principal')}
                                    </Text>
                                  </TouchableOpacity>
                                )}
                                <TouchableOpacity
                                  style={[styles.supplyActionBtn, { borderColor: colors.danger + '45' }]}
                                  onPress={() => toggleFormSupplier(supplierId)}
                                >
                                  <Text style={[styles.supplyActionBtnText, { color: colors.danger }]}>
                                    {t('common.remove', 'Retirer')}
                                  </Text>
                                </TouchableOpacity>
                              </View>
                            </View>
                          );
                        })}
                      </View>
                    )}

                    <Text style={[styles.formLabel, { marginTop: 14, marginBottom: 8 }]}>
                      {t('products.supplier_suggestions', 'Suggestions fournisseurs')}
                    </Text>
                    <View style={{ gap: 8 }}>
                      {rankedSuppliers.map((sup) => {
                        const isSelected = formSupplierIds.includes(sup.supplier_id);
                        if (isSelected) return null;
                        const score = getSupplierMatchScore(sup);
                        return (
                          <View key={sup.supplier_id} style={styles.supplySuggestionCard}>
                            <View style={{ flex: 1 }}>
                              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                                <Text style={styles.supplySelectedName}>{sup.name}</Text>
                                {score > 0 && (
                                  <View style={[styles.supplyMatchBadge, { backgroundColor: colors.success + '14', borderColor: colors.success + '45' }]}>
                                    <Text style={[styles.supplyMatchBadgeText, { color: colors.success }]}>
                                      {t('products.match_badge', 'Match')} {score}
                                    </Text>
                                  </View>
                                )}
                              </View>
                              <Text style={styles.supplySelectedSubtitle}>
                                {score > 0
                                  ? t('products.supplier_match_help', 'Correspondance détectée avec ce produit ou sa catégorie.')
                                  : t('products.supplier_available_help', 'Disponible dans votre base fournisseurs.')}
                              </Text>
                            </View>
                            <TouchableOpacity
                              style={[styles.supplyActionBtn, { borderColor: colors.primary + '45' }]}
                              onPress={() => toggleFormSupplier(sup.supplier_id)}
                            >
                              <Text style={[styles.supplyActionBtnText, { color: colors.primary }]}>
                                {t('common.add', 'Ajouter')}
                              </Text>
                            </TouchableOpacity>
                          </View>
                        );
                      })}
                    </View>
                  </View>
                )}

                {!isRestaurant && hasEnterpriseLocations && (
                  <View style={{ marginBottom: Spacing.sm }}>
                    <View style={{ marginBottom: 8 }}>
                      <Text style={styles.formLabel}>{t('products.location_label')}</Text>
                      <Text style={{ color: colors.textMuted, fontSize: 11, marginTop: 2 }}>
                        {t('products.location_help')}
                      </Text>
                    </View>
                    <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                      <TouchableOpacity
                        style={[styles.filterChip, !formLocationId && styles.filterChipActive]}
                        onPress={() => setFormLocationId('')}
                      >
                        <Text style={[styles.filterChipText, !formLocationId && styles.filterChipTextActive]}>
                          {t('products.no_location')}
                        </Text>
                      </TouchableOpacity>
                      {activeLocationChoices.map((location) => (
                        <TouchableOpacity
                          key={location.location_id}
                          style={[styles.filterChip, formLocationId === location.location_id && styles.filterChipActive]}
                          onPress={() => setFormLocationId(location.location_id)}
                        >
                          <Text
                            style={[styles.filterChipText, formLocationId === location.location_id && styles.filterChipTextActive]}
                            numberOfLines={1}
                          >
                            {getLocationPath(location.location_id) || location.name}
                          </Text>
                        </TouchableOpacity>
                      ))}
                    </ScrollView>
                  </View>
                )}

                {!isRestaurant && (
                  <View style={styles.formRow}>
                    <View style={[styles.formHalf, { flex: 1 }]}>
                      <View style={styles.formGroup}>
                        <Text style={styles.formLabel}>{t('products.field_expiry')}</Text>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.sm }}>
                          <TextInput
                            style={[styles.formInput, { backgroundColor: colors.bgMid, flex: 1 }]}
                            value={formExpiryDate}
                            onChangeText={setFormExpiryDate}
                            placeholder={t('products.date_format_placeholder')}
                            placeholderTextColor={colors.textMuted}
                          />
                          <TouchableOpacity
                            onPress={() => setShowExpiryPicker(true)}
                            style={{
                              width: 44,
                              height: 44,
                              borderRadius: BorderRadius.md,
                              borderWidth: 1,
                              borderColor: colors.divider,
                              backgroundColor: colors.bgMid,
                              alignItems: 'center',
                              justifyContent: 'center',
                            }}
                            accessibilityLabel={t('products.field_expiry')}
                          >
                            <Ionicons name="calendar-outline" size={20} color={colors.primary} />
                          </TouchableOpacity>
                        </View>
                        {showExpiryPicker && (() => {
                          const parsed = formExpiryDate ? new Date(formExpiryDate) : new Date();
                          const initial = isNaN(parsed.getTime()) ? new Date() : parsed;
                          return (
                          <DateTimePicker
                            value={initial}
                            mode="date"
                            display={Platform.OS === 'ios' ? 'spinner' : 'default'}
                            minimumDate={new Date()}
                            onChange={(event: DateTimePickerEvent, date?: Date) => {
                              if (Platform.OS === 'android') {
                                setShowExpiryPicker(false);
                              }
                              if (event.type === 'dismissed' || !date) {
                                if (Platform.OS === 'ios') setShowExpiryPicker(false);
                                return;
                              }
                              const yyyy = date.getFullYear();
                              const mm = String(date.getMonth() + 1).padStart(2, '0');
                              const dd = String(date.getDate()).padStart(2, '0');
                              setFormExpiryDate(`${yyyy}-${mm}-${dd}`);
                              if (Platform.OS === 'ios') setShowExpiryPicker(false);
                            }}
                          />
                          );
                        })()}
                      </View>
                    </View>
                  </View>
                )}

{(showDishAdvanced) && (<>
                <View style={styles.formRow}>
                  <View style={styles.formHalf}>
                    <GuideTarget id="product.quantity" value={formQuantity} scrollRef={productFormScrollRef}>
                      <FormField
                        label={formHasVariants ? 'Stock total (variantes)' : t('products.field_quantity')}
                        value={formQuantity}
                        onChangeText={setFormQuantity}
                        editable={!formHasVariants}
                        helperText={formHasVariants ? 'Géré par variante ci-dessous.' : undefined}
                        onEndEditing={() => {
                          // Saisie terminée : si le stock a changé, on demande aussitôt pourquoi.
                          if (formStockDirection && !formStockChangeKind) setShowStockReasonModal(true);
                        }}
                        keyboardType="numeric"
                        colors={colors}
                        styles={styles}
                      />
                    </GuideTarget>
                  </View>
                  <View style={styles.formHalf}>
                    <Text style={[styles.formLabel, { marginBottom: 5 }]}>{t('products.field_unit')}</Text>
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 15 }}>
                      {PRODUCT_UNITS.map(u => (
                        <TouchableOpacity
                          key={u}
                          onPress={() => {
                            setFormUnit(u);
                            setFormQuantityPrecision(String(defaultPrecisionForUnit(u)));
                          }}
                          style={{
                            paddingHorizontal: 12,
                            paddingVertical: 8,
                            backgroundColor: String(formUnit).toLowerCase() === String(u).toLowerCase() ? colors.primary : colors.glass,
                            borderRadius: 20,
                            marginRight: 8,
                            borderWidth: 1,
                            borderColor: String(formUnit).toLowerCase() === String(u).toLowerCase() ? colors.primary : colors.glassBorder
                          }}
                        >
                          <Text style={{ color: formUnit === u ? '#fff' : colors.text, fontSize: 13 }}>{t(`products.unit_${u.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")}`)}</Text>
                        </TouchableOpacity>
                      ))}
                    </ScrollView>
                  </View>
                </View>
                {formStockDirection && editingProduct && (() => {
                  const unitLabel = editingProduct.display_unit || editingProduct.unit;
                  const summary = t(formStockDirection === 'in' ? 'products.stock_change_increase' : 'products.stock_change_decrease', {
                    from: formatMeasurementQuantity(Number(editingProduct.quantity) || 0, unitLabel),
                    to: formatMeasurementQuantity(parseFloat(formQuantity) || 0, unitLabel),
                    diff: formatMeasurementQuantity(Math.abs(formStockDelta), unitLabel),
                  });
                  const chosen = STOCK_CHANGE_OPTIONS[formStockDirection].find((option) => option.kind === formStockChangeKind);
                  return (
                    <>
                      <TouchableOpacity
                        onPress={() => setShowStockReasonModal(true)}
                        style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: Spacing.md, padding: 10, borderRadius: 12, borderWidth: 1, borderColor: chosen ? colors.glassBorder : colors.warning, backgroundColor: colors.glass }}
                      >
                        <Ionicons name={chosen ? chosen.icon : 'help-circle-outline'} size={18} color={chosen ? colors.primary : colors.warning} />
                        <Text style={{ flex: 1, color: chosen ? colors.text : colors.warning, fontSize: 13, fontWeight: '600' }}>
                          {chosen ? t(chosen.labelKey) : t('products.stock_change_pending', 'Raison du changement à choisir')}
                        </Text>
                        <Text style={{ color: colors.primary, fontSize: 12, fontWeight: '700' }}>
                          {chosen ? t('products.stock_change_edit', 'Modifier') : t('products.stock_change_choose', 'Choisir')}
                        </Text>
                      </TouchableOpacity>
                      <StockChangeReasonModal
                        visible={showStockReasonModal}
                        direction={formStockDirection}
                        subtitle={summary}
                        initialKind={formStockChangeKind}
                        onSelect={(kind) => {
                          setFormStockChangeKind(kind);
                          setShowStockReasonModal(false);
                        }}
                        onClose={() => {
                          // Fermée sans raison : la quantité revient à sa valeur d'origine.
                          if (!formStockChangeKind) setFormQuantity(String(Number(editingProduct.quantity) || 0));
                          setShowStockReasonModal(false);
                        }}
                      />
                    </>
                  );
                })()}
                {inferMeasurementType(formUnit) !== 'unit' && (
                  <View style={styles.formRow}>
                    <View style={styles.formHalf}>
                      <FormField
                        label={t('products_screen.pas_de_vente')}
                        value={formQuantityPrecision}
                        onChangeText={setFormQuantityPrecision}
                        keyboardType="numeric"
                        colors={colors}
                        styles={styles}
                      />
                    </View>
                    <View style={[styles.formHalf, { justifyContent: 'center' }]}>
                      <Text style={[styles.formLabel, { marginBottom: 6 }]}>{t('products_screen.vente_fractionnee')}</Text>
                      <View style={{ backgroundColor: colors.primary + '10', borderRadius: BorderRadius.md, padding: 12, borderWidth: 1, borderColor: colors.primary + '25' }}>
                        <Text style={{ color: colors.text, fontSize: 12, fontWeight: '600', lineHeight: 18 }}>
                          {t('products_screen.fractional_hint', { unit: formUnit, min: formatMeasurementQuantity(parseFloat(formQuantityPrecision) || defaultPrecisionForUnit(formUnit), formUnit) })}
                        </Text>
                      </View>
                    </View>
                  </View>
                )}
                <View style={styles.formRow}>
                  <GuideTarget id="product.purchase_price" value={formPurchasePrice} scrollRef={productFormScrollRef} style={styles.formHalf}>
                    <View style={styles.formGroup}>
                      <Text style={styles.formLabel}>
                        {editingProduct && formStockDirection === 'in' && !isFormZeroStock
                          ? t('products.field_lot_purchase_price', "Prix d'achat de ce lot")
                          : editingProduct && !canEditFormPurchasePrice
                            ? t('products.field_wac_locked', "Coût d'achat (CMP)")
                            : t('products.field_purchase_price', "Coût d'achat")}
                      </Text>
                      <TextInput
                        style={[
                          styles.formInput,
                          {
                            backgroundColor: canEditFormPurchasePrice ? colors.bgMid : colors.glass,
                            color: canEditFormPurchasePrice ? colors.text : colors.textMuted,
                            borderColor: colors.glassBorder,
                            opacity: canEditFormPurchasePrice ? 1 : 0.7,
                          },
                        ]}
                        value={formPurchasePrice}
                        onChangeText={setFormPurchasePrice}
                        keyboardType="numeric"
                        editable={canEditFormPurchasePrice}
                        placeholderTextColor={colors.textMuted}
                      />
                    </View>
                  </GuideTarget>
                  <GuideTarget id="product.selling_price" value={formSellingPrice} scrollRef={productFormScrollRef} style={styles.formHalf}>
                    <FormField label={t('products.field_selling_price')} value={formSellingPrice} onChangeText={setFormSellingPrice} keyboardType="numeric" colors={colors} styles={styles} />
                  </GuideTarget>
                </View>
                <View style={styles.formRow}>
                  <View style={styles.formHalf}>
                    <FormField label="Prix barré (optionnel)" value={formCompareAtPrice} onChangeText={setFormCompareAtPrice} keyboardType="numeric" colors={colors} styles={styles} />
                  </View>
                  <View style={styles.formHalf}>
                    <FormField label="Poids (kg)" value={formWeightKg} onChangeText={setFormWeightKg} keyboardType="numeric" colors={colors} styles={styles} />
                  </View>
                </View>
                {!isRestaurant && (
                  <View style={styles.formGroup}>
                    <Text style={styles.formLabel}>{t('collections_policies.product_template')}</Text>
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                      {(['default', 'alternate'] as const).map((template) => (
                        <TouchableOpacity
                          key={template}
                          onPress={() => setFormTemplate(template)}
                          accessibilityState={{ selected: formTemplate === template }}
                          style={[styles.filterChip, { minHeight: 44, justifyContent: 'center' }, formTemplate === template && { borderColor: colors.primary, backgroundColor: colors.primary + '20' }]}
                        >
                          <Text style={[styles.filterChipText, formTemplate === template && { color: colors.primary }]}>
                            {t(`collections_policies.template_${template}`)}
                          </Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                    <Text style={styles.supplySectionHelp}>{t('collections_policies.product_template_help')}</Text>
                  </View>
                )}
                {!isRestaurant && (
                  <View style={styles.formGroup}>
                    <Text style={styles.formLabel}>Boutique en ligne</Text>
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                      {([['online', 'En ligne'], ['draft', 'Brouillon']] as const).map(([value, label]) => (
                        <TouchableOpacity
                          key={value}
                          onPress={() => setFormOnlineStatus(value)}
                          accessibilityState={{ selected: formOnlineStatus === value }}
                          style={[styles.filterChip, { minHeight: 44, justifyContent: 'center' }, formOnlineStatus === value && { borderColor: colors.primary, backgroundColor: colors.primary + '20' }]}
                        >
                          <Text style={[styles.filterChipText, formOnlineStatus === value && { color: colors.primary }]}>{label}</Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                    <Text style={styles.supplySectionHelp}>Brouillon : invisible pour vos clients en ligne, toujours vendable en caisse.</Text>
                  </View>
                )}
                {editingProduct && !canEditFormPurchasePrice && (
                  <Text style={{ fontSize: 11, color: colors.textMuted, marginTop: -8, marginBottom: 10, lineHeight: 16 }}>
                    {t('products.wac_auto_hint', "Le CMP se recalcule automatiquement lors d'une entrée de stock : augmentez la quantité ci-dessus ou utilisez le bouton +.")}
                  </Text>
                )}
                {editFormWacPreview && (
                  <View style={{
                    backgroundColor: editFormWacPreview.isLoss ? colors.danger + '12' : colors.primary + '10',
                    borderRadius: BorderRadius.md,
                    padding: Spacing.sm,
                    marginTop: -4,
                    marginBottom: Spacing.sm,
                    borderWidth: 1,
                    borderColor: editFormWacPreview.isLoss ? colors.danger + '40' : colors.primary + '25',
                  }}>
                    <Text style={{ fontSize: 12, fontWeight: '700', color: colors.text }}>
                      {editFormWacPreview.currentQty > 0 && editFormWacPreview.currentAvg > 0
                        ? `Nouveau CMP : ${formatUserCurrency(editFormWacPreview.currentAvg, user)} → ${formatUserCurrency(editFormWacPreview.previewWac, user)}`
                        : `CMP initial : ${formatUserCurrency(editFormWacPreview.previewWac, user)}`}
                    </Text>
                    {editFormWacPreview.effectiveSell > 0 && (
                      <Text style={{ fontSize: 11, color: editFormWacPreview.isLoss ? colors.danger : colors.textSecondary, marginTop: 2 }}>
                        {editFormWacPreview.isLoss
                          ? `Attention : vente à perte (${formatUserCurrency(editFormWacPreview.marginAmount, user)} / unité)`
                          : `Marge estimée : ${formatUserCurrency(editFormWacPreview.marginAmount, user)} (${editFormWacPreview.marginPct.toFixed(1)} %)`}
                      </Text>
                    )}
                  </View>
                )}
                {editingProduct && (
                  <TouchableOpacity
                    onPress={handleAiPrice}
                    disabled={aiPriceLoading}
                    style={{ flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-end', paddingHorizontal: 8, paddingVertical: 3, borderRadius: BorderRadius.full, backgroundColor: colors.primary + '15', marginBottom: 8, marginTop: -4 }}
                  >
                    {aiPriceLoading ? (
                      <ActivityIndicator size="small" color={colors.primary} />
                    ) : (
                      <Ionicons name="sparkles" size={13} color={colors.primary} />
                    )}
                    <Text style={{ fontSize: 11, color: colors.primary, fontWeight: '600' }}>{t('products.suggest_price')}</Text>
                  </TouchableOpacity>
                )}
                {aiPriceReasoning !== '' && (
                  <View style={{ backgroundColor: colors.primary + '10', borderRadius: BorderRadius.sm, padding: Spacing.sm, marginBottom: Spacing.sm, borderWidth: 1, borderColor: colors.primary + '20' }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginBottom: 4 }}>
                      <Ionicons name="sparkles" size={13} color={colors.primary} />
                      <Text style={{ fontSize: 11, color: colors.primary, fontWeight: '700' }}>{t('products.ai_advice')}</Text>
                    </View>
                    <Text style={{ fontSize: 12, color: colors.text, lineHeight: 18 }}>{aiPriceReasoning}</Text>
                  </View>
                )}
                {!isRestaurant && (
                  <View style={styles.formRow}>
                    <View style={styles.formHalf}>
                      <FormField label={t('products.field_min_stock')} value={formMinStock} onChangeText={setFormMinStock} keyboardType="numeric" colors={colors} styles={styles} />
                    </View>
                    <View style={styles.formHalf}>
                      <FormField label={t('products.field_max_stock')} value={formMaxStock} onChangeText={setFormMaxStock} keyboardType="numeric" colors={colors} styles={styles} />
                    </View>
                  </View>
                )}

                {/* Variantes : options taille/couleur ou variantes simples. */}
                <ProductVariantsEditor
                  options={formOptions}
                  variants={formVariants}
                  images={formImages}
                  parentSellingPrice={parseFloat(formSellingPrice) || 0}
                  parentPurchasePrice={parseFloat(formPurchasePrice) || 0}
                  onChange={(options, variants) => {
                    setFormOptions(options);
                    setFormVariants(variants as ProductVariant[]);
                    setFormHasVariants(variants.length > 0);
                    if (variants.length > 0) {
                      setFormQuantity(String(variants.reduce((sum, variant) => sum + (Number(variant.quantity) || 0), 0)));
                    }
                  }}
                />

                {isRestaurant && (
                  <DishOptionsEditor
                    modifierGroups={formModifierGroups}
                    comboComponents={formComboComponents}
                    catalogProducts={productList}
                    onChangeModifiers={setFormModifierGroups}
                    onChangeCombos={setFormComboComponents}
                  />
                )}

</>)}
{(!isRestaurant) && (<>
                <CategorySubcategoryPicker
                  selectedCategory={formCategoryName}
                  selectedSubcategory={formSubcategory}
                  onSelect={async (cat, sub) => {
                    setFormCategoryName(cat);
                    setFormSubcategory(sub);
                    if (!cat) {
                      setFormCategory(undefined);
                      return;
                    }
                    // Find or create category in user's collection
                    const existing = categoryList.find(c => c.name === cat || c.name === translateCatalogLabel(t, cat));
                    if (existing) {
                      setFormCategory(existing.category_id);
                    } else if (isConnected) {
                      try {
                        const info = SHARED_CATEGORIES[cat];
                        const created = await categoriesApi.create({ name: translateCatalogLabel(t, cat), color: info?.color || '#6366f1', icon: info?.icon || 'cube-outline' });
                        setFormCategory(created.category_id);
                        loadData();
                      } catch { /* ignore */ }
                    }
                  }}
                />

</>)}
                <GuideTarget id="product.save" scrollRef={productFormScrollRef}>
                  <TouchableOpacity
                    style={[styles.submitBtn, formLoading && styles.submitBtnDisabled]}
                    onPress={() => void handleSubmitProduct()}
                    disabled={formLoading}
                  >
                    {formLoading ? (
                      <ActivityIndicator color="#fff" />
                    ) : (
                      <Text style={styles.submitBtnText}>{editingProduct ? t('common.validate') : t('common.add')}</Text>
                    )}
                  </TouchableOpacity>
                </GuideTarget>
              </ScrollView>
            </View>
          </View>
        </KeyboardOverlay>
        {showAddModal && !editingProduct && <GuideHost id="productForm" />}
      </Modal >

      {/* Product History Modal */}
      < Modal visible={showHistoryModal} animationType="slide" transparent >
        <KeyboardOverlay style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <View>
                <Text style={styles.modalTitle}>{t('products.history')}</Text>
                <Text style={styles.modalSubtitle}>{selectedProduct?.name}</Text>
              </View>
              <TouchableOpacity onPress={() => setShowHistoryModal(false)}>
                <Ionicons name="close" size={24} color={colors.text} />
              </TouchableOpacity>
            </View>

            <TouchableOpacity
              style={[
                styles.actionBtn,
                {
                  alignSelf: 'flex-end',
                  marginBottom: Spacing.sm,
                  backgroundColor: colors.success + '18',
                  borderWidth: 1,
                  borderColor: colors.success + '38',
                  paddingVertical: 8,
                  paddingHorizontal: 12,
                  borderRadius: 10,
                }
              ]}
              onPress={handleExportHistoryCSV}
            >
              <Ionicons name="download-outline" size={18} color={colors.success} />
              <Text style={[styles.actionText, { color: colors.success }]}>{t('common.export')} {t('products_screen.csv')}</Text>
            </TouchableOpacity>

            <View style={{ marginBottom: Spacing.sm }}>
              <PeriodSelector
                selectedPeriod={historyPeriod}
                onSelectPeriod={setHistoryPeriod}
                startDate={historyStartDate}
                endDate={historyEndDate}
                onApplyCustomDate={(start, end) => {
                  setHistoryStartDate(new Date(start));
                  setHistoryEndDate(new Date(end));
                }}
              />
            </View>

            <View style={[styles.filterRow, { marginBottom: Spacing.md }]}>
              <TouchableOpacity
                style={[styles.filterChip, historyTab === 'stock' && styles.filterChipActive, { flex: 1 }]}
                onPress={() => setHistoryTab('stock')}
              >
                <Text style={[styles.filterChipText, historyTab === 'stock' && styles.filterChipTextActive]}>{t('products.history_tab_stock')}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.filterChip, historyTab === 'finance' && styles.filterChipActive, { flex: 1 }]}
                onPress={() => setHistoryTab('finance')}
              >
                <Text style={[styles.filterChipText, historyTab === 'finance' && styles.filterChipTextActive]}>{t('products.history_tab_sales')}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.filterChip, historyTab === 'price' && styles.filterChipActive, { flex: 1 }]}
                onPress={() => setHistoryTab('price')}
              >
                <Text style={[styles.filterChipText, historyTab === 'price' && styles.filterChipTextActive]}>{t('products.history_tab_price')}</Text>
              </TouchableOpacity>
            </View>

            {historyLoading ? (
              <ActivityIndicator size="large" color={colors.primary} style={{ marginVertical: Spacing.xl }} />
            ) : (
              <ScrollView style={styles.modalScroll}>
                {historyTab === 'stock' ? (
                  historyMovements.length === 0 ? (
                    <Text style={styles.emptyText}>{t('products.no_movements_period')}</Text>
                  ) : (
                    <View>
                      {(showAllMovements ? historyMovements : historyMovements.slice(0, 5)).map((mov) => (
                        <View key={mov.movement_id} style={styles.historyItem}>
                          <View style={[styles.movIcon, { backgroundColor: mov.type === 'in' ? colors.success + '20' : colors.warning + '20' }]}>
                            <Ionicons
                              name={mov.type === 'in' ? 'arrow-down' : 'arrow-up'}
                              size={16}
                              color={mov.type === 'in' ? colors.success : colors.warning}
                            />
                          </View>
                          <View style={{ flex: 1 }}>
                            <Text style={styles.historyReason}>{t(mov.reason) || (mov.type === 'in' ? t('products.mov_in') : t('products.mov_out'))}</Text>
                            <Text style={styles.historyDate}>{mov.created_at ? new Date(mov.created_at).toLocaleString() : ''}</Text>
                          </View>
                          <Text style={[styles.historyQty, { color: mov.type === 'in' ? colors.success : colors.warning }]}>
                            {mov.type === 'in' ? '+' : '-'}{mov.quantity}
                          </Text>
                          {!mov.reason?.startsWith('Annulation de') && (
                            <TouchableOpacity
                              style={{ marginLeft: 8, padding: 4 }}
                              onPress={() => handleReverseMovement(mov.movement_id, mov.quantity, mov.type)}
                            >
                              <Ionicons name="arrow-undo-outline" size={18} color={colors.danger} />
                            </TouchableOpacity>
                          )}
                        </View>
                      ))}
                      {historyMovements.length > 5 && (
                        <TouchableOpacity
                          style={styles.seeMoreBtn}
                          onPress={() => setShowAllMovements(!showAllMovements)}
                        >
                          <Text style={styles.seeMoreText}>
                            {showAllMovements ? t('products.see_less') : t('products.see_more_count', { count: historyMovements.length - 5 })}
                          </Text>
                          <Ionicons name={showAllMovements ? "chevron-up" : "chevron-down"} size={16} color={colors.primary} />
                        </TouchableOpacity>
                      )}
                    </View>
                  )
                ) : historyTab === 'finance' ? (
                  historySales.length === 0 ? (
                    <Text style={styles.emptyText}>{t('products.no_sales_period')}</Text>
                  ) : (
                    <View>
                      <View style={{ backgroundColor: colors.primary + '10', padding: Spacing.md, borderRadius: BorderRadius.md, marginBottom: Spacing.md, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                        <View>
                          <Text style={{ fontSize: 12, color: colors.textMuted, fontWeight: '600' }}>{t('products.total_quantity').toUpperCase()}</Text>
                          <Text style={{ fontSize: 20, fontWeight: '700', color: colors.primary }}>
                            {historySales.reduce((total, sale) => {
                              const item = sale.items.find(i => i.product_id === selectedProduct?.product_id);
                              return total + (item?.quantity || 0);
                            }, 0)} {selectedProduct?.unit}(s)
                          </Text>
                        </View>
                        <View style={{ alignItems: 'flex-end' }}>
                          <Text style={{ fontSize: 12, color: colors.textMuted, fontWeight: '600' }}>{t('products.total_revenue').toUpperCase()}</Text>
                          <Text style={{ fontSize: 16, fontWeight: '700', color: colors.success }}>
                            {historySales.reduce((total, sale) => {
                              const item = sale.items.find(i => i.product_id === selectedProduct?.product_id);
                              return total + (item?.total || 0);
                            }, 0)} {getCurrencySymbol(user?.currency)}
                          </Text>
                        </View>
                      </View>
                      {(showAllSalesHistory ? historySales : historySales.slice(0, 5)).map((sale) => {
                        const item = sale.items.find(i => i.product_id === selectedProduct?.product_id);
                        return (
                          <View key={sale.sale_id} style={styles.historyItem}>
                            <View style={[styles.movIcon, { backgroundColor: colors.primary + '20' }]}>
                              <Ionicons name="cart-outline" size={16} color={colors.primary} />
                            </View>
                            <View style={{ flex: 1 }}>
                              <Text style={styles.historyReason}>{t('products.sale_hash')} #{sale.sale_id.slice(-6)}</Text>
                              <Text style={styles.historyDate}>{sale.created_at ? new Date(sale.created_at).toLocaleString() : ''}</Text>
                            </View>
                            <View style={{ alignItems: 'flex-end' }}>
                              <Text style={[styles.historyQty, { color: colors.text }]}>{item?.quantity} x {formatNumber(item?.selling_price)}</Text>
                              <Text style={{ fontSize: 10, color: colors.textMuted }}>{t('common.total')}: {formatNumber(item?.total)} {getCurrencySymbol(user?.currency)}</Text>
                            </View>
                          </View>
                        );
                      })}
                      {historySales.length > 5 && (
                        <TouchableOpacity
                          style={styles.seeMoreBtn}
                          onPress={() => setShowAllSalesHistory(!showAllSalesHistory)}
                        >
                          <Text style={styles.seeMoreText}>
                            {showAllSalesHistory ? t('products.see_less') : t('products.see_more_sales', { count: historySales.length - 5 })}
                          </Text>
                          <Ionicons name={showAllSalesHistory ? "chevron-up" : "chevron-down"} size={16} color={colors.primary} />
                        </TouchableOpacity>
                      )}
                    </View>
                  )
                ) : (
                  priceHistoryLoading ? (
                    <ActivityIndicator size="small" color={colors.primary} />
                  ) : priceHistory.length === 0 ? (
                    <Text style={styles.emptyText}>{t('products.no_price_history')}</Text>
                  ) : (
                    <View>
                      {priceHistory.map((ph) => (
                        <View key={ph.history_id} style={styles.historyItem}>
                          <View style={[styles.movIcon, { backgroundColor: colors.info + '20' }]}>
                            <Ionicons name="pricetag-outline" size={16} color={colors.info} />
                          </View>
                          <View style={{ flex: 1 }}>
                            <Text style={styles.historyReason}>{t('products.price_update')}</Text>
                            <Text style={styles.historyDate}>{new Date(ph.recorded_at).toLocaleDateString()}</Text>
                          </View>
                          <View style={{ alignItems: 'flex-end' }}>
                            <Text style={styles.historyQty}>{formatNumber(ph.selling_price)} {getCurrencySymbol(user?.currency)}</Text>
                            <Text style={{ fontSize: 10, color: colors.textMuted }}>{t('products.purchase_price_short')}: {formatNumber(ph.purchase_price)} {getCurrencySymbol(user?.currency)}</Text>
                          </View>
                        </View>
                      ))}
                    </View>
                  )
                )}
              </ScrollView>
            )}
          </View>
        </KeyboardOverlay>
      </Modal >

      {/* Category Management Modal */}
      < Modal visible={showCategoryModal} animationType="slide" transparent onRequestClose={requestCloseCategoryModal} >
        <KeyboardOverlay style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>{t('products.manage_categories')}</Text>
              <TouchableOpacity onPress={requestCloseCategoryModal}>
                <Ionicons name="close" size={24} color={colors.text} />
              </TouchableOpacity>
            </View>

            <ScrollView style={styles.modalScroll}>
              {/* Add / Edit form */}
              <View style={styles.catForm}>
                <Text style={styles.formLabel}>{editingCategory ? t('products.edit_category') : t('products.new_category')}</Text>
                <TextInput
                  style={styles.formInput}
                  value={catFormName}
                  onChangeText={setCatFormName}
                  placeholder={t('products.category_name_placeholder')}
                  placeholderTextColor={colors.textMuted}
                />
                <Text style={[styles.formLabel, { marginTop: Spacing.sm }]}>{t('products.color_label')}</Text>
                <View style={styles.colorPicker}>
                  {CAT_COLORS.map((color) => (
                    <TouchableOpacity
                      key={color}
                      style={[styles.colorOption, { backgroundColor: color }, catFormColor === color && styles.colorOptionActive]}
                      onPress={() => setCatFormColor(color)}
                    />
                  ))}
                </View>
                <View style={styles.catFormActions}>
                  {editingCategory && (
                    <TouchableOpacity style={styles.catCancelBtn} onPress={resetCatForm}>
                      <Text style={styles.catCancelText}>{t('common.cancel')}</Text>
                    </TouchableOpacity>
                  )}
                  <TouchableOpacity
                    style={[styles.submitBtn, { flex: 1 }, catFormLoading && styles.submitBtnDisabled]}
                    onPress={handleSubmitCategory}
                    disabled={catFormLoading || !catFormName.trim()}
                  >
                    {catFormLoading ? (
                      <ActivityIndicator color="#fff" />
                    ) : (
                      <Text style={styles.submitBtnText}>{editingCategory ? t('common.validate') : t('common.add')}</Text>
                    )}
                  </TouchableOpacity>
                </View>

                {/* Import Defaults Button */}
                <TouchableOpacity
                  style={[styles.actionBtn, { marginTop: 20, backgroundColor: colors.glass, borderColor: colors.glassBorder, borderWidth: 1 }]}
                  onPress={handleImportDefaults}
                  disabled={catFormLoading}
                >
                  <Ionicons name="download-outline" size={18} color={colors.primary} />
                  <Text style={[styles.actionText, { color: colors.primary }]}>{t('products.import_standard_btn')}</Text>
                </TouchableOpacity>
              </View>

              {/* Category list */}
              {categoryList.length === 0 ? (
                <Text style={styles.catEmptyText}>{t('products.no_categories')}</Text>
              ) : (
                categoryList.map((cat) => (
                  <View key={cat.category_id} style={styles.catItem}>
                    <View style={[styles.categoryDot, { backgroundColor: cat.color, width: 12, height: 12, borderRadius: 6 }]} />
                    <Text style={styles.catItemName}>{cat.name}</Text>
                    <TouchableOpacity onPress={() => openEditCategory(cat)} style={styles.catItemAction}>
                      <Ionicons name="create-outline" size={18} color={colors.primary} />
                    </TouchableOpacity>
                    <TouchableOpacity onPress={() => handleDeleteCategory(cat.category_id)} style={styles.catItemAction}>
                      <Ionicons name="trash-outline" size={18} color={colors.danger} />
                    </TouchableOpacity>
                  </View>
                ))
              )}
            </ScrollView>
          </View>
        </KeyboardOverlay>
      </Modal >

      {/* Trash Modal */}
      < Modal visible={showTrashModal} animationType="slide" transparent onRequestClose={() => setShowTrashModal(false)} >
        <KeyboardOverlay style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>{t('products.trash_title', 'Corbeille des produits')}</Text>
              <TouchableOpacity onPress={() => setShowTrashModal(false)}>
                <Ionicons name="close" size={24} color={colors.text} />
              </TouchableOpacity>
            </View>
            <Text style={styles.modalSubtitle}>
              {t('products.trash_subtitle', 'Produits masqués dans la liste et à la caisse.')}
            </Text>

            <ScrollView style={styles.modalScroll}>
              {deletedProducts.length === 0 ? (
                <Text style={styles.emptyText}>{t('products.trash_empty', 'La corbeille est vide.')}</Text>
              ) : (
                deletedProducts.map((item) => (
                  <View key={item.product_id} style={styles.trashItemRow}>
                    <Text style={styles.trashItemName} numberOfLines={1}>
                      {item.name || t('common.this_product')}
                    </Text>
                    <View style={styles.trashItemActions}>
                      <TouchableOpacity
                        style={[styles.trashActionBtn, { borderColor: colors.success + '40' }]}
                        onPress={async () => {
                          await restoreDeletedProducts([item.product_id]);
                          await loadData();
                        }}
                      >
                        <Ionicons name="arrow-undo-outline" size={18} color={colors.success} />
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={[styles.trashActionBtn, { borderColor: colors.danger + '40' }]}
                        onPress={() => handlePermanentDelete(item.product_id, item.name)}
                      >
                        <Ionicons name="trash-outline" size={18} color={colors.danger} />
                      </TouchableOpacity>
                    </View>
                  </View>
                ))
              )}
            </ScrollView>
          </View>
        </KeyboardOverlay>
      </Modal >

      {/* Stock Movement Modal */}
      <KeyboardAwareModal
        visible={showStockModal}
        onClose={requestCloseStockModal}
        backgroundColor={colors.bgMid}
        borderColor={colors.glassBorder}
        maxHeightRatio={0.86}
      >
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>
                {movType === 'in' ? t('products.stock_movement_in_title') : t('products.stock_movement_out_title')} {selectedProduct?.name}
              </Text>
              <TouchableOpacity onPress={requestCloseStockModal}>
                <Ionicons name="close" size={24} color={colors.text} />
              </TouchableOpacity>
            </View>
            {selectedProduct && (
              <Text style={styles.modalSubtitle}>
                {selectedProduct.name} — {t('products.current_stock_label')} : {selectedProduct.quantity} {selectedProduct.unit}(s)
              </Text>
            )}
            <FormField
              label={t('products.field_quantity')}
              value={movQuantity}
              onChangeText={setMovQuantity}
              keyboardType="numeric"
              placeholder={t('products.field_quantity')}
              colors={colors}
              styles={styles}
            />
            {movType === 'in' && (
              <>
                <FormField
                  label={t('products.purchase_price_unit_label')}
                  value={movPurchasePrice}
                  onChangeText={setMovPurchasePrice}
                  keyboardType="numeric"
                  placeholder={String(selectedProduct?.purchase_price || 0)}
                  helperText={t('products.purchase_price_unit_hint')}
                  colors={colors}
                  styles={styles}
                />
                {stockInPreview && (
                  <View
                    style={{
                      marginBottom: Spacing.md,
                      padding: Spacing.sm + 4,
                      borderRadius: BorderRadius.md,
                      borderWidth: 1,
                      borderColor: stockInPreview.isLoss ? colors.danger + '60' : stockInPreview.isLowMargin ? colors.warning + '60' : colors.glassBorder,
                      backgroundColor: stockInPreview.isLoss ? colors.danger + '18' : stockInPreview.isLowMargin ? colors.warning + '18' : colors.bgMid,
                      gap: 6,
                    }}
                  >
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                      <Text style={{ color: colors.textMuted, fontSize: FontSize.xs }}>Nouveau CMP estimé</Text>
                      <Text style={{ color: colors.text, fontSize: FontSize.sm, fontWeight: '700' }}>
                        {formatUserCurrency(stockInPreview.previewWac, user)}
                      </Text>
                    </View>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                      <Text style={{ color: colors.textMuted, fontSize: FontSize.xs }}>Marge unitaire estimée</Text>
                      <Text
                        style={{
                          color: stockInPreview.marginAmount < 0 ? colors.danger : stockInPreview.isLowMargin ? colors.warning : colors.success,
                          fontSize: FontSize.sm,
                          fontWeight: '700',
                        }}
                      >
                        {formatUserCurrency(stockInPreview.marginAmount, user)} ({stockInPreview.marginPct.toFixed(1)} %)
                      </Text>
                    </View>
                    {stockInPreview.isLoss && (
                      <Text style={{ color: colors.danger, fontSize: FontSize.xs, fontWeight: '600', marginTop: 2 }}>
                        {"Attention : le prix d'achat dépasse votre prix de vente actuel. Vous vendrez à perte si vous ne l'ajustez pas."}
                      </Text>
                    )}
                    {stockInPreview.isLowMargin && (
                      <Text style={{ color: colors.warning, fontSize: FontSize.xs, fontWeight: '600', marginTop: 2 }}>
                        Marge faible (&lt; 10 %) : pensez à vérifier votre prix de vente ci-dessous.
                      </Text>
                    )}
                  </View>
                )}
                {stockInPreview?.suggestedSell && stockInPreview.suggestedSell > stockInPreview.currentSell && stockInPreview.suggestedSell !== Math.round(stockInPreview.effectiveSell) && (
                  <TouchableOpacity
                    onPress={() => setMovSellingPrice(String(stockInPreview.suggestedSell))}
                    style={{
                      alignSelf: 'flex-start',
                      marginBottom: Spacing.xs,
                      paddingHorizontal: Spacing.sm,
                      paddingVertical: 6,
                      borderRadius: BorderRadius.sm,
                      backgroundColor: colors.primary + '18',
                      borderWidth: 1,
                      borderColor: colors.primary + '40',
                    }}
                  >
                    <Text style={{ color: colors.primary, fontSize: FontSize.xs, fontWeight: '700' }}>
                      Garder ma marge ({stockInPreview.currentMarginPct.toFixed(0)} %) → {formatUserCurrency(stockInPreview.suggestedSell, user)}
                    </Text>
                  </TouchableOpacity>
                )}
                <FormField
                  label="Prix de vente unitaire (optionnel)"
                  value={movSellingPrice}
                  onChangeText={setMovSellingPrice}
                  keyboardType="numeric"
                  placeholder={String(selectedProduct?.selling_price || 0)}
                  helperText="Laissez tel quel pour conserver le prix actuel, ou ajustez-le directement ici."
                  colors={colors}
                  styles={styles}
                />
                <FormField
                  label={t('products.batch_number_label')}
                  value={movBatchNumber}
                  onChangeText={setMovBatchNumber}
                  placeholder={t('products.batch_number_placeholder_hint')}
                  colors={colors}
                  styles={styles}
                />
                <View style={styles.formGroup}>
                  <Text style={styles.formLabel}>{t('products.expiry_date_label')}</Text>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.sm }}>
                    <TextInput
                      style={[styles.formInput, { backgroundColor: colors.bgMid, flex: 1 }]}
                      value={movExpiryDate}
                      onChangeText={setMovExpiryDate}
                      placeholder={t('products.expiry_date_placeholder_hint')}
                      placeholderTextColor={colors.textMuted}
                    />
                    <TouchableOpacity
                      onPress={() => setShowMovExpiryPicker(true)}
                      style={{
                        width: 44,
                        height: 44,
                        borderRadius: BorderRadius.md,
                        borderWidth: 1,
                        borderColor: colors.divider,
                        backgroundColor: colors.bgMid,
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                      accessibilityLabel={t('products.expiry_date_label')}
                    >
                      <Ionicons name="calendar-outline" size={20} color={colors.primary} />
                    </TouchableOpacity>
                  </View>
                  {showMovExpiryPicker && (() => {
                    const parsed = movExpiryDate ? new Date(movExpiryDate) : new Date();
                    const initial = isNaN(parsed.getTime()) ? new Date() : parsed;
                    return (
                    <DateTimePicker
                      value={initial}
                      mode="date"
                      display={Platform.OS === 'ios' ? 'spinner' : 'default'}
                      minimumDate={new Date()}
                      onChange={(event: DateTimePickerEvent, date?: Date) => {
                        if (Platform.OS === 'android') {
                          setShowMovExpiryPicker(false);
                        }
                        if (event.type === 'dismissed' || !date) {
                          if (Platform.OS === 'ios') setShowMovExpiryPicker(false);
                          return;
                        }
                        const yyyy = date.getFullYear();
                        const mm = String(date.getMonth() + 1).padStart(2, '0');
                        const dd = String(date.getDate()).padStart(2, '0');
                        setMovExpiryDate(`${yyyy}-${mm}-${dd}`);
                        if (Platform.OS === 'ios') setShowMovExpiryPicker(false);
                      }}
                    />
                    );
                  })()}
                </View>
              </>
            )}
            <Text style={styles.formLabel}>{t('products.reason_label')}</Text>
            <View style={{ marginBottom: Spacing.md }}>
              <StockChangeReasonChips direction={movType} value={movKind} onChange={setMovKind} />
            </View>
            <TouchableOpacity
              style={[
                styles.submitBtn,
                { backgroundColor: movType === 'in' ? colors.success : colors.warning },
                formLoading && styles.submitBtnDisabled,
              ]}
              onPress={handleStockMovement}
              disabled={formLoading}
            >
              {formLoading ? (
                <ActivityIndicator color="#fff" />
              ) : (
                <Text style={styles.submitBtnText}>
                  {movType === 'in' ? t('products.validate_in') : t('products.validate_out')}
                </Text>
              )}
            </TouchableOpacity>
      </KeyboardAwareModal>

      {showCatalogPicker && userSector ? (
        <CatalogPickerModal
          sector={userSector}
          countryCode={user?.country_code || undefined}
          onClose={() => setShowCatalogPicker(false)}
          onImported={(count) => void handleCatalogImported(count)}
        />
      ) : null}

      {/* Scanner Modal */}
      < BarcodeScanner
        visible={showScanner}
        onClose={handleScannerClose}
        onScanned={handleBarCodeScanned}
      />

      <BulkImportModal
        visible={showBulkImportModal}
        onClose={() => setShowBulkImportModal(false)}
        onSuccess={() => loadData()}
        onJobUpdate={setTrackedImportJob}
        onOpenDataMigration={(files) => {
          setMigrationInitialFiles(files);
          setShowDataMigration(true);
        }}
      />

      <TextImportModal
        visible={showTextImportModal}
        onClose={() => setShowTextImportModal(false)}
        onSuccess={() => loadData()}
      />

      <DataMigrationModal
        visible={showDataMigration}
        initialFiles={migrationInitialFiles}
        initialMode={migrationInitialMode}
        initialWebsiteUrl={migrationInitialUrl}
        onClose={() => {
          setShowDataMigration(false);
          setMigrationInitialFiles(undefined);
          setMigrationInitialMode('home');
          setMigrationInitialUrl('');
        }}
        onImported={() => loadData()}
      />

      <ScreenGuide
        visible={showGuide}
        onClose={() => { setShowGuide(false); markSeen(); }}
        title={(isRestaurant ? GUIDES.restaurantProducts : GUIDES.products).title}
        steps={(isRestaurant ? GUIDES.restaurantProducts : GUIDES.products).steps}
      />
    </LinearGradient >
  );
}

interface FormFieldProps {
  label: string;
  value: string;
  onChangeText: (text: string) => void;
  placeholder?: string;
  keyboardType?: 'numeric' | 'default';
  editable?: boolean;
  helperText?: string;
  onEndEditing?: () => void;
  colors: any;
  styles: any;
}

function FormField({
  label,
  value,
  onChangeText,
  placeholder,
  keyboardType,
  editable = true,
  helperText,
  onEndEditing,
  colors,
  styles
}: FormFieldProps) {
  return (
    <View style={styles.formGroup}>
      <Text style={styles.formLabel}>{label}</Text>
      <TextInput
        style={[
          styles.formInput,
          {
            backgroundColor: colors.bgMid,
            color: editable ? colors.text : colors.textMuted,
            borderColor: editable ? colors.glassBorder : colors.divider,
          },
        ]}
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={colors.textMuted}
        keyboardType={keyboardType}
        editable={editable}
        onEndEditing={onEndEditing}
      />
      {helperText ? <Text style={{ color: colors.textMuted, fontSize: 11, lineHeight: 16, marginTop: 6 }}>{helperText}</Text> : null}
    </View>
  );
}

const getStyles = (colors: any, glassStyle: any) => StyleSheet.create({

  gradient: { flex: 1 },
  container: { flex: 1 },
  content: { padding: Spacing.md, paddingTop: Spacing.xxl },
  contentWithSelectionToolbar: { paddingBottom: Spacing.md },
  loadingContainer: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: Spacing.md,
  },
  pageTitle: {
    fontSize: FontSize.xl,
    fontWeight: '700',
    color: colors.text,
  },
  iconBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.glass,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.glassBorder,
  },
  addBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.primary,
    justifyContent: 'center',
    alignItems: 'center',
  },
  headerActionRow: {
    paddingTop: Spacing.xs,
    gap: Spacing.xs,
    paddingHorizontal: 2,
    marginBottom: Spacing.sm,
  },
  headerActionRowGroup: {
    flexDirection: 'row',
    gap: Spacing.xs,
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
  headerActionPrimaryChip: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  headerActionPrimaryText: {
    color: '#fff',
    fontSize: FontSize.sm,
    fontWeight: '700',
    flexShrink: 1,
  },
  addBtnExtended: {
    width: 'auto',
    paddingHorizontal: Spacing.md,
    flexDirection: 'row',
    gap: Spacing.xs,
  },
  addBtnLabel: {
    color: '#fff',
    fontSize: FontSize.sm,
    fontWeight: '700',
  },
  searchWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    ...glassStyle,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    marginBottom: Spacing.md,
  },
  searchInput: {
    flex: 1,
    color: colors.text,
    fontSize: FontSize.md,
    marginLeft: Spacing.sm,
    marginRight: Spacing.sm,
  },
  quickPanelsScroll: {
    marginBottom: Spacing.md,
  },
  quickPanelCard: {
    ...glassStyle,
    width: 170,
    minHeight: 98,
    padding: Spacing.md,
    marginRight: Spacing.sm,
    gap: Spacing.xs,
  },
  quickPanelTitle: {
    color: colors.text,
    fontSize: FontSize.sm,
    fontWeight: '700',
  },
  quickPanelDesc: {
    color: colors.textSecondary,
    fontSize: FontSize.xs,
    lineHeight: 17,
  },
  quickProductsSection: {
    ...glassStyle,
    padding: Spacing.md,
    marginBottom: Spacing.md,
  },
  quickProductsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
    marginBottom: Spacing.sm,
  },
  quickProductsTitle: {
    color: colors.text,
    fontSize: FontSize.md,
    fontWeight: '800',
  },
  quickProductsSubtitle: {
    color: colors.textMuted,
    fontSize: FontSize.xs,
    marginTop: 2,
  },
  quickProductsCount: {
    minWidth: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
    backgroundColor: colors.primary + '18',
    borderWidth: 1,
    borderColor: colors.primary + '35',
  },
  quickProductsCountText: {
    color: colors.primaryLight,
    fontSize: FontSize.xs,
    fontWeight: '800',
  },
  quickProductsScrollContent: {
    gap: Spacing.sm,
    paddingRight: Spacing.md,
  },
  quickProductCard: {
    width: 138,
    minHeight: 170,
    borderRadius: BorderRadius.lg,
    padding: Spacing.sm,
    backgroundColor: colors.card || colors.glass,
    borderWidth: 1,
    borderColor: colors.glassBorder,
  },
  quickProductImageBox: {
    height: 74,
    borderRadius: BorderRadius.md,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.bgLight,
    marginBottom: Spacing.sm,
    overflow: 'hidden',
  },
  quickProductImage: {
    width: '100%',
    height: '100%',
  },
  quickProductName: {
    color: colors.text,
    fontSize: FontSize.sm,
    fontWeight: '800',
    lineHeight: 18,
    minHeight: 36,
  },
  quickProductStateText: {
    fontSize: 10,
    fontWeight: '800',
    marginTop: 4,
  },
  quickProductHintText: {
    color: colors.textMuted,
    fontSize: 10,
    marginTop: 2,
  },
  quickProductMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
    marginTop: Spacing.sm,
  },
  quickProductPrice: {
    flex: 1,
    color: colors.primaryLight,
    fontSize: FontSize.xs,
    fontWeight: '800',
  },
  quickProductStockBadge: {
    maxWidth: 54,
    paddingHorizontal: 6,
    paddingVertical: 3,
    borderRadius: BorderRadius.sm,
  },
  quickProductStockText: {
    fontSize: 10,
    fontWeight: '800',
  },
  sectionToggleCard: {
    ...glassStyle,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    marginBottom: Spacing.sm,
  },
  sectionToggleMain: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
    paddingVertical: 4,
  },
  sectionToggleCopy: {
    flex: 1,
  },
  sectionToggleActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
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
  locationModuleCard: {
    ...glassStyle,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    padding: Spacing.md,
    marginBottom: Spacing.md,
  },
  locationModuleIcon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: colors.primary + '14',
    borderWidth: 1,
    borderColor: colors.primary + '30',
  },
  locationModuleContent: {
    flex: 1,
  },
  locationModuleTitle: {
    color: colors.text,
    fontSize: FontSize.md,
    fontWeight: '800',
    marginBottom: 4,
  },
  locationModuleDescription: {
    color: colors.textSecondary,
    fontSize: FontSize.sm,
    lineHeight: 19,
  },
  categoryScroll: { marginBottom: Spacing.md },
  categoryChip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    borderRadius: BorderRadius.full,
    backgroundColor: colors.glass,
    borderWidth: 1,
    borderColor: colors.glassBorder,
    marginRight: Spacing.sm,
  },
  categoryChipActive: {
    backgroundColor: colors.primary + '30',
    borderColor: colors.primary,
  },
  categoryChipText: {
    color: colors.textSecondary,
    fontSize: FontSize.sm,
  },
  categoryChipTextActive: {
    color: colors.primaryLight,
    fontWeight: '600',
  },
  categoryDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    marginRight: Spacing.xs,
  },
  resultCount: {
    color: colors.textMuted,
    fontSize: FontSize.sm,
    marginBottom: Spacing.md,
  },
  loadMoreSection: {
    alignItems: 'center',
    marginTop: Spacing.sm,
    marginBottom: Spacing.sm,
  },
  loadMoreButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    borderRadius: BorderRadius.md,
    borderWidth: 1,
    borderColor: colors.primary + '40',
    backgroundColor: colors.primary + '12',
  },
  loadMoreSpinner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: Spacing.xs,
  },
  loadMoreText: {
    color: colors.primary,
    fontSize: FontSize.sm,
    fontWeight: '700',
  },
  loadMoreHint: {
    color: colors.textMuted,
    fontSize: FontSize.sm,
    textAlign: 'center',
  },
  productCard: {
    ...glassStyle,
    padding: Spacing.md,
    marginBottom: Spacing.sm,
  },
  productSimpleCard: {
    ...glassStyle,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    padding: Spacing.sm,
    marginBottom: Spacing.sm,
  },
  productSimpleImageBox: {
    width: 54,
    height: 54,
    borderRadius: BorderRadius.md,
    backgroundColor: colors.glass,
    borderWidth: 1,
    borderColor: colors.glassBorder,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  productSimpleImage: {
    width: '100%',
    height: '100%',
    resizeMode: 'cover',
  },
  productSimpleInfo: {
    flex: 1,
    minWidth: 0,
  },
  productSimpleName: {
    color: colors.text,
    fontSize: FontSize.sm,
    fontWeight: '800',
    lineHeight: 18,
  },
  productSimpleHint: {
    color: colors.textMuted,
    fontSize: 10,
    marginTop: 3,
  },
  productSimpleState: {
    fontSize: 10,
    fontWeight: '800',
    marginTop: 5,
  },
  productSimpleMeta: {
    alignItems: 'flex-end',
    gap: 6,
    maxWidth: 118,
    minWidth: 82,
    flexShrink: 0,
  },
  productSimplePrice: {
    color: colors.text,
    fontSize: FontSize.xs,
    fontWeight: '800',
    maxWidth: '100%',
    textAlign: 'right',
  },
  productSimpleStockBadge: {
    maxWidth: 100,
    paddingHorizontal: 7,
    paddingVertical: 4,
    borderRadius: BorderRadius.sm,
  },
  productSimpleStockText: {
    fontSize: 10,
    fontWeight: '800',
    textAlign: 'center',
  },
  productHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: Spacing.sm,
  },
  seeMoreBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
    paddingVertical: Spacing.md, marginTop: Spacing.xs,
  },
  seeMoreText: { color: colors.primary, fontSize: FontSize.sm, fontWeight: '600' },
  productInfo: {
    flex: 1,
  },
  productTitleRow: { flex: 1 },
  productName: {
    fontSize: FontSize.md,
    fontWeight: '700',
    color: colors.text,
  },
  productSku: {
    fontSize: FontSize.xs,
    color: colors.textMuted,
    marginTop: 2,
  },
  statusBadge: {
    paddingHorizontal: Spacing.sm,
    paddingVertical: Spacing.xs,
    borderRadius: BorderRadius.sm,
  },
  statusText: {
    fontSize: FontSize.xs,
    fontWeight: '700',
  },
  productDetails: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: Spacing.sm,
  },
  detailItem: { alignItems: 'center', flex: 1 },
  detailLabel: {
    fontSize: FontSize.xs,
    color: colors.textMuted,
    marginBottom: 2,
  },
  detailValue: {
    fontSize: FontSize.sm,
    fontWeight: '600',
    color: colors.text,
  },
  supplyCard: {
    marginBottom: Spacing.sm,
    borderWidth: 1,
    borderRadius: BorderRadius.md,
    padding: Spacing.sm,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  supplyTitle: {
    fontSize: FontSize.xs,
    fontWeight: '800',
    textTransform: 'uppercase',
    marginBottom: 2,
  },
  supplySubtitle: {
    fontSize: 11,
    color: colors.text,
    lineHeight: 16,
  },
  supplyManageBtn: {
    borderWidth: 1,
    borderRadius: BorderRadius.sm,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  supplyManageBtnText: {
    fontSize: 11,
    fontWeight: '700',
  },
  productActions: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    borderTopWidth: 1,
    borderTopColor: colors.divider,
    paddingTop: Spacing.sm,
  },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  actionText: {
    fontSize: FontSize.xs,
    fontWeight: '600',
  },
  // Modal
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.7)',
    justifyContent: 'flex-end',
  },
  modalContent: {
    backgroundColor: colors.bgMid,
    borderTopLeftRadius: BorderRadius.xl,
    borderTopRightRadius: BorderRadius.xl,
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.lg,
    paddingBottom: Spacing.md,
    maxHeight: '96%',
    minHeight: '82%',
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: Spacing.md,
  },
  modalTitle: {
    fontSize: FontSize.lg,
    fontWeight: '700',
    color: colors.text,
  },
  modalSubtitle: {
    fontSize: FontSize.sm,
    color: colors.textSecondary,
    marginBottom: Spacing.md,
  },
  trashItemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
    paddingVertical: Spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.divider,
  },
  trashItemName: {
    flex: 1,
    color: colors.text,
    fontSize: FontSize.md,
    fontWeight: '600',
  },
  trashItemActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
  },
  trashActionBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    backgroundColor: colors.glass,
  },
  modalScroll: { flex: 1 },
  formGroup: { marginBottom: Spacing.md },
  formLabel: {
    color: colors.textSecondary,
    fontSize: FontSize.sm,
    fontWeight: '600',
    marginBottom: Spacing.xs,
  },
  supplySection: {
    marginBottom: Spacing.md,
    padding: Spacing.md,
    borderRadius: BorderRadius.lg,
    backgroundColor: colors.glass,
    borderWidth: 1,
    borderColor: colors.glassBorder,
  },
  supplySectionHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.sm,
  },
  supplySectionHelp: {
    color: colors.textMuted,
    fontSize: 11,
    lineHeight: 16,
    marginTop: 2,
  },
  supplyStatusPill: {
    borderWidth: 1,
    borderRadius: BorderRadius.full,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  supplyStatusPillText: {
    fontSize: 11,
    fontWeight: '700',
  },
  supplySelectedCard: {
    borderWidth: 1,
    borderRadius: BorderRadius.md,
    padding: Spacing.sm,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  supplySelectedName: {
    color: colors.text,
    fontSize: FontSize.sm,
    fontWeight: '700',
  },
  supplySelectedSubtitle: {
    color: colors.textMuted,
    fontSize: 11,
    lineHeight: 16,
    marginTop: 2,
  },
  supplySelectedActions: {
    alignItems: 'flex-end',
    gap: 8,
  },
  supplyActionBtn: {
    borderWidth: 1,
    borderRadius: BorderRadius.sm,
    paddingHorizontal: 10,
    paddingVertical: 7,
    backgroundColor: colors.bgMid,
  },
  supplyActionBtnText: {
    fontSize: 11,
    fontWeight: '700',
  },
  supplySuggestionCard: {
    borderWidth: 1,
    borderColor: colors.glassBorder,
    borderRadius: BorderRadius.md,
    backgroundColor: colors.bgMid,
    padding: Spacing.sm,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  supplyMatchBadge: {
    borderWidth: 1,
    borderRadius: BorderRadius.full,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  supplyMatchBadgeText: {
    fontSize: 10,
    fontWeight: '700',
    textTransform: 'uppercase',
  },
  formInput: {
    backgroundColor: colors.inputBg,
    borderRadius: BorderRadius.md,
    borderWidth: 1,
    borderColor: colors.divider,
    color: colors.text,
    fontSize: FontSize.md,
    padding: Spacing.md,
  },
  formRow: {
    flexDirection: 'row',
    gap: Spacing.sm,
  },
  formHalf: { flex: 1 },
  submitBtn: {
    backgroundColor: colors.primary,
    borderRadius: BorderRadius.md,
    paddingVertical: Spacing.md,
    alignItems: 'center',
    marginTop: Spacing.sm,
  },
  submitBtnDisabled: { opacity: 0.6 },
  submitBtnText: {
    color: colors.text,
    fontSize: FontSize.md,
    fontWeight: '700',
  },
  bulkPriceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    paddingVertical: Spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.divider,
  },
  bulkPriceName: {
    color: colors.text,
    fontSize: FontSize.md,
    fontWeight: '700',
  },
  bulkNameInput: {
    color: colors.text,
    fontSize: FontSize.md,
    fontWeight: '700',
    borderWidth: 1,
    borderColor: colors.glassBorder,
    backgroundColor: colors.inputBg,
    borderRadius: BorderRadius.md,
    paddingHorizontal: Spacing.sm,
    paddingVertical: Platform.OS === 'ios' ? 10 : 8,
  },
  bulkPriceMeta: {
    color: colors.textMuted,
    fontSize: FontSize.xs,
    marginTop: 3,
  },
  bulkPriceCurrent: {
    color: colors.textMuted,
    fontSize: FontSize.sm,
    marginTop: 2,
  },
  bulkPriceRowHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  bulkRowRemoveBtn: {
    paddingLeft: Spacing.xs,
    paddingVertical: 2,
  },
  bulkPriceInput: {
    minWidth: 110,
    borderWidth: 1,
    borderColor: colors.glassBorder,
    backgroundColor: colors.inputBg,
    color: colors.text,
    borderRadius: BorderRadius.md,
    paddingHorizontal: Spacing.md,
    paddingVertical: Platform.OS === 'ios' ? 12 : 10,
    fontSize: FontSize.md,
    fontWeight: '700',
    textAlign: 'right',
  },
  bulkEditSearchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    borderWidth: 1,
    borderColor: colors.glassBorder,
    backgroundColor: colors.inputBg,
    borderRadius: BorderRadius.md,
    paddingHorizontal: Spacing.md,
    marginBottom: Spacing.md,
  },
  bulkEditSearchInput: {
    flex: 1,
    color: colors.text,
    paddingVertical: Platform.OS === 'ios' ? 12 : 10,
    fontSize: FontSize.md,
  },
  bulkQuickCreateCard: {
    borderWidth: 1,
    borderColor: colors.glassBorder,
    borderRadius: BorderRadius.lg,
    backgroundColor: colors.glass,
    padding: Spacing.md,
    marginBottom: Spacing.md,
    gap: Spacing.sm,
  },
  bulkQuickCreateTitle: {
    color: colors.text,
    fontSize: FontSize.md,
    fontWeight: '800',
  },
  bulkQuickCreateNameInput: {
    borderWidth: 1,
    borderColor: colors.glassBorder,
    backgroundColor: colors.inputBg,
    color: colors.text,
    borderRadius: BorderRadius.md,
    paddingHorizontal: Spacing.md,
    paddingVertical: Platform.OS === 'ios' ? 12 : 10,
    fontSize: FontSize.md,
    fontWeight: '600',
  },
  bulkQuickCreateGrid: {
    flexDirection: 'row',
    gap: Spacing.sm,
  },
  bulkQuickCreateField: {
    flex: 1,
  },
  bulkQuickCreateLabel: {
    color: colors.textMuted,
    fontSize: FontSize.xs,
    fontWeight: '700',
    marginBottom: 4,
  },
  bulkQuickCreateButton: {
    backgroundColor: colors.primary,
    borderRadius: BorderRadius.md,
    paddingVertical: Spacing.sm,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: Spacing.xs,
  },
  bulkQuickCreateButtonText: {
    color: colors.text,
    fontSize: FontSize.sm,
    fontWeight: '800',
  },
  bulkEmptyState: {
    paddingVertical: Spacing.xl,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bulkEmptyStateText: {
    color: colors.textMuted,
    fontSize: FontSize.sm,
    textAlign: 'center',
  },
  // Category row
  categoryRow: { flexDirection: 'row', alignItems: 'center', marginBottom: Spacing.md },
  persistentManageCatBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.glass,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.glassBorder,
  },
  // Category modal
  catForm: { marginBottom: Spacing.lg, paddingBottom: Spacing.md, borderBottomWidth: 1, borderBottomColor: colors.divider },
  colorPicker: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm, marginBottom: Spacing.md },
  colorOption: { width: 28, height: 28, borderRadius: 14, borderWidth: 2, borderColor: 'transparent' },
  colorOptionActive: { borderColor: colors.text, transform: [{ scale: 1.15 }] },
  catFormActions: { flexDirection: 'row', gap: Spacing.sm },
  catCancelBtn: { paddingVertical: Spacing.md, paddingHorizontal: Spacing.lg, borderRadius: BorderRadius.md, borderWidth: 1, borderColor: colors.divider, justifyContent: 'center' },
  catCancelText: { color: colors.textSecondary, fontSize: FontSize.sm },
  catEmptyText: { fontSize: FontSize.sm, color: colors.textMuted, textAlign: 'center', paddingVertical: Spacing.lg },
  catItem: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, paddingVertical: Spacing.sm, borderBottomWidth: 1, borderBottomColor: colors.divider },
  catItemName: { flex: 1, fontSize: FontSize.md, fontWeight: '600', color: colors.text },
  catItemAction: { padding: Spacing.xs },
  // Scanner styles
  scannerContainer: {
    flex: 1,
    backgroundColor: 'black',
    justifyContent: 'center',
    alignItems: 'center',
  },
  scannerOverlay: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: 'rgba(0,0,0,0.6)',
    padding: Spacing.lg,
    alignItems: 'center',
  },
  scannerText: {
    color: colors.text,
    fontSize: FontSize.lg,
    marginBottom: Spacing.md,
  },
  closeScannerBtn: {
    backgroundColor: colors.primary,
    paddingVertical: Spacing.md,
    paddingHorizontal: Spacing.xl,
    borderRadius: BorderRadius.md,
  },
  closeScannerText: {
    color: colors.text,
    fontSize: FontSize.md,
    fontWeight: '700',
  },
  inputRowWithAction: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: Spacing.sm,
    marginBottom: Spacing.md,
  },
  scanBtnMini: {
    backgroundColor: colors.primary,
    borderRadius: BorderRadius.md,
    padding: Spacing.md,
    height: 56, // Match FormField height
    justifyContent: 'center',
    alignItems: 'center',
  },
  productThumb: {
    width: 50,
    height: 50,
    borderRadius: 8,
    marginRight: Spacing.sm,
    backgroundColor: colors.bgLight,
  },
  imagePickerBtn: {
    alignSelf: 'center',
    marginBottom: Spacing.md,
  },
  imagePreview: {
    width: 100,
    height: 100,
    borderRadius: 12,
  },
  imagePlaceholder: {
    width: 100,
    height: 100,
    borderRadius: 12,
    backgroundColor: colors.glass,
    borderWidth: 1,
    borderColor: colors.glassBorder,
    borderStyle: 'dashed',
    justifyContent: 'center',
    alignItems: 'center',
  },
  imagePlaceholderText: {
    color: colors.textMuted,
    fontSize: FontSize.xs,
    marginTop: 4,
  },
  filterRow: {
    flexDirection: 'row',
    gap: Spacing.sm,
  },
  emptyText: {
    textAlign: 'center',
    color: colors.textMuted,
    fontSize: FontSize.sm,
    marginTop: Spacing.xl,
    fontStyle: 'italic',
  },
  historyItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: Spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.divider,
  },
  movIcon: {
    width: 32,
    height: 32,
    borderRadius: 16,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: Spacing.sm,
  },
  historyReason: {
    fontSize: FontSize.sm,
    fontWeight: '600',
    color: colors.text,
  },
  historyDate: {
    fontSize: FontSize.xs,
    color: colors.textMuted,
    marginTop: 2,
  },
  historyQty: {
    fontSize: FontSize.sm,
    fontWeight: '700',
  },
  formCatChip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    borderRadius: BorderRadius.full,
    backgroundColor: colors.glass,
    borderWidth: 1,
    borderColor: colors.glassBorder,
    marginRight: Spacing.sm,
  },
  formCatChipActive: {
    backgroundColor: colors.primary + '30',
    borderColor: colors.primary,
  },
  formCatChipText: {
    color: colors.textSecondary,
    fontSize: FontSize.sm,
  },
  formCatChipTextActive: {
    color: colors.primaryLight,
    fontWeight: '600',
  },
  valuationCard: {
    backgroundColor: colors.glass,
    borderRadius: BorderRadius.lg,
    padding: Spacing.lg,
    marginBottom: Spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
    borderColor: colors.glassBorder,
    ...Platform.select({
      ios: {
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.1,
        shadowRadius: 12,
      },
      android: {
        elevation: 4,
      },
    }),
  },
  valuationInfo: {
    flex: 1,
  },
  valuationLabel: {
    fontSize: FontSize.xs,
    color: colors.textSecondary,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: 4,
  },
  valuationValue: {
    fontSize: FontSize.xl,
    fontWeight: '800',
    color: colors.primaryLight,
  },
  valuationBadge: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.success + '20',
    justifyContent: 'center',
    alignItems: 'center',
  },
  expiryBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 10,
    gap: 4,
    marginTop: 4,
  },
  expiryBadgeText: {
    color: '#fff',
    fontSize: 10,
    fontWeight: '700',
  },
  marginBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  marginText: {
    fontSize: 10,
    fontWeight: '700',
  },
  locationBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 5,
    paddingVertical: 2,
    borderRadius: 4,
    gap: 3,
  },
  locationBadgeText: {
    fontSize: 10,
    fontWeight: '600',
    maxWidth: 80,
  },
  filterWrapper: {
    paddingVertical: Spacing.sm,
    marginBottom: Spacing.xs,
  },
  stockFocusCard: {
    backgroundColor: colors.glass,
    borderRadius: BorderRadius.lg,
    padding: Spacing.md,
    marginBottom: Spacing.md,
    borderWidth: 1,
    borderColor: colors.glassBorder,
  },
  stockFocusHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
    marginBottom: Spacing.sm,
  },
  stockFocusCopy: {
    flex: 1,
    minWidth: 0,
  },
  stockFocusTitle: {
    color: colors.text,
    fontSize: FontSize.md,
    fontWeight: '800',
  },
  stockFocusSubtitle: {
    color: colors.textMuted,
    fontSize: FontSize.xs,
    marginTop: 2,
  },
  stockFocusSortPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: BorderRadius.full,
    backgroundColor: colors.primary + '18',
    borderWidth: 1,
    borderColor: colors.primary + '35',
    maxWidth: 130,
    flexShrink: 0,
  },
  stockFocusSortText: {
    color: colors.primaryLight,
    fontSize: FontSize.xs,
    fontWeight: '800',
    flexShrink: 1,
  },
  controlGroupLabel: {
    color: colors.textSecondary,
    fontSize: FontSize.xs,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: 6,
    marginTop: Spacing.sm,
  },
  filterScroll: {
    paddingHorizontal: 0,
  },
  filterChip: {
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: BorderRadius.md,
    backgroundColor: colors.glass,
    borderWidth: 1,
    borderColor: colors.divider,
    marginRight: Spacing.sm,
    alignItems: 'center',
    maxWidth: 180,
  },
  filterChipActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  filterChipText: {
    fontSize: FontSize.xs,
    color: colors.text,
    fontWeight: '600',
    textAlign: 'center',
  },
  filterChipTextActive: {
    color: '#fff',
  },
  selectionIndicator: {
    position: 'absolute',
    top: 10,
    right: 10,
    zIndex: 10,
  },
  selectionToolbarDock: {
    paddingHorizontal: Spacing.md,
    paddingTop: Spacing.xs,
    backgroundColor: colors.bgDark + 'F0',
    borderTopWidth: 1,
    borderTopColor: colors.glassBorder,
  },
  selectionToolbar: {
    backgroundColor: colors.card || colors.bgMid,
    padding: Spacing.md,
    borderRadius: BorderRadius.lg,
    borderWidth: 1,
    borderColor: colors.glassBorder,
    flexDirection: 'column',
    alignItems: 'stretch',
    gap: Spacing.sm,
    shadowColor: '#020617',
    shadowOpacity: 0.28,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 8 },
    elevation: 10,
  },
  selectionInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    width: '100%',
  },
  selectAllBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: BorderRadius.md,
    borderWidth: 1,
    borderColor: colors.primary + '75',
    backgroundColor: colors.primary + '26',
  },
  selectAllText: {
    color: colors.primaryLight,
    fontWeight: '700',
    fontSize: FontSize.sm,
  },
  selectionActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    width: '100%',
  },
  selectionActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: BorderRadius.md,
    backgroundColor: colors.card || colors.bgMid,
    borderWidth: 1,
    borderColor: colors.glassBorder,
    flexGrow: 1,
    flexShrink: 1,
    minWidth: '48%',
  },
  selectionActionBtnPrimary: {
    backgroundColor: colors.primary + '24',
    borderColor: colors.primary + '70',
  },
  selectionActionBtnDanger: {
    backgroundColor: colors.danger + '20',
    borderColor: colors.danger + '65',
  },
  selectionActionBtnDisabled: {
    opacity: 0.45,
  },
  selectionActionText: {
    fontSize: FontSize.xs,
    fontWeight: '700',
    color: colors.text,
    flexShrink: 1,
  },
  inventoryReconciliation: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.glass,
    borderRadius: BorderRadius.md,
    padding: Spacing.md,
    marginTop: Spacing.sm,
    borderWidth: 1,
    borderColor: colors.glassBorder,
  },
  inventoryInfo: {
    flex: 1,
    alignItems: 'center',
  },
  inventoryInputContainer: {
    flex: 1.5,
    alignItems: 'center',
    borderLeftWidth: 1,
    borderRightWidth: 1,
    borderColor: colors.divider,
    paddingHorizontal: Spacing.sm,
  },
  inventoryInput: {
    backgroundColor: colors.inputBg,
    borderRadius: BorderRadius.sm,
    borderWidth: 1,
    borderColor: colors.primary + '40',
    color: colors.text,
    fontSize: FontSize.md,
    fontWeight: '700',
    paddingHorizontal: Spacing.md,
    paddingVertical: 4,
    width: '80%',
    textAlign: 'center',
    marginTop: 4,
  },
  inventoryActions: {
    flex: 1,
    alignItems: 'center',
  },
  inventoryBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    justifyContent: 'center',
    alignItems: 'center',
  },
});
