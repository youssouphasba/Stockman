import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useScrollToTop } from '@react-navigation/native';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Switch,
  ActivityIndicator,
  Alert,
  Platform,
  TextInput,
  useWindowDimensions,
  DeviceEventEmitter,
  Linking,
  BackHandler,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import i18n from '../../services/i18n';
import { useFocusEffect, Link, useRouter, useLocalSearchParams, useNavigation } from 'expo-router';
import { useAuth } from '../../contexts/AuthContext';
import { hasPlatformModule } from '../../utils/access';
import * as FileSystem from 'expo-file-system/legacy';
import { getActiveLocale } from '../../utils/activeLocale';
const { documentDirectory } = FileSystem;
import * as Sharing from 'expo-sharing';
import * as WebBrowser from 'expo-web-browser';
import { ecommerce as ecommerceApi, notifications as notificationsApi, orangeMoney as orangeMoneyApi, settings as settingsApi, UserSettings, profile, stores as storesApi, Store, userFeatures, type EcommerceSite, type ReminderRuleSettings, type RestaurantServiceSettings } from '../../services/api';
import RestaurantServiceSettingsModal from '../../components/RestaurantServiceSettingsModal';
import { Spacing, BorderRadius, FontSize } from '../../constants/theme';
import { useTheme } from '../../contexts/ThemeContext';
import AiSupportModal from '../../components/AiSupportModal';
import HelpCenter from '../../components/HelpCenter';
import ScreenGuide from '../../components/ScreenGuide';
import { GUIDES } from '../../constants/guides';
import { useSync } from '../../contexts/SyncContext';
import ContactSupportModal from '../../components/ContactSupportModal';
import WhatsAppConsentCard from '../../components/WhatsAppConsentCard';
import ChangePasswordModal from '../../components/ChangePasswordModal';
import DeleteAccountModal from '../../components/DeleteAccountModal';
import DataMigrationModal from '../../components/DataMigrationModal';
import { disputes } from '../../services/api';
import LanguagePickerModal from '../../components/LanguagePickerModal';
import AccountSwitcherModal from '../../components/AccountSwitcherModal';
import StoreSelector from '../../components/StoreSelector';
import EcommerceAppearanceEditor from '../../components/EcommerceAppearanceEditor';
import EcommerceDomainCard from '../../components/EcommerceDomainCard';
import MarketingSettingsCard from '../../components/MarketingSettingsCard';
import AiConnectionsCard from '../../components/AiConnectionsCard';
import EmailTagsInput from '../../components/EmailTagsInput';
import ReminderRulesSettings from '../../components/ReminderRulesSettings';
import ScaleBarcodeSettingsCard from '../../components/ScaleBarcodeSettingsCard';
import ThermalPrinterSettingsCard from '../../components/ThermalPrinterSettingsCard';
import TapToPaySettingsCard from '../../components/TapToPaySettingsCard';
import CustomerAccountsCard from '../../components/CustomerAccountsCard';
import EcommercePaymentCard from '../../components/EcommercePaymentCard';
import DenkmaSettingsCard from '../../components/DenkmaSettingsCard';
import BoxtalSettingsCard from '../../components/BoxtalSettingsCard';
import ShippingPromotionsCard from '../../components/ShippingPromotionsCard';
import CollectionsPoliciesCard from '../../components/CollectionsPoliciesCard';
import StripeConnectCard from '../../components/StripeConnectCard';
import InvoiceLegalFields from '../../components/InvoiceLegalFields';
import { INVOICE_LEGAL_FIELDS, invoiceLegalPayload, type InvoiceLegalValues } from '../../utils/invoiceLegal';
import { isTapToPayRegion } from '../../utils/tapToPay';
import EcommerceStep from '../../components/EcommerceSettingsStep';
import Constants from 'expo-constants';
import * as Clipboard from 'expo-clipboard';
import { publicShopUrl } from '../../utils/ecommerceDomain';
import * as Updates from 'expo-updates';
import StarterSettingsLayout, { SettingsSlot } from '../../components/StarterSettingsLayout';
import SubscriptionPlans from '../../components/SubscriptionPlans';
import { buildEcommerceSettingsUpdate, createEcommerceDraft, getStarterSettingsGroup, StarterSettingsGroup } from '../../utils/starterSettings';
import { getCommercialPlan, isEnterpriseSettingsAccount, isProSettingsAccount, isStarterShopkeeper } from '../../utils/accountRouting';

// Sector selection removed - defined at registration

const DEFAULT_NOTIFICATION_CONTACTS = {
  default: [] as string[],
  stock: [] as string[],
  procurement: [] as string[],
  finance: [] as string[],
  crm: [] as string[],
  operations: [] as string[],
  billing: [] as string[],
};

const DEFAULT_NOTIFICATION_PREFERENCES = {
  in_app: true,
  push: true,
  email: false,
  minimum_severity_for_push: 'warning' as 'info' | 'warning' | 'critical',
  minimum_severity_for_email: 'critical' as 'info' | 'warning' | 'critical',
};

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/i;

const LANGUAGE_LABELS: Record<string, string> = {
  fr: 'Français',
  en: 'English',
  wo: 'Wolof',
  ff: 'Pulaar',
  es: 'Español',
  pt: 'Português',
  it: 'Italiano',
  de: 'Deutsch',
  pl: 'Polski',
  ro: 'Română',
  tr: 'Türkçe',
  ar: 'العربية',
  ru: 'Русский',
  zh: '中文',
  hi: 'हिन्दी',
};

const TVA_PRESETS_BY_COUNTRY: Record<string, number[]> = {
  FR: [20, 10, 5.5, 2.1],
  SN: [18, 10, 0],
  CI: [18, 10, 0],
  ML: [18, 10, 0],
  BF: [18, 10, 0],
  NE: [18, 10, 0],
  TG: [18, 10, 0],
  BJ: [18, 10, 0],
  GW: [18, 10, 0],
  CM: [19.25, 0],
  GA: [18, 10, 0],
  MA: [20, 14, 10, 7],
  TN: [19, 13, 7],
  BE: [21, 12, 6],
  DE: [19, 7],
  ES: [21, 10, 4],
  IT: [22, 10, 4],
};

function getTvaPresets(countryCode?: string | null, currencyCode?: string): number[] {
  const code = (countryCode || '').toUpperCase();
  if (TVA_PRESETS_BY_COUNTRY[code]) return TVA_PRESETS_BY_COUNTRY[code];
  const curr = (currencyCode || '').toUpperCase();
  if (curr === 'EUR') return [20, 10, 5.5];
  if (curr === 'XOF' || curr === 'XAF') return [18, 10, 0];
  return [20, 10, 5, 0];
}

function formatMoneySample(value: number, currencyCode?: string): string {
  const curr = (currencyCode || 'XOF').toUpperCase();
  const formatted = value.toLocaleString(getActiveLocale(), {
    minimumFractionDigits: curr === 'XOF' || curr === 'XAF' ? 0 : 2,
    maximumFractionDigits: 2,
  });
  if (curr === 'XOF' || curr === 'XAF') return `${formatted} FCFA`;
  if (curr === 'EUR') return `${formatted} €`;
  if (curr === 'USD') return `${formatted} $`;
  if (curr === 'GBP') return `${formatted} £`;
  return `${formatted} ${curr}`;
}

const MODULE_DESCRIPTIONS: Record<string, string> = {
  stock_management: 'Catalogue produits, quantités, variantes et mouvements.',
  alerts: 'Alertes de rupture, stock bas et anomalies importantes.',
  rules: 'Règles automatiques d’alerte et seuils personnalisés.',
  statistics: 'Tableaux de bord de chiffre d’affaires et rotations.',
  history: 'Journal chronologique des entrées, sorties et ajustements.',
  export: 'Exports CSV, Excel et comptables des données.',
  crm: 'Fiches clients, fidélité, historique d’achats et dettes.',
  suppliers: 'Gestion des fournisseurs, commandes et réceptions.',
  orders: 'Suivi des commandes clients et ventes en ligne.',
  accounting: 'Journaux comptables, TVA, dépenses et exports fiscaux.',
  reservations: 'Prise et suivi des réservations de tables.',
  kitchen: 'Écran de préparation cuisine (KDS) et suivi des tickets.',
};

const NOTIFICATION_CONTACT_FIELDS: { key: keyof typeof DEFAULT_NOTIFICATION_CONTACTS; labelKey: string; placeholder: string; requiredModule?: string }[] = [
  { key: 'default', labelKey: 'settings.email_channel_default', placeholder: 'direction@entreprise.com' },
  { key: 'stock', labelKey: 'settings.email_channel_stock', placeholder: 'stock@entreprise.com', requiredModule: 'stock_management' },
  { key: 'procurement', labelKey: 'settings.email_channel_procurement', placeholder: 'appro@entreprise.com', requiredModule: 'suppliers' },
  { key: 'finance', labelKey: 'settings.email_channel_finance', placeholder: 'finance@entreprise.com', requiredModule: 'accounting' },
  { key: 'crm', labelKey: 'settings.email_channel_crm', placeholder: 'crm@entreprise.com', requiredModule: 'crm' },
  { key: 'operations', labelKey: 'settings.email_channel_operations', placeholder: 'ops@entreprise.com' },
  { key: 'billing', labelKey: 'settings.email_channel_billing', placeholder: 'billing@entreprise.com' },
];

type SettingsSectionKey =
  | 'accountAppGroup'
  | 'storeGroup'
  | 'organizationGroup'
  | 'alertsGroup'
  | 'supportGroup'
  | 'securityGroup'
  | 'profile'
  | 'notifications'
  | 'team'
  | 'enterpriseHub'
  | 'organization'
  | 'storeIdentity'
  | 'posHardware'
  | 'orangeMoneyPos'
  | 'storeEcommerce'
  | 'storeDocuments'
  | 'storeEmpty'
  | 'storeAlerts'
  | 'billing'
  | 'accountAlerts'
  | 'tax'
  | 'reminders'
  | 'sync'
  | 'support'
  | 'incident'
  | 'security'
  | 'aiConnections'
  | 'legal'
  | 'data';

const SETTINGS_SECTION_GROUPS: SettingsSectionKey[][] = [
  ['storeEcommerce', 'accountAppGroup', 'storeGroup', 'organizationGroup', 'alertsGroup', 'supportGroup', 'securityGroup'],
  ['billing', 'profile'],
  ['team', 'enterpriseHub', 'organization'],
  ['storeIdentity', 'posHardware', 'orangeMoneyPos', 'storeDocuments', 'tax', 'aiConnections', 'storeEmpty'],
  ['accountAlerts', 'storeAlerts', 'reminders', 'sync'],
  ['support', 'incident'],
  ['security', 'legal', 'data'],
];

const SETTINGS_SECTION_PARENT: Partial<Record<SettingsSectionKey, SettingsSectionKey>> = {
  billing: 'accountAppGroup',
  profile: 'accountAppGroup',
  sync: 'accountAppGroup',
  team: 'organizationGroup',
  enterpriseHub: 'organizationGroup',
  organization: 'organizationGroup',
  storeIdentity: 'storeGroup',
  posHardware: 'storeGroup',
  orangeMoneyPos: 'storeGroup',
  storeDocuments: 'storeGroup',
  storeEmpty: 'storeGroup',
  notifications: 'alertsGroup',
  accountAlerts: 'alertsGroup',
  storeAlerts: 'alertsGroup',
  tax: 'storeGroup',
  reminders: 'organizationGroup',
  support: 'supportGroup',
  incident: 'supportGroup',
  security: 'securityGroup',
  aiConnections: 'storeGroup',
  legal: 'securityGroup',
  data: 'securityGroup',
};

const SETTINGS_SECTION_KEYS = new Set<SettingsSectionKey>([
  'accountAppGroup',
  'storeGroup',
  'organizationGroup',
  'alertsGroup',
  'supportGroup',
  'securityGroup',
  'profile',
  'notifications',
  'team',
  'enterpriseHub',
  'organization',
  'storeIdentity',
  'posHardware',
  'orangeMoneyPos',
  'storeEcommerce',
  'storeDocuments',
  'storeEmpty',
  'storeAlerts',
  'billing',
  'accountAlerts',
  'tax',
  'reminders',
  'sync',
  'support',
  'incident',
  'security',
  'aiConnections',
  'legal',
  'data',
]);

type SettingsAccordionSectionProps = {
  sectionKey?: string;
  title?: string;
  description: string;
  icon: string;
  accentColor: string;
  expanded: boolean;
  onToggle: () => void;
  styles: ReturnType<typeof getStyles>;
  colors: any;
  variant?: 'default' | 'nested';
  children: React.ReactNode;
};

function SettingsAccordionSection({
  title,
  description,
  icon,
  accentColor,
  expanded,
  onToggle,
  styles,
  colors,
  variant = 'default',
  children,
}: SettingsAccordionSectionProps) {
  return (
    <View style={variant === 'nested' ? styles.nestedCard : styles.card}>
      <TouchableOpacity style={styles.accordionHeader} onPress={onToggle} activeOpacity={0.85}>
        <View style={[styles.accordionIconWrap, { backgroundColor: variant === 'nested' ? accentColor : accentColor + '20' }]}>
          <Ionicons name={icon as any} size={20} color={variant === 'nested' ? '#fff' : accentColor} />
        </View>
        <View style={styles.accordionCopy}>
          <Text style={styles.accordionTitle} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.78}>{title}</Text>
          <Text style={styles.accordionDescription} numberOfLines={variant === 'nested' && !expanded ? 1 : undefined}>{description}</Text>
        </View>
        <Ionicons
          name={expanded ? 'chevron-down' : 'chevron-forward'}
          size={20}
          color={colors.textMuted}
        />
      </TouchableOpacity>

      {expanded ? <View style={styles.accordionBody}>{children}</View> : null}
    </View>
  );
}

type EcommerceStepId = 'products' | 'collections-policies' | 'appearance' | 'seo' | 'contact' | 'delivery' | 'promotions' | 'payment' | 'domain' | 'customer-accounts' | 'marketing';

// Version affichée dans « À propos » : numéro de l'application, puis la mise à jour à distance en cours
// d'exécution. Cela permet de vérifier d'un coup d'œil qu'une publication OTA est bien appliquée.
// Calculée au rendu et protégée : une erreur ici ne doit jamais empêcher l'écran de s'afficher.
function getAppVersionLabel(): string {
  try {
    const version = Constants.expoConfig?.version || Updates.runtimeVersion || '';
    const publishedAt = Updates.createdAt;
    if (Updates.isEmbeddedLaunch || !publishedAt) return i18n.t('settings_screen.version_embedded', { version, defaultValue: "{{version}} · version d'origine" });
    const pad = (value: number) => String(value).padStart(2, '0');
    const date = `${pad(publishedAt.getDate())}/${pad(publishedAt.getMonth() + 1)}`;
    const time = `${pad(publishedAt.getHours())}:${pad(publishedAt.getMinutes())}`;
    return i18n.t('settings_screen.version_updated', { version, date, time, defaultValue: '{{version}} · mise à jour du {{date}} à {{time}}' });
  } catch {
    return Constants.expoConfig?.version || '';
  }
}

// Raisons renvoyées par expo-updates quand aucune mise à jour à distance n'est appliquée.
const UPDATE_REASONS = ['noUpdateAvailableOnServer', 'updateRejectedBySelectionPolicy', 'updatePreviouslyFailed', 'rollbackRejectedBySelectionPolicy', 'rollbackNoEmbedded'];

// Diagnostic des mises à jour à distance : canal, version d'exécution, mise à jour en cours,
// et recherche manuelle qui affiche la raison exacte quand rien n'est appliqué.
function UpdatesDiagnostic({ colors, styles }: { colors: any; styles: any }) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<string | null>(null);

  let info = '';
  try {
    const current = Updates.updateId ? Updates.updateId.slice(0, 8) : t('settings_screen.ota_none');
    info = t('settings_screen.ota_info', { channel: Updates.channel || '—', runtime: Updates.runtimeVersion || '—', update: current }) + (Updates.isEmbeddedLaunch ? t('settings_screen.ota_embedded_suffix') : '');
  } catch { /* informations indisponibles */ }

  const lastProblem = async () => {
    try {
      const entries = await Updates.readLogEntriesAsync(10 * 60 * 1000);
      const problem = [...entries].reverse().find((entry) => entry.level === 'error' || entry.level === 'warn');
      return problem ? t('settings_screen.ota_last_problem', { message: problem.message }) : '';
    } catch {
      return '';
    }
  };

  const check = async () => {
    if (__DEV__ || !Updates.isEnabled) {
      setResult(t('settings_screen.ota_disabled'));
      return;
    }
    setBusy(true);
    setResult(null);
    try {
      const response: any = await Updates.checkForUpdateAsync();
      if (response.isAvailable) {
        setResult(t('settings_screen.ota_found'));
        await Updates.fetchUpdateAsync();
        await Updates.reloadAsync();
        return;
      }
      const reason = UPDATE_REASONS.includes(response.reason) ? t(`settings_screen.ota_reason_${response.reason}`) : response.reason || t('settings_screen.ota_reason_unknown');
      setResult(t('settings_screen.ota_no_update', { reason }) + await lastProblem());
    } catch (error: any) {
      setResult(t('settings_screen.ota_error', { message: error?.message || String(error) }) + await lastProblem());
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={{ marginTop: Spacing.sm, gap: 6 }}>
      {!!info && <Text selectable style={[styles.aboutLabel, { fontSize: 12 }]}>{info}</Text>}
      <TouchableOpacity accessibilityRole="button" disabled={busy} onPress={() => void check()} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        {busy ? <ActivityIndicator size="small" color={colors.primary} /> : <Ionicons name="cloud-download-outline" size={16} color={colors.primary} />}
        <Text style={[styles.aboutLabel, { color: colors.primary }]}>{t('settings_screen.ota_check')}</Text>
      </TouchableOpacity>
      {!!result && <Text selectable style={[styles.aboutLabel, { fontSize: 12 }]}>{result}</Text>}
    </View>
  );
}

export default function SettingsScreen() {
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const params = useLocalSearchParams<{ section?: string; step?: string; stripe_connect?: string }>();
  const { colors, glassStyle, isDark, setTheme } = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const compact = width < 390;
  const styles = getStyles(colors, glassStyle, compact);
  const { user, logout, restoreSession, isPinSet, isBiometricsEnabled, togglePin, toggleBiometrics, isRestaurant, isOrgAdmin, isBillingAdmin, hasPermission } = useAuth();
  // Module Fournisseurs coupé par l'admin Stockman : son interrupteur et son contact e-mail disparaissent.
  const suppliersModuleOn = hasPlatformModule(user, 'suppliers');
  const isStarterSettings = Platform.OS !== 'web' && isStarterShopkeeper(user);
  const isProSettings = Platform.OS !== 'web' && isProSettingsAccount(user);
  const isEnterpriseSettings = Platform.OS !== 'web' && isEnterpriseSettingsAccount(user);
  const usesManagedSettings = isProSettings || isEnterpriseSettings;
  const usesGroupedSettings = Platform.OS !== 'web' && (isStarterShopkeeper(user) || isProSettingsAccount(user) || isEnterpriseSettingsAccount(user));
  const [starterSection, setStarterSection] = useState<StarterSettingsGroup | null>(null);
  const [showDocumentOptions, setShowDocumentOptions] = useState(false);
  const [ecommerceStep, setEcommerceStep] = useState<EcommerceStepId | null>(null);
  const [ecommercePaymentTab, setEcommercePaymentTab] = useState<'online' | 'offline'>('online');
  // Livraison Boxtal connectée, complète et activée : l'étape livraison est alors validée,
  // même sans consignes de livraison écrites.
  const [boxtalReady, setBoxtalReady] = useState(false);
  const [showNotificationOptions, setShowNotificationOptions] = useState(false);
  const [showBillingOptions, setShowBillingOptions] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const loadVersionRef = useRef(0);
  const scrollRef = useRef<ScrollView>(null);
  const ecommerceSectionYRef = useRef<number>(0);
  const ecommerceStepYRef = useRef<Partial<Record<EcommerceStepId, number>>>({});
  // Réappuyer sur l'onglet actif remonte en haut de l'écran.
  useScrollToTop(scrollRef);
  const settingsContext = `${user?.user_id || ''}:${user?.active_store_id || ''}`;
  const settingsContextRef = useRef(settingsContext);
  settingsContextRef.current = settingsContext;
  const [loadedSettingsContext, setLoadedSettingsContext] = useState<string | null>(null);
  const { isOnline, syncStatus, pendingCount, lastSyncLabel, processQueue, prefetchData } = useSync();
  const [settingsData, setSettingsData] = useState<UserSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [exportingData, setExportingData] = useState(false);
  const [ecommerceLoading, setEcommerceLoading] = useState(false);
  const loadedSettingsRef = useRef<string | null>(null);
  const loadedEcommerceRef = useRef<string | null>(null);
  const pendingSettingsContextRef = useRef<string | null>(null);
  const pendingEcommerceContextRef = useRef<string | null>(null);
  const ecommerceLoadVersionRef = useRef(0);
  const [showAiModal, setShowAiModal] = useState(false);
  const [showHelpCenter, setShowHelpCenter] = useState(false);
  const [showDataMigration, setShowDataMigration] = useState(false);
  const [academyAvailable, setAcademyAvailable] = useState(false);

  const openStockmanAcademy = useCallback(() => {
    const webAppUrl = (Constants.expoConfig?.extra?.webAppUrl || 'https://app.stockman.pro').replace(/\/$/, '');
    void WebBrowser.openBrowserAsync(`${webAppUrl}/academy`);
  }, []);

  const refreshAcademyAvailability = useCallback(() => {
    let active = true;
    import('../../services/api')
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
  }, []);

  useEffect(() => refreshAcademyAvailability(), [refreshAcademyAvailability, user?.user_id, user?.plan]);

  useFocusEffect(
    useCallback(() => refreshAcademyAvailability(), [refreshAcademyAvailability]),
  );
  const [showSupportModal, setShowSupportModal] = useState(false);
  const [showPasswordModal, setShowPasswordModal] = useState(false);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [showLanguageModal, setShowLanguageModal] = useState(false);
  const [showServiceSettingsModal, setShowServiceSettingsModal] = useState(false);
  const [serviceFoodProfile, setServiceFoodProfile] = useState<string | null>(null);
  const [serviceSector, setServiceSector] = useState<string>('');
  const [restaurantServiceSettings, setRestaurantServiceSettings] = useState<RestaurantServiceSettings | null>(null);

  useEffect(() => {
    if (!user?.user_id || !isOrgAdmin) return;
    userFeatures.get()
      .then((res) => {
        setServiceFoodProfile(res.food_profile ?? null);
        setServiceSector(res.sector || '');
        setRestaurantServiceSettings(res.restaurant_settings ?? null);
      })
      .catch(() => {});
  }, [user?.user_id, user?.active_store_id, isOrgAdmin]);
  const [showAccountSwitcher, setShowAccountSwitcher] = useState(false);
  // Hors parcours Starter, toutes les rubriques sont repliées à l'arrivée : seul l'utilisateur les ouvre.
  const [expandedSections, setExpandedSections] = useState<Record<SettingsSectionKey, boolean>>(() => ({
    accountAppGroup: false,
    storeGroup: false,
    organizationGroup: false,
    alertsGroup: false,
    supportGroup: false,
    securityGroup: false,
    profile: false,
    notifications: false,
    team: false,
    enterpriseHub: false,
    organization: false,
    storeIdentity: false,
    posHardware: false,
    orangeMoneyPos: false,
    storeEcommerce: false,
    storeDocuments: false,
    storeEmpty: false,
    storeAlerts: false,
    billing: false,
    accountAlerts: false,
    tax: false,
    reminders: false,
    sync: false,
    support: false,
    incident: false,
    security: false,
    aiConnections: false,
    legal: false,
    data: false,
  }));
  const [billingContactName, setBillingContactName] = useState('');
  const [billingContactEmail, setBillingContactEmail] = useState('');
  const [savingBilling, setSavingBilling] = useState(false);
  const [profileNameDraft, setProfileNameDraft] = useState('');
  const [savingProfileName, setSavingProfileName] = useState(false);
  const [notificationContacts, setNotificationContacts] = useState(DEFAULT_NOTIFICATION_CONTACTS);
  const [storeNotificationContacts, setStoreNotificationContacts] = useState(DEFAULT_NOTIFICATION_CONTACTS);
  const [savingContacts, setSavingContacts] = useState<'account' | 'store' | null>(null);
  const [notificationPreferences, setNotificationPreferences] = useState(DEFAULT_NOTIFICATION_PREFERENCES);
  const [reminderRules, setReminderRules] = useState<ReminderRuleSettings>({} as ReminderRuleSettings);
  const [savingReminders, setSavingReminders] = useState(false);
  const [refreshingSync, setRefreshingSync] = useState(false);
  const [testPushSending, setTestPushSending] = useState(false);
  const [currentStore, setCurrentStore] = useState<Store | null>(null);
  const [storeList, setStoreList] = useState<Store[]>([]);
  const [storeName, setStoreName] = useState('');
  const [storeAddress, setStoreAddress] = useState('');
  const [savingStore, setSavingStore] = useState(false);
  const [settingsSearchQuery, setSettingsSearchQuery] = useState('');
  const [taxRateDraft, setTaxRateDraft] = useState('');
  const [omMerchantCode, setOmMerchantCode] = useState('');
  const [savingOmMerchantCode, setSavingOmMerchantCode] = useState(false);
  const [ecommerceSite, setEcommerceSite] = useState<any | null>(null);
  const [ecommerceDraft, setEcommerceDraft] = useState<any>({});
  const [ecommerceSaving, setEcommerceSaving] = useState(false);
  const [receiptName, setReceiptName] = useState('');
  const [receiptFooter, setReceiptFooter] = useState('');
  const [invoiceName, setInvoiceName] = useState('');
  const [invoiceAddress, setInvoiceAddress] = useState('');
  const [invoiceLabel, setInvoiceLabel] = useState('Facture');
  const [invoicePrefix, setInvoicePrefix] = useState('FAC');
  const [invoiceFooter, setInvoiceFooter] = useState('');
  const [invoicePaymentTerms, setInvoicePaymentTerms] = useState('');
  const [invoiceLegal, setInvoiceLegal] = useState<InvoiceLegalValues>({});
  const [helpGuide, setHelpGuide] = useState<{ title: string; steps: any[] } | null>(null);
  const [feedback, setFeedback] = useState<{ tone: 'success' | 'error'; message: string } | null>(null);
  // Sector state removed - sector is set at registration
  // Le domaine du site se gère dans EcommerceDomainCard, avec ses propres opérations.
  const handleDomainChange = useCallback((next: EcommerceSite) => {
    setEcommerceSite(next);
    DeviceEventEmitter.emit('ecommerce:changed');
  }, []);

  useEffect(() => {
    setProfileNameDraft(user?.name || '');
  }, [user?.name]);

  useEffect(() => {
    if (!feedback) return;
    const timeout = setTimeout(() => setFeedback(null), 3200);
    return () => clearTimeout(timeout);
  }, [feedback]);

  useEffect(() => {
    const sectionParam = Array.isArray(params.section) ? params.section[0] : params.section;
    if (!sectionParam) return;
    if (usesGroupedSettings) {
      const group = getStarterSettingsGroup(sectionParam);
      if (group) setStarterSection(group);
    }
    if (!SETTINGS_SECTION_KEYS.has(sectionParam as SettingsSectionKey)) return;
    const section = usesManagedSettings && (sectionParam === 'organizationGroup' || sectionParam === 'enterpriseHub')
      ? 'organization'
      : sectionParam as SettingsSectionKey;
    const parent = SETTINGS_SECTION_PARENT[section];
    setExpandedSections((current) => ({
      ...current,
      ...(parent ? { [parent]: true } : {}),
      [section]: true,
    }));
  }, [params.section, usesGroupedSettings, usesManagedSettings]);

  // Retour Stripe depuis le navigateur du téléphone : rouvrir directement
  // Boutique en ligne → Paiement, où la carte resynchronise le statut.
  useEffect(() => {
    if (params.stripe_connect) setEcommerceStep('payment');
    if (params.stripe_connect) setEcommercePaymentTab('online');
  }, [params.stripe_connect]);

  useEffect(() => {
    if (!ecommerceStep) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      setEcommerceStep(null);
      return true;
    });
    return () => sub.remove();
  }, [ecommerceStep]);

  const changeStarterSection = useCallback((section: StarterSettingsGroup | null) => {
    setStarterSection(section);
    scrollRef.current?.scrollTo({ y: 0, animated: false });
  }, []);

  // Réappuyer sur l'onglet Réglages déjà ouvert referme la section en cours et revient à la liste.
  const navigation = useNavigation();
  useEffect(() => {
    return (navigation as any).addListener('tabPress', () => {
      if (navigation.isFocused()) {
        setEcommerceStep(null);
        changeStarterSection(null);
      }
    });
  }, [navigation, changeStarterSection]);

  useEffect(() => {
    const sectionParam = Array.isArray(params.section) ? params.section[0] : params.section;
    setStarterSection(getStarterSettingsGroup(sectionParam || ''));
    setShowDocumentOptions(false);
    setEcommerceStep(null);
    setShowNotificationOptions(false);
    setShowBillingOptions(false);
  }, [user?.user_id, usesGroupedSettings, usesManagedSettings]);

  const showFeedback = useCallback((message: string, tone: 'success' | 'error' = 'success') => {
    setFeedback({ tone, message });
  }, []);

  function handleTogglePin() {
    if (!isPinSet) {
      router.push('/pin');
      return;
    }

    Alert.alert(
      t('settings_screen.desactiver_le_code_pin'),
      t('settings_screen.l_application_ne_demandera_plus_de'),
      [
        { text: t('common.cancel', 'Annuler'), style: 'cancel' },
        {
          text: t('settings_screen.desactiver'),
          style: 'destructive',
          onPress: () => {
            void togglePin(false)
              .then(() => showFeedback(t('settings_screen.le_code_pin_a_ete_desactive')))
              .catch(() => showFeedback(t('settings_screen.impossible_de_desactiver_le_code_pin'), 'error'));
          },
        },
      ],
    );
  }

  function handleToggleBiometrics() {
    if (!isPinSet) {
      Alert.alert(t('settings_screen.code_pin_requis'), t('settings_screen.activez_d_abord_le_code_pin'));
      return;
    }

    const nextValue = !isBiometricsEnabled;
    void toggleBiometrics(nextValue)
      .then(() => showFeedback(nextValue ? t('settings_screen.la_biometrie_est_activee') : t('settings_screen.la_biometrie_est_desactivee')))
      .catch(() => showFeedback(t('settings_screen.impossible_de_modifier_la_biometrie_pour'), 'error'));
  }

  const handleExportData = async () => {
    if (exportingData) return;
    try {
      setExportingData(true);
      const data = await profile.exportData();
      const filename = `stockman_data_${new Date().toISOString().split('T')[0]}.json`;
      const fileUri = FileSystem.documentDirectory + filename;
      await FileSystem.writeAsStringAsync(fileUri, JSON.stringify(data, null, 2));

      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(fileUri, { mimeType: 'application/json', dialogTitle: t('settings.export_data') });
      } else {
        Alert.alert(t('common.success'), t('settings.export_success') + ' ' + fileUri);
      }
    } catch (e) {
      Alert.alert(t('common.error'), t('settings.export_error'));
    } finally {
      setExportingData(false);
    }
  };
  const [showDisputeForm, setShowDisputeForm] = useState(false);
  const [disputeSubject, setDisputeSubject] = useState('');
  const [disputeDesc, setDisputeDesc] = useState('');
  const [disputeType, setDisputeType] = useState('other');
  const [submittingDispute, setSubmittingDispute] = useState(false);
  const showManagerZone = isOrgAdmin || isBillingAdmin;
  const hasEnterprisePlan = (user?.effective_plan || user?.plan) === 'enterprise';
  const canViewTeam = isOrgAdmin || hasPermission('staff', 'read');
  const canManageOrganizationSettings = isOrgAdmin;
  const canManageStoreSettings = isOrgAdmin;
  const canManageAlertSettings = isOrgAdmin;
  const canManageBillingSettings = showManagerZone && isBillingAdmin;
  const canViewOrganizationGroup = (showManagerZone && isOrgAdmin && hasEnterprisePlan) || canManageOrganizationSettings;
  const canViewStoreGroup = canManageStoreSettings || canViewTeam;

  const loadEcommerceSettings = useCallback(async () => {
    if (!isOrgAdmin || !user?.active_store_id || loadedEcommerceRef.current === settingsContext
      || pendingEcommerceContextRef.current === settingsContext) return;
    pendingEcommerceContextRef.current = settingsContext;
    const version = ++ecommerceLoadVersionRef.current;
    const isCurrent = () => version === ecommerceLoadVersionRef.current && settingsContextRef.current === settingsContext;
    setEcommerceLoading(true);
    try {
      const site = await ecommerceApi.getSite();
      if (!isCurrent()) return;
      setEcommerceSite(site);
      setEcommerceDraft(createEcommerceDraft(site, user.active_store_id));
      if (site) loadedEcommerceRef.current = settingsContext;
    } catch {
      if (isCurrent()) setEcommerceSite(null);
    } finally {
      if (isCurrent()) {
        pendingEcommerceContextRef.current = null;
        setEcommerceLoading(false);
      }
    }
  }, [isOrgAdmin, settingsContext, user?.active_store_id]);

  const loadSettings = useCallback(async () => {
    if (pendingSettingsContextRef.current === settingsContext) return;
    pendingSettingsContextRef.current = settingsContext;
    const version = ++loadVersionRef.current;
    const isCurrent = () => version === loadVersionRef.current && settingsContextRef.current === settingsContext;
    setLoadError(null);
    try {
      const [result, storesList, omStatusRes] = await Promise.all([
        settingsApi.get(),
        storesApi.list().catch(() => null),
        orangeMoneyApi.status().catch(() => null),
      ]);
      if (!isCurrent()) return;
      if (omStatusRes) {
        setOmMerchantCode(omStatusRes.merchant_code || '');
      }
      if (storesList || !user?.active_store_id) loadedSettingsRef.current = settingsContext;
      setLoadedSettingsContext(settingsContext);
      setSettingsData(result);
      setTaxRateDraft(result?.tax_rate !== undefined && result?.tax_rate !== null ? String(result.tax_rate) : '');
      setBillingContactName(result?.billing_contact_name || '');
      setBillingContactEmail(result?.billing_contact_email || '');
      setNotificationContacts({ ...DEFAULT_NOTIFICATION_CONTACTS, ...(result?.notification_contacts || {}) });
      setStoreNotificationContacts({ ...DEFAULT_NOTIFICATION_CONTACTS, ...(result?.store_notification_contacts || {}) });
      setNotificationPreferences({ ...DEFAULT_NOTIFICATION_PREFERENCES, ...(result?.notification_preferences || {}) });
      setReminderRules((result?.reminder_rules || {}) as ReminderRuleSettings);
      const activeStore = (storesList || []).find((store) => store.store_id === user?.active_store_id) || null;
      setStoreList(storesList || []);
      setCurrentStore(activeStore);
      setStoreName(activeStore?.name || '');
      setStoreAddress(activeStore?.address || '');
      setReceiptName(activeStore?.receipt_business_name ?? result?.receipt_business_name ?? '');
      setReceiptFooter(activeStore?.receipt_footer ?? result?.receipt_footer ?? '');
      setInvoiceName(activeStore?.invoice_business_name ?? result?.invoice_business_name ?? '');
      setInvoiceAddress(activeStore?.invoice_business_address ?? result?.invoice_business_address ?? '');
      setInvoiceLabel(activeStore?.invoice_label ?? result?.invoice_label ?? 'Facture');
      setInvoicePrefix(activeStore?.invoice_prefix ?? result?.invoice_prefix ?? 'FAC');
      setInvoiceFooter(activeStore?.invoice_footer ?? result?.invoice_footer ?? '');
      setInvoicePaymentTerms(activeStore?.invoice_payment_terms ?? result?.invoice_payment_terms ?? '');
      setInvoiceLegal(Object.fromEntries(INVOICE_LEGAL_FIELDS.map((field) => [
        field.key,
        (activeStore as any)?.[field.key] ?? (result as any)?.[field.key] ?? (field.kind === 'boolean' ? false : ''),
      ])));
    } catch {
      if (isCurrent()) {
        setLoadedSettingsContext(settingsContext);
        setSettingsData(null);
        setLoadError(t('settings_screen.impossible_de_charger_les_parametres_reessayez'));
      }
    } finally {
      if (isCurrent()) {
        pendingSettingsContextRef.current = null;
        setLoading(false);
      }
    }
  }, [user?.user_id, user?.active_store_id, settingsContext]);

  const handleSubmitDispute = async () => {
    if (submittingDispute) return;
    if (!disputeSubject.trim() || !disputeDesc.trim()) {
      Alert.alert(t('common.error'), t('settings.report_subject_required'));
      return;
    }
    setSubmittingDispute(true);
    try {
      await disputes.create({ subject: disputeSubject.trim(), description: disputeDesc.trim(), type: disputeType });
      showFeedback(t('settings.report_sent'));
      setShowDisputeForm(false);
      setDisputeSubject('');
      setDisputeDesc('');
      setDisputeType('other');
    } catch {
      showFeedback(t('settings.report_error'), 'error');
    } finally {
      setSubmittingDispute(false);
    }
  };

  useEffect(() => () => {
    loadVersionRef.current++;
    ecommerceLoadVersionRef.current++;
    pendingSettingsContextRef.current = null;
    pendingEcommerceContextRef.current = null;
  }, [settingsContext]);

  useFocusEffect(
    useCallback(() => {
      if (loadedSettingsRef.current !== settingsContext && pendingSettingsContextRef.current !== settingsContext) {
        loadedSettingsRef.current = null;
        setLoading(true);
        void loadSettings();
      }
      if (loadedEcommerceRef.current !== settingsContext && pendingEcommerceContextRef.current !== settingsContext) {
        loadedEcommerceRef.current = null;
        setEcommerceSite(null);
        setEcommerceLoading(false);
        void loadEcommerceSettings();
      }
    }, [loadEcommerceSettings, loadSettings, settingsContext])
  );

  useEffect(() => {
    const subscription = DeviceEventEmitter.addListener('settings:open-ecommerce', (step?: string) => {
      if (!isOrgAdmin) return;
      if (usesGroupedSettings) changeStarterSection('online');
      setExpandedSections((current) => ({
        ...current,
        storeEcommerce: true,
      }));
      // Promotions, Marketing et les autres entrées du menu ouvrent
      // directement leur section dépliée, amenée à l'écran.
      if (step) {
        openAndScrollToEcommerceStep(step as EcommerceStepId);
        // La section vient de se déplier : ses positions bougent, on re-vise.
        setTimeout(() => openAndScrollToEcommerceStep(step as EcommerceStepId), 450);
      } else {
        scrollRef.current?.scrollTo({ y: Math.max(0, ecommerceSectionYRef.current - 12), animated: true });
      }
    });
    return () => subscription.remove();
  }, [isOrgAdmin, usesGroupedSettings, changeStarterSection]);

  // Même demande portée par les paramètres de navigation, pour un écran
  // Paramètres pas encore monté quand le menu est touché.
  useEffect(() => {
    const stepParam = Array.isArray(params.step) ? params.step[0] : params.step;
    if (!stepParam || !isOrgAdmin) return;
    if (usesGroupedSettings) changeStarterSection('online');
    setExpandedSections((current) => ({ ...current, storeEcommerce: true }));
    const timer = setTimeout(() => openAndScrollToEcommerceStep(stepParam as EcommerceStepId), 350);
    const retry = setTimeout(() => openAndScrollToEcommerceStep(stepParam as EcommerceStepId), 900);
    return () => { clearTimeout(timer); clearTimeout(retry); };
  }, [params.step, isOrgAdmin, usesGroupedSettings, changeStarterSection]);

  function toggleSection(section: SettingsSectionKey) {
    setExpandedSections((current) => {
      const isCurrentlyExpanded = current[section];
      if (isCurrentlyExpanded) {
        return {
          ...current,
          [section]: false,
        };
      }

      const nextState = { ...current, [section]: true };

      for (const group of SETTINGS_SECTION_GROUPS) {
        if (!group.includes(section)) {
          continue;
        }

        for (const sibling of group) {
          if (sibling !== section) {
            nextState[sibling] = false;
          }
        }
      }

      return nextState;
    });
  }

  function canShowModule(key: string) {
    if (key === 'suppliers') return suppliersModuleOn;
    if (key === 'kitchen' || key === 'reservations') return isRestaurant;
    return true;
  }

  async function toggleModule(key: string) {
    if (!canManageOrganizationSettings || !settingsData || !canShowModule(key)) return;
    const newModules = { ...settingsData.modules, [key]: !settingsData.modules[key] };
    try {
      const updated = await settingsApi.update({ modules: newModules });
      setSettingsData(updated);
      DeviceEventEmitter.emit('settings:navigation-changed', updated);
      showFeedback(t('settings_screen.modules_mis_a_jour'));
    } catch {
      showFeedback(t('settings_screen.impossible_de_mettre_a_jour_les'), 'error');
    }
  }

  async function toggleNotifications() {
    if (!settingsData) return;
    try {
      const updated = await settingsApi.update({ push_notifications: !settingsData.push_notifications });
      setSettingsData(updated);
      setNotificationPreferences({ ...DEFAULT_NOTIFICATION_PREFERENCES, ...(updated?.notification_preferences || {}) });
      showFeedback(t('settings_screen.preferences_de_notification_mises_a_jour'));
    } catch {
      showFeedback(t('settings_screen.impossible_de_mettre_a_jour_les_2'), 'error');
    }
  }

  async function toggleManagerZone() {
    if (!settingsData) return;
    try {
      const updated = await settingsApi.update({
        mobile_preferences: {
          ...(settingsData.mobile_preferences || {}),
          show_manager_zone: !(settingsData.mobile_preferences?.show_manager_zone ?? true),
        },
      } as any);
      setSettingsData(updated);
      showFeedback(t('settings_screen.zone_manager_mise_a_jour'));
    } catch {
      showFeedback(t('settings_screen.impossible_de_mettre_a_jour_la'), 'error');
    }
  }

  async function saveProfileName() {
    const trimmed = profileNameDraft.trim();
    if (!trimmed) {
      showFeedback('Le nom complet ne peut pas être vide.', 'error');
      return;
    }
    setSavingProfileName(true);
    try {
      await profile.updateProfile({ name: trimmed });
      await restoreSession(false).catch(() => null);
      showFeedback('Nom du profil mis à jour.');
    } catch (error: any) {
      showFeedback(error?.message || 'Impossible de mettre à jour votre nom.', 'error');
    } finally {
      setSavingProfileName(false);
    }
  }

  async function saveReminderRules() {
    setSavingReminders(true);
    try {
      const updated = await settingsApi.update({ reminder_rules: reminderRules } as any);
      setSettingsData(updated);
      setReminderRules((updated?.reminder_rules || reminderRules) as ReminderRuleSettings);
      showFeedback('Règles de rappels enregistrées.');
    } catch {
      showFeedback("Impossible d'enregistrer les règles de rappels.", 'error');
    } finally {
      setSavingReminders(false);
    }
  }

  async function handleManualSyncRefresh() {
    if (!isOnline || refreshingSync || syncStatus === 'syncing') return;
    setRefreshingSync(true);
    try {
      if (pendingCount > 0) {
        await processQueue();
      }
      await prefetchData();
      showFeedback('Données actualisées depuis le serveur.');
    } catch {
      showFeedback("Impossible d'actualiser les données pour le moment.", 'error');
    } finally {
      setRefreshingSync(false);
    }
  }

  async function saveNotificationPreferences() {
    try {
      const updated = await settingsApi.update({
        push_notifications: notificationPreferences.push,
        notification_preferences: notificationPreferences,
      } as any);
      setSettingsData(updated);
      setNotificationPreferences({ ...DEFAULT_NOTIFICATION_PREFERENCES, ...(updated?.notification_preferences || {}) });
      showFeedback(t('settings_screen.preferences_de_notification_enregistrees'));
    } catch {
      showFeedback(t('settings_screen.impossible_de_mettre_a_jour_vos'), 'error');
    }
  }

  async function sendTestPush() {
    setTestPushSending(true);
    try {
      const result = await notificationsApi.testPush();
      Alert.alert(t('settings.test_push_title', 'Test push lancé'), result?.message || t('settings.test_push_sent', 'Une notification de test a été envoyée.'));
    } catch (err: any) {
      Alert.alert(t('settings.test_push_error_title', 'Test push impossible'), err?.message || t('settings.test_push_error', "Impossible d'envoyer la notification de test."));
    } finally {
      setTestPushSending(false);
    }
  }

  async function saveNotificationContacts() {
    setSavingContacts('account');
    try {
      const updated = await settingsApi.update({
        notification_contacts: notificationContacts,
      } as any);
      setSettingsData(updated);
      setNotificationContacts({ ...DEFAULT_NOTIFICATION_CONTACTS, ...(updated?.notification_contacts || {}) });
      showFeedback(t('settings_screen.e_mails_de_notification_du_compte'));
    } catch {
      showFeedback(t('settings_screen.impossible_de_mettre_a_jour_les_3'), 'error');
    } finally {
      setSavingContacts(null);
    }
  }

  async function saveStoreNotificationContacts() {
    setSavingContacts('store');
    try {
      const updated = await settingsApi.update({
        store_notification_contacts: storeNotificationContacts,
      } as any);
      setSettingsData(updated);
      setStoreNotificationContacts({ ...DEFAULT_NOTIFICATION_CONTACTS, ...(updated?.store_notification_contacts || {}) });
      showFeedback(t('settings_screen.e_mails_de_notification_de_la'));
    } catch {
      showFeedback(t('settings_screen.impossible_de_mettre_a_jour_les_4'), 'error');
    } finally {
      setSavingContacts(null);
    }
  }

  async function saveOmMerchantCode() {
    const digits = omMerchantCode.replace(/\D/g, '').slice(0, 6);
    if (digits.length > 0 && digits.length !== 6) {
      showFeedback('Le code marchand Orange Money doit contenir exactement 6 chiffres.', 'error');
      return;
    }
    setSavingOmMerchantCode(true);
    try {
      const saved = await orangeMoneyApi.updateMerchantCode(digits || null);
      setOmMerchantCode(saved.merchant_code || '');
      setEcommerceDraft((draft: any) => ({ ...draft, orange_money_merchant_code: saved.merchant_code || '' }));
      setEcommerceSite((site: any) => (site ? { ...site, orange_money_merchant_code: saved.merchant_code || null } : site));
      showFeedback(
        saved.merchant_code
          ? 'Code marchand Orange Money enregistré pour la caisse et la boutique.'
          : 'Code marchand Orange Money supprimé.',
        'success'
      );
    } catch (error: any) {
      showFeedback(error?.message || "Impossible d'enregistrer le code marchand Orange Money.", 'error');
    } finally {
      setSavingOmMerchantCode(false);
    }
  }

  async function saveActiveStoreSettings() {
    if (!currentStore || savingStore) return;
    const saveContext = settingsContext;
    setSavingStore(true);
    try {
      const updatedStore = await storesApi.update(currentStore.store_id, {
        name: storeName.trim(),
        address: storeAddress.trim(),
        receipt_business_name: receiptName,
        receipt_footer: receiptFooter,
        invoice_business_name: invoiceName,
        invoice_business_address: invoiceAddress,
        invoice_label: invoiceLabel,
        invoice_prefix: invoicePrefix,
        invoice_footer: invoiceFooter,
        invoice_payment_terms: invoicePaymentTerms,
        ...invoiceLegalPayload(invoiceLegal),
      });
      if (saveContext !== settingsContextRef.current) return;
      setCurrentStore(updatedStore);
      setStoreName(updatedStore.name || '');
      setStoreAddress(updatedStore.address || '');
      setReceiptName(updatedStore.receipt_business_name || '');
      setReceiptFooter(updatedStore.receipt_footer || '');
      setInvoiceName(updatedStore.invoice_business_name || '');
      setInvoiceAddress(updatedStore.invoice_business_address || '');
      setInvoiceLabel(updatedStore.invoice_label ?? 'Facture');
      setInvoicePrefix(updatedStore.invoice_prefix ?? 'FAC');
      setInvoiceFooter(updatedStore.invoice_footer || '');
      setInvoicePaymentTerms(updatedStore.invoice_payment_terms || '');
      setInvoiceLegal(Object.fromEntries(INVOICE_LEGAL_FIELDS.map((field) => [
        field.key,
        (updatedStore as any)[field.key] ?? (field.kind === 'boolean' ? false : ''),
      ])));
      setSettingsData((prev) => prev ? ({
        ...prev,
        receipt_business_name: updatedStore.receipt_business_name,
        receipt_footer: updatedStore.receipt_footer,
        invoice_business_name: updatedStore.invoice_business_name,
        invoice_business_address: updatedStore.invoice_business_address,
        invoice_label: updatedStore.invoice_label,
        invoice_prefix: updatedStore.invoice_prefix,
        invoice_footer: updatedStore.invoice_footer,
        invoice_payment_terms: updatedStore.invoice_payment_terms,
      }) : prev);
      showFeedback(t('settings_screen.boutique_mise_a_jour'));
    } catch {
      showFeedback(t('settings_screen.impossible_de_mettre_a_jour_la_2'), 'error');
    } finally {
      setSavingStore(false);
    }
  }

  async function saveEcommerceSettings(nextEnabled?: boolean) {
    if (!ecommerceSite || !currentStore || !ecommerceDraft.store_id) {
      showFeedback(t('settings_screen.selectionnez_une_boutique_et_chargez_les'), 'error');
      return;
    }
    const saveContext = settingsContext;
    setEcommerceSaving(true);
    try {
      const updated = await ecommerceApi.updateSite(buildEcommerceSettingsUpdate(ecommerceSite, ecommerceDraft, nextEnabled));
      if (saveContext !== settingsContextRef.current) return;
      setEcommerceSite(updated);
      DeviceEventEmitter.emit('ecommerce:changed');
      setEcommerceDraft(createEcommerceDraft(updated));
      showFeedback(t('settings_screen.reglages_e_commerce_enregistres'), 'success');
    } catch (error: any) {
      // Le serveur explique en clair ce qui manque pour mettre en ligne.
      showFeedback(error?.message || t('settings_screen.impossible_d_enregistrer_les_reglages_e'), 'error');
    } finally {
      setEcommerceSaving(false);
    }
  }

  const ecommerceDirty = !!ecommerceSite && Object.keys(buildEcommerceSettingsUpdate(ecommerceSite, ecommerceDraft)).length > 0;
  const ecommerceContactCount = [ecommerceDraft.contact_email, ecommerceDraft.contact_phone, ecommerceDraft.whatsapp_phone, ecommerceDraft.contact_address]
    .filter((value) => (value || '').trim()).length;
  const ecommerceContactSummary = ecommerceContactCount === 0
    ? t('settings_screen.a_completer')
    : ecommerceContactCount === 4
      ? t('settings_screen.coordonnees_completes')
      : t('settings_screen.contact_count', { count: ecommerceContactCount });
  const ecommerceWallets = ecommerceSite?.mobile_money_available === false ? [] : [
    ecommerceSite?.wave_platform_enabled !== false && (ecommerceDraft.wave_phone || '').trim() ? 'Wave' : '',
    ecommerceSite?.orange_money_platform_enabled !== false && ((ecommerceDraft.orange_money_phone || '').trim() || (ecommerceDraft.orange_money_merchant_code || '').trim()) ? 'Orange Money' : '',
  ].filter(Boolean);
  // Résumé honnête : Stripe seulement si la carte est réellement proposée aux clients.
  const ecommerceStripeAvailable = Boolean(ecommerceSite?.stripe_card_available);
  const ecommercePaymentParts = [
    ...(ecommerceStripeAvailable ? ['Stripe'] : []),
    ...ecommerceWallets,
  ];
  const ecommercePaymentSummary = ecommercePaymentParts.length
    ? `${ecommercePaymentParts.join(', ')}${ecommerceDraft.pay_on_delivery === true ? t('settings_screen.a_la_livraison') : ''}`
    : (ecommerceDraft.payment_instructions || '').trim() ? t('settings_screen.consignes_de_paiement_renseignees') : '';
  const ecommerceFieldLabel = { color: colors.text, fontSize: FontSize.sm, fontWeight: '600' as const, marginTop: Spacing.xs };
  const stripeFirst = ecommerceSite?.stripe_connect_eligible !== false;
  const hasMobileMoney = ecommerceSite?.mobile_money_available !== false;
  const hasPrimaryPaymentTab = stripeFirst || hasMobileMoney;
  const toggleEcommerceStep = (step: EcommerceStepId) => {
    setEcommerceStep((current) => {
      const next = current === step ? null : step;
      if (next !== null) {
        setTimeout(() => scrollRef.current?.scrollTo({ y: 0, animated: false }), 0);
      }
      return next;
    });
  };
  const openAndScrollToEcommerceStep = (step: EcommerceStepId) => {
    setEcommerceStep(step);
    setTimeout(() => scrollRef.current?.scrollTo({ y: 0, animated: false }), 40);
  };

  const ecommercePublicUrl = publicShopUrl(ecommerceSite);
  async function openEcommercePreview() {
    if (!ecommercePublicUrl) return;
    try {
      await Linking.openURL(`${ecommercePublicUrl}?preview=1`);
    } catch {
      showFeedback(t('settings_screen.impossible_d_ouvrir_le_site_pour'), 'error');
    }
  }

  function handleLogout() {
    if (Platform.OS === 'web') {
      if (window.confirm(t('settings.logout_confirm'))) {
        logout();
      }
    } else {
      Alert.alert(
        t('settings.logout'),
        t('settings.logout_confirm'),
        [
          { text: t('common.cancel'), style: 'cancel' },
          { text: t('settings.logout_btn'), style: 'destructive', onPress: () => logout() },
        ]
      );
    }
  }

  const moduleLabels: Record<string, string> = {
    stock_management: t('settings.module_stock'),
    alerts: t('settings.module_alerts'),
    rules: t('settings.module_alert_rules'),
    statistics: t('settings.module_stats'),
    history: t('settings.module_history'),
    export: t('settings.module_export'),
    crm: t('settings.module_crm', 'CRM clients'),
    suppliers: t('settings.module_suppliers', 'Fournisseurs'),
    orders: t('settings.module_orders', 'Commandes'),
    accounting: t('settings.module_accounting', 'Comptabilité'),
    reservations: t('settings.module_reservations', 'Réservations'),
    kitchen: t('settings.module_kitchen', 'Cuisine (KDS)'),
  };

  const supportSettingsSection = (
    <SettingsAccordionSection
      title={t('settings.section_support')}
      description={t('settings.section_support_desc')}
      icon="help-circle-outline"
      accentColor={colors.info}
      expanded={expandedSections.supportGroup}
      onToggle={() => toggleSection('supportGroup')}
      styles={styles}
      colors={colors}
    >
      <SettingsAccordionSection
        title={t('settings.section_assistance')}
        description={t('settings.section_assistance_desc')}
        icon="help-circle-outline"
        accentColor={colors.info}
        expanded={expandedSections.support}
        onToggle={() => toggleSection('support')}
        sectionKey="support"
        styles={styles}
        colors={colors}
        variant="nested"
      >
        <TouchableOpacity style={styles.supportRow} onPress={() => setShowAiModal(true)}>
          <View style={styles.supportIconWrapper}>
            <Ionicons name="sparkles" size={20} color="#fff" />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.settingLabel}>{t('settings.ai_assistant')}</Text>
            <Text style={styles.settingDesc}>{t('settings.ai_assistant_desc')}</Text>
          </View>
          <Ionicons name="chevron-forward" size={20} color={colors.textMuted} />
        </TouchableOpacity>
        <TouchableOpacity style={styles.supportRow} onPress={() => setShowHelpCenter(true)}>
          <View style={[styles.supportIconWrapper, { backgroundColor: colors.info }]}>
            <Ionicons name="book-outline" size={20} color="#fff" />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.settingLabel}>{t('settings.help_center')}</Text>
            <Text style={styles.settingDesc}>{t('settings.help_center_desc')}</Text>
          </View>
          <Ionicons name="chevron-forward" size={20} color={colors.textMuted} />
        </TouchableOpacity>
        <TouchableOpacity style={styles.supportRow} onPress={() => setShowSupportModal(true)}>
          <View style={[styles.supportIconWrapper, { backgroundColor: colors.primary }]}>
            <Ionicons name="chatbubble-ellipses-outline" size={20} color="#fff" />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.settingLabel}>{t('settings.contact_admin')}</Text>
            <Text style={styles.settingDesc}>{t('settings.contact_admin_desc')}</Text>
          </View>
          <Ionicons name="chevron-forward" size={20} color={colors.textMuted} />
        </TouchableOpacity>
        <WhatsAppConsentCard />
      </SettingsAccordionSection>

      <SettingsAccordionSection
        title={t('settings.section_incident')}
        description={t('settings.section_incident_desc')}
        icon="warning-outline"
        accentColor={colors.danger}
        expanded={expandedSections.incident}
        onToggle={() => toggleSection('incident')}
        sectionKey="incident"
        styles={styles}
        colors={colors}
        variant="nested"
      >
        {!showDisputeForm ? (
          <TouchableOpacity onPress={() => setShowDisputeForm(true)} style={styles.supportRow}>
            <View style={[styles.supportIconWrapper, { backgroundColor: colors.danger }]}>
              <Ionicons name="flag-outline" size={20} color="#fff" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.settingLabel}>{t('settings.report_problem')}</Text>
              <Text style={styles.settingDesc}>{t('settings.report_problem_desc')}</Text>
            </View>
            <Ionicons name="chevron-forward" size={20} color={colors.textMuted} />
          </TouchableOpacity>
        ) : (
          <View style={{ gap: 10 }}>
            <Text style={[styles.settingDesc, { marginBottom: 4 }]}>{t('settings.problem_type')} :</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 6 }}>
              <View style={{ flexDirection: 'row', gap: 6 }}>
                {[
                  { id: 'payment', label: t('settings.dispute_payment') },
                  { id: 'product', label: t('settings.dispute_product') },
                  { id: 'service', label: t('settings.dispute_service') },
                  { id: 'delivery', label: t('settings.dispute_delivery') },
                  { id: 'other', label: t('settings.dispute_other') },
                ].map((dt) => (
                  <TouchableOpacity
                    key={dt.id}
                    onPress={() => setDisputeType(dt.id)}
                    style={{
                      paddingHorizontal: 12,
                      paddingVertical: 6,
                      borderRadius: 20,
                      backgroundColor: disputeType === dt.id ? colors.primary + '25' : colors.glass,
                      borderWidth: 1,
                      borderColor: disputeType === dt.id ? colors.primary : colors.divider,
                    }}
                  >
                    <Text style={{ color: disputeType === dt.id ? colors.primary : colors.textSecondary, fontSize: 12, fontWeight: '600' }}>
                      {dt.label.trim()}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            </ScrollView>
            <Text style={{ color: colors.text, fontSize: FontSize.xs, fontWeight: '600' }}>{t('settings.problem_subject')}</Text>
            <TextInput
              value={disputeSubject}
              onChangeText={setDisputeSubject}
              placeholder={t('settings.problem_subject')}
              placeholderTextColor={colors.textMuted}
              style={{
                backgroundColor: colors.glass,
                borderRadius: 10,
                padding: 12,
                color: colors.text,
                borderWidth: 1,
                borderColor: colors.divider,
              }}
            />
            <Text style={{ color: colors.text, fontSize: FontSize.xs, fontWeight: '600' }}>{t('settings.problem_desc_placeholder')}</Text>
            <TextInput
              value={disputeDesc}
              onChangeText={setDisputeDesc}
              placeholder={t('settings.problem_desc_placeholder')}
              placeholderTextColor={colors.textMuted}
              multiline
              numberOfLines={4}
              style={{
                backgroundColor: colors.glass,
                borderRadius: 10,
                padding: 12,
                color: colors.text,
                minHeight: 80,
                borderWidth: 1,
                borderColor: colors.divider,
                textAlignVertical: 'top',
              }}
            />
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <TouchableOpacity
                disabled={submittingDispute}
                onPress={() => setShowDisputeForm(false)}
                style={{
                  flex: 1,
                  padding: 12,
                  borderRadius: 10,
                  backgroundColor: colors.glass,
                  borderWidth: 1,
                  borderColor: colors.divider,
                  alignItems: 'center',
                  opacity: submittingDispute ? 0.6 : 1,
                }}
              >
                <Text style={{ color: colors.textSecondary, fontWeight: '600' }}>{t('common.cancel')}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                disabled={submittingDispute}
                onPress={() => void handleSubmitDispute()}
                style={{
                  flex: 1,
                  flexDirection: 'row',
                  gap: 6,
                  justifyContent: 'center',
                  padding: 12,
                  borderRadius: 10,
                  backgroundColor: colors.danger,
                  alignItems: 'center',
                  opacity: submittingDispute ? 0.6 : 1,
                }}
              >
                {submittingDispute ? <ActivityIndicator size="small" color="#fff" /> : null}
                <Text style={{ color: '#fff', fontWeight: '700' }}>{t('common.send')}</Text>
              </TouchableOpacity>
            </View>
          </View>
        )}
      </SettingsAccordionSection>
    </SettingsAccordionSection>
  );

  if (loading || loadedSettingsContext !== settingsContext) {
    return (
      <LinearGradient colors={[colors.bgDark, colors.bgMid, colors.bgLight]} style={styles.gradient}>
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color={colors.primary} />
        </View>
      </LinearGradient>
    );
  }

  if (loadError && !settingsData) {
    return <LinearGradient colors={[colors.bgDark, colors.bgMid, colors.bgLight]} style={styles.gradient}>
      <View style={[styles.content, { gap: 16 }]}>
        <Text style={{ color: colors.danger }}>{loadError}</Text>
        <TouchableOpacity accessibilityRole="button" style={styles.outlineButton} onPress={() => { setLoading(true); void loadSettings(); }}>
          <Text style={styles.outlineButtonText}>{t('settings_screen.reessayer')}</Text>
        </TouchableOpacity>
      </View>
    </LinearGradient>;
  }

  return (
    <LinearGradient colors={[colors.bgDark, colors.bgMid, colors.bgLight]} style={styles.gradient}>
      <ScrollView ref={scrollRef} style={styles.container} contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + Spacing.xl }]}>
        <View style={{ height: Spacing.sm }} />
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 8,
            marginBottom: Spacing.sm,
            paddingHorizontal: 12,
            borderRadius: BorderRadius.md,
            borderWidth: 1,
            borderColor: colors.divider,
            backgroundColor: colors.glass,
          }}
        >
          <Ionicons name="search-outline" size={18} color={colors.textMuted} />
          <TextInput
            value={settingsSearchQuery}
            onChangeText={setSettingsSearchQuery}
            placeholder="Rechercher un réglage (NFC, imprimante, TVA, balance…)"
            placeholderTextColor={colors.textMuted}
            style={{ flex: 1, paddingVertical: 10, color: colors.text, fontSize: FontSize.sm }}
          />
          {settingsSearchQuery ? (
            <TouchableOpacity onPress={() => setSettingsSearchQuery('')} accessibilityLabel="Effacer la recherche">
              <Ionicons name="close-circle" size={18} color={colors.textMuted} />
            </TouchableOpacity>
          ) : null}
        </View>
        {settingsSearchQuery.trim() ? (() => {
          const q = settingsSearchQuery.trim().toLowerCase();
          const showTapToPayHardware =
            isTapToPayRegion((user as any)?.country_code, user?.currency) &&
            (user as any)?.platform_modules?.tap_to_pay_nfc !== false;
          const quickEntries: { label: string; desc: string; keywords?: string; target: SettingsSectionKey }[] = [
            {
              label: showTapToPayHardware ? 'Matériel de caisse & sans contact' : 'Matériel de caisse',
              desc: showTapToPayHardware
                ? 'Imprimante de tickets, tiroir-caisse, lecteur de codes-barres, balances et paiement sans contact'
                : 'Imprimante de tickets, tiroir-caisse, lecteur de codes-barres et balances',
              keywords: 'caisse materiel imprimante thermique ticket tiroir rj11 balance balances ean-13 lecteur douchette scanner nfc tap to pay sans contact esc/pos',
              target: 'posHardware',
            },
            { label: 'TVA / Fiscalité', desc: 'Activer la TVA, taux (ex. 5,5 %, 18 %), mode TTC ou HT', target: 'tax' },
            { label: 'Tickets & Factures', desc: 'Mentions légales, SIRET, NINEA, RCCM, préfixe, pied de page', target: 'storeDocuments' },
            { label: 'Site e-commerce & domaine', desc: 'Paiement en ligne Stripe, livraison, domaine personnalisé', target: 'storeEcommerce' },
            { label: 'Orange Money (QR)', desc: 'Code marchand à 6 chiffres pour la caisse', target: 'orangeMoneyPos' },
            { label: 'Identité de la boutique', desc: 'Nom et adresse du point de vente', target: 'storeIdentity' },
            { label: 'Notifications & alertes', desc: 'Canaux push/e-mail et destinataires', target: 'notifications' },
            ...(canManageOrganizationSettings ? [{ label: 'Rappels intelligents', desc: 'Seuils inventaire, dettes clients, produits dormants', target: 'reminders' as SettingsSectionKey }] : []),
            { label: 'Sécurité (PIN, Biométrie & Mot de passe)', desc: 'Verrouillage par code PIN, empreinte / Face ID et mot de passe', target: 'security' },
            ...(canManageStoreSettings ? [{ label: 'Connexions IA', desc: 'Autoriser un assistant IA sur cette boutique', target: 'aiConnections' as SettingsSectionKey }] : []),
            { label: 'Profil, langue & thème', desc: 'Nom complet, mode sombre, langue, synchronisation', target: 'profile' },
            { label: 'Abonnement & facturation', desc: 'Plan actif et contact de facturation', target: 'billing' },
          ];
          const matches = quickEntries.filter((entry) =>
            entry.label.toLowerCase().includes(q) ||
            entry.desc.toLowerCase().includes(q) ||
            (entry.keywords ? entry.keywords.toLowerCase().includes(q) : false),
          );
          return (
            <View
              style={{
                marginBottom: Spacing.md,
                borderRadius: BorderRadius.md,
                borderWidth: 1,
                borderColor: colors.divider,
                backgroundColor: colors.glass,
                overflow: 'hidden',
              }}
            >
              {matches.length === 0 ? (
                <Text style={{ padding: 14, color: colors.textMuted, fontSize: FontSize.sm }}>
                  Aucun réglage ne correspond à « {settingsSearchQuery} ».
                </Text>
              ) : (
                matches.map((item) => (
                  <TouchableOpacity
                    key={item.target}
                    onPress={() => {
                      setSettingsSearchQuery('');
                      if (usesGroupedSettings) {
                        const grp = getStarterSettingsGroup(item.target);
                        if (grp) changeStarterSection(grp);
                      } else {
                        const parent = SETTINGS_SECTION_PARENT[item.target];
                        setExpandedSections((prev) => ({
                          ...prev,
                          ...(parent ? { [parent]: true } : {}),
                          [item.target]: true,
                        }));
                      }
                    }}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 10,
                      paddingHorizontal: 14,
                      paddingVertical: 12,
                      borderBottomWidth: 1,
                      borderBottomColor: colors.divider,
                    }}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={{ color: colors.text, fontSize: FontSize.sm, fontWeight: '700' }}>{item.label}</Text>
                      <Text style={{ color: colors.textMuted, fontSize: 11, marginTop: 2 }}>{item.desc}</Text>
                    </View>
                    <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
                  </TouchableOpacity>
                ))
              )}
            </View>
          );
        })() : null}
        {loadError && <View style={{ paddingVertical: 16, gap: 12 }}>
          <Text style={{ color: colors.danger }}>{loadError}</Text>
          <TouchableOpacity accessibilityRole="button" onPress={() => { setLoading(true); void loadSettings(); }} style={styles.outlineButton}>
            <Text style={styles.outlineButtonText}>{t('settings_screen.reessayer')}</Text>
          </TouchableOpacity>
        </View>}
        <StarterSettingsLayout enabled={usesGroupedSettings} managed={usesManagedSettings} activeSection={starterSection} onSectionChange={changeStarterSection} pendingCount={pendingCount} showAcademy={academyAvailable} onOpenAcademy={openStockmanAcademy}>
        {!usesGroupedSettings && academyAvailable && (
          <TouchableOpacity
            accessibilityRole="button"
            onPress={openStockmanAcademy}
            style={[
              styles.supportRow,
              {
                marginBottom: Spacing.md,
                borderRadius: BorderRadius.lg,
                borderWidth: 1,
                borderColor: `${colors.success}55`,
                backgroundColor: `${colors.success}14`,
                paddingHorizontal: Spacing.md,
              },
            ]}
          >
            <View style={[styles.supportIconWrapper, { backgroundColor: colors.success }]}>
              <Ionicons name="school-outline" size={20} color="#fff" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.settingLabel}>Stockman Academy</Text>
              <Text style={styles.settingDesc}>Formation certifiante en ligne (lien web)</Text>
            </View>
            <Ionicons name="open-outline" size={18} color={colors.success} />
          </TouchableOpacity>
        )}
        {isOrgAdmin && (
        <View onLayout={(e) => { ecommerceSectionYRef.current = e.nativeEvent.layout.y; }}>
        <SettingsAccordionSection
          title={t('settings_screen.site_e_commerce')}
          description={ecommerceSite
            ? `${ecommerceSite.enabled ? t('settings_screen.site_online') : t('settings_screen.site_offline')} · ${t('settings_screen.site_sections')}`
            : t('settings_screen.votre_boutique_en_ligne_apparence_coordonnees')}
          icon="globe-outline"
          accentColor={colors.primary}
          expanded={expandedSections.storeEcommerce}
          onToggle={() => toggleSection('storeEcommerce')}
          sectionKey="storeEcommerce"
          styles={styles}
          colors={colors}
        >
          {!currentStore && <View style={{ gap: 12 }}>
            <Text style={styles.settingDesc}>{t('settings_screen.selectionnez_une_boutique_pour_configurer_votre')}</Text>
            <StoreSelector />
          </View>}
          {currentStore && !ecommerceSite && <View style={{ gap: 12 }}>
            {ecommerceLoading
              ? <ActivityIndicator color={colors.primary} />
              : <>
                <Text style={styles.settingDesc}>{t('settings_screen.les_reglages_du_site_ne_sont')}</Text>
                <TouchableOpacity accessibilityRole="button" style={styles.outlineButton} onPress={() => { void loadEcommerceSettings(); }}>
                  <Text style={styles.outlineButtonText}>{t('settings_screen.charger_ma_boutique_en_ligne')}</Text>
                </TouchableOpacity>
              </>}
            <TouchableOpacity accessibilityRole="button" style={styles.supportRow} onPress={() => router.push({ pathname: '/(tabs)/orders', params: { tab: 'web', source: 'ecommerce' } } as any)}>
              <Ionicons name="receipt-outline" size={22} color={colors.primary} />
              <Text style={styles.settingLabel}>{t('settings_screen.commandes_en_ligne')}</Text>
            </TouchableOpacity>
          </View>}
          {currentStore && ecommerceSite && <>
          {ecommerceStep === null && (<>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.md }}>
            <View style={[styles.statusDot, { backgroundColor: ecommerceSite.enabled ? colors.success : colors.textMuted }]} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={[styles.settingLabel, { fontWeight: '700' }]}>
                {ecommerceSite.enabled ? t('settings_screen.votre_site_est_en_ligne') : t('settings_screen.votre_site_est_hors_ligne')}
              </Text>
              <Text selectable style={styles.settingDesc}>{ecommercePublicUrl}</Text>
            </View>
            <Switch
              value={!!ecommerceSite.enabled}
              onValueChange={(value) => {
                const readiness = ecommerceSite.readiness;
                if (value && !ecommerceSite.enabled && readiness && !readiness.ready) {
                  const firstMissing = readiness.items.find((item: any) => !item.done);
                  if (firstMissing) openAndScrollToEcommerceStep(firstMissing.step as EcommerceStepId);
                  showFeedback(`Pas encore prête à vendre : il manque ${readiness.missing.join(', ')}. Complétez la liste ci-dessous, puis mettez en ligne.`, 'error');
                  return;
                }
                saveEcommerceSettings(value);
              }}
              disabled={ecommerceSaving}
              accessibilityLabel={t('settings_screen.mettre_le_site_en_ligne')}
              trackColor={{ false: colors.divider, true: colors.primary + '66' }}
              thumbColor={ecommerceSite.enabled ? colors.primary : colors.textMuted}
            />
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm, marginTop: Spacing.md, marginBottom: Spacing.md }}>
            {!!ecommercePublicUrl && <TouchableOpacity
              accessibilityRole="button"
              style={[styles.outlineButton, { flexGrow: 1, minWidth: 108, minHeight: 44 }]}
              onPress={() => { void openEcommercePreview(); }}
            >
              <Ionicons name="open-outline" size={18} color={colors.primary} />
              <Text style={styles.outlineButtonText} numberOfLines={1}>{t('settings_screen.voir_mon_site')}</Text>
            </TouchableOpacity>}
            {!!ecommercePublicUrl && <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Copier l'adresse du site"
              style={[styles.outlineButton, { flexGrow: 1, minWidth: 96, minHeight: 44 }]}
              onPress={() => { void Clipboard.setStringAsync(ecommercePublicUrl).then(() => showFeedback('Adresse copiée')); }}
            >
              <Ionicons name="copy-outline" size={18} color={colors.primary} />
              <Text style={styles.outlineButtonText} numberOfLines={1}>Copier</Text>
            </TouchableOpacity>}
            <TouchableOpacity
              accessibilityRole="button"
              style={[styles.outlineButton, { flexGrow: 1, minWidth: 108, minHeight: 44 }]}
              onPress={() => router.push({ pathname: '/(tabs)/orders', params: { tab: 'web', source: 'ecommerce' } } as any)}
            >
              <Ionicons name="receipt-outline" size={18} color={colors.primary} />
              <Text style={styles.outlineButtonText} numberOfLines={1}>{t('settings_screen.commandes')}</Text>
            </TouchableOpacity>
          </View>

          {ecommerceSite.readiness && (
            <View style={{ marginBottom: Spacing.md, padding: Spacing.md, gap: Spacing.sm, borderRadius: BorderRadius.md, borderWidth: 1, borderColor: ecommerceSite.readiness.ready ? colors.success + '55' : colors.primary + '40', backgroundColor: colors.glass }}>
              <Text style={[styles.settingLabel, { fontWeight: '800' }]}>
                {ecommerceSite.readiness.ready ? 'Prête à vendre' : 'Boutique prête à vendre'} · {ecommerceSite.readiness.done_count}/{ecommerceSite.readiness.total_count}
              </Text>
              {ecommerceSite.readiness.items.map((item: any) => (
                <View key={item.key} style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.sm }}>
                  <Ionicons name={item.done ? 'checkmark-circle' : 'alert-circle-outline'} size={20} color={item.done ? colors.success : colors.primary} />
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={[styles.settingLabel, { fontWeight: '600' }]}>{item.label}</Text>
                    <Text style={styles.settingDesc}>{item.detail}</Text>
                  </View>
                  {!item.done && (
                    <TouchableOpacity accessibilityRole="button" style={[styles.outlineButton, { minHeight: 40, paddingHorizontal: 12 }]}
                      onPress={() => openAndScrollToEcommerceStep(item.step as EcommerceStepId)}>
                      <Text style={styles.outlineButtonText}>Compléter</Text>
                    </TouchableOpacity>
                  )}
                </View>
              ))}
              {!ecommerceSite.enabled && !ecommerceSite.readiness.ready && (
                <Text style={styles.settingDesc}>La mise en ligne s'ouvrira quand les {ecommerceSite.readiness.total_count} points seront verts. Enregistrez vos modifications pour mettre la liste à jour.</Text>
              )}
            </View>
          )}
          </>)}

          {ecommerceDirty && (
            <View accessibilityRole="alert" style={{ marginBottom: Spacing.md, padding: Spacing.md, gap: Spacing.sm, borderRadius: BorderRadius.md, borderWidth: 1, borderColor: colors.primary + '40', backgroundColor: colors.primary + '12' }}>
              <Text style={[styles.settingLabel, { fontWeight: '600' }]}>{t('settings_screen.vous_avez_des_modifications_non_enregistrees')}</Text>
              <Text style={styles.settingDesc}>Les résumés ci-dessous montrent vos modifications, pas encore l’état en ligne. L’interrupteur en ligne/hors ligne les enregistre aussi.</Text>
              <View style={{ flexDirection: 'row', gap: Spacing.sm }}>
                <TouchableOpacity accessibilityRole="button" style={[styles.outlineButton, { flex: 1, minHeight: 44 }]}
                  onPress={() => setEcommerceDraft(createEcommerceDraft(ecommerceSite))} disabled={ecommerceSaving}>
                  <Text style={styles.outlineButtonText}>{t('settings_screen.annuler')}</Text>
                </TouchableOpacity>
                <TouchableOpacity accessibilityRole="button" style={[styles.outlineButton, { flex: 1, minHeight: 44, backgroundColor: colors.primary, borderColor: colors.primary }]}
                  onPress={() => saveEcommerceSettings()} disabled={ecommerceSaving}>
                  <Text style={[styles.outlineButtonText, { color: '#fff' }]}>{ecommerceSaving ? 'Enregistrement...' : 'Enregistrer'}</Text>
                </TouchableOpacity>
              </View>
            </View>
          )}

          <EcommerceStep
            title={t('settings_screen.produits_affiches')}
            summary={`${ecommerceDraft.show_out_of_stock_products ? t('settings_screen.ruptures_affichees') : t('settings_screen.ruptures_masquees')} · ${ecommerceDraft.show_stock_quantity !== false ? t('settings_screen.stock_affiche') : t('settings_screen.stock_masque')}`}
            icon="pricetags-outline"
            guide={{ todo: "Choisissez ce que vos clients voient.", where: "Page boutique et fiches produits.", impact: "Évite les commandes de produits indisponibles." }}
            open={ecommerceStep === 'products'}
            hidden={ecommerceStep !== null && ecommerceStep !== 'products'}
            onLayout={(e) => { ecommerceStepYRef.current.products = e.nativeEvent.layout.y; }}
            onToggle={() => toggleEcommerceStep('products')}
            styles={styles}
            colors={colors}
          >
            {storeList.length > 1 && <>
              <Text style={ecommerceFieldLabel}>{t('settings_screen.boutique_liee')}</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                {storeList.map((store) => (
                  <TouchableOpacity
                    key={store.store_id}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: ecommerceDraft.store_id === store.store_id }}
                    style={[
                      styles.chip,
                      ecommerceDraft.store_id === store.store_id && { backgroundColor: colors.primary + '20', borderColor: colors.primary },
                    ]}
                    onPress={() => setEcommerceDraft((draft: any) => ({ ...draft, store_id: store.store_id }))}
                  >
                    <Text style={[styles.chipText, ecommerceDraft.store_id === store.store_id && { color: colors.primary }]}>
                      {store.name}
                    </Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            </>}
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.md }}>
              <View style={{ flex: 1 }}>
                <Text style={styles.settingLabel}>{t('settings_screen.afficher_les_produits_en_rupture')}</Text>
                <Text style={styles.settingDesc}>{t('settings_screen.ils_restent_visibles_mais_ne_peuvent')}</Text>
              </View>
              <Switch
                value={!!ecommerceDraft.show_out_of_stock_products}
                onValueChange={(value) => setEcommerceDraft((draft: any) => ({ ...draft, show_out_of_stock_products: value }))}
                disabled={ecommerceSaving}
                accessibilityLabel={t('settings_screen.afficher_les_produits_en_rupture')}
                trackColor={{ false: colors.divider, true: colors.primary + '66' }}
                thumbColor={ecommerceDraft.show_out_of_stock_products ? colors.primary : colors.textMuted}
              />
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.md }}>
              <View style={{ flex: 1 }}>
                <Text style={styles.settingLabel}>{t('settings_screen.afficher_nombre_pieces_stock')}</Text>
                <Text style={styles.settingDesc}>{t('settings_screen.nombre_pieces_stock_description')}</Text>
              </View>
              <Switch
                value={ecommerceDraft.show_stock_quantity !== false}
                onValueChange={(value) => setEcommerceDraft((draft: any) => ({ ...draft, show_stock_quantity: value }))}
                disabled={ecommerceSaving}
                accessibilityLabel={t('settings_screen.afficher_nombre_pieces_stock')}
                trackColor={{ false: colors.divider, true: colors.primary + '66' }}
                thumbColor={ecommerceDraft.show_stock_quantity !== false ? colors.primary : colors.textMuted}
              />
            </View>
          </EcommerceStep>

<EcommerceStep
            title={t('settings_screen.apparence')}
            summary={ecommerceSite.model_name ? t('settings_screen.model_named', { name: ecommerceSite.model_name }) : t('settings_screen.modele_couleurs_textes_et_images')}
            icon="color-palette-outline"
            guide={{ todo: "Personnalisez modèle, couleurs et textes.", where: "Page d'accueil de votre boutique.", impact: "Une boutique claire inspire confiance." }}
            open={ecommerceStep === 'appearance'}
            hidden={ecommerceStep !== null && ecommerceStep !== 'appearance'}
            onLayout={(e) => { ecommerceStepYRef.current.appearance = e.nativeEvent.layout.y; }}
            onToggle={() => toggleEcommerceStep('appearance')}
            styles={styles}
            colors={colors}
          >
            <EcommerceAppearanceEditor
              key={`${ecommerceSite.slug}:${settingsContext}`}
              styles={styles}
              onPublished={() => {
                ecommerceApi.getSite()
                  .then((updated) => {
                    if (settingsContextRef.current !== settingsContext) return;
                    setEcommerceSite(updated);
                    DeviceEventEmitter.emit('ecommerce:changed');
                  })
                  .catch(() => undefined);
              }}
            />
          </EcommerceStep>

<EcommerceStep
            title={t('settings_screen.coordonnees')}
            summary={ecommerceContactSummary}
            incomplete={ecommerceContactCount === 0}
            icon="call-outline"
            guide={{ todo: "Ajoutez e-mail, téléphone et adresse.", where: "Pied de page et page contact.", impact: "Vos clients peuvent vous joindre." }}
            open={ecommerceStep === 'contact'}
            hidden={ecommerceStep !== null && ecommerceStep !== 'contact'}
            onLayout={(e) => { ecommerceStepYRef.current.contact = e.nativeEvent.layout.y; }}
            onToggle={() => toggleEcommerceStep('contact')}
            styles={styles}
            colors={colors}
          >
            <Text style={ecommerceFieldLabel}>{t('settings_screen.e_mail')}</Text>
            <TextInput
              style={styles.input}
              value={ecommerceDraft.contact_email || ''}
              onChangeText={(value) => setEcommerceDraft((draft: any) => ({ ...draft, contact_email: value }))}
              placeholder={t('settings_screen.contact_maboutique_com')}
              placeholderTextColor={colors.textMuted}
              keyboardType="email-address"
              autoCapitalize="none"
              accessibilityLabel={t('settings_screen.e_mail_de_contact')}
            />
            <Text style={ecommerceFieldLabel}>{t('settings_screen.telephone')}</Text>
            <TextInput
              style={styles.input}
              value={ecommerceDraft.contact_phone || ''}
              onChangeText={(value) => setEcommerceDraft((draft: any) => ({ ...draft, contact_phone: value }))}
              placeholder={t('settings_screen.numero_affiche_sur_le_site')}
              placeholderTextColor={colors.textMuted}
              keyboardType="phone-pad"
              accessibilityLabel={t('settings_screen.telephone_de_contact')}
            />
            <Text style={ecommerceFieldLabel}>{t('settings_screen.whatsapp')}</Text>
            <TextInput
              style={styles.input}
              value={ecommerceDraft.whatsapp_phone || ''}
              onChangeText={(value) => setEcommerceDraft((draft: any) => ({ ...draft, whatsapp_phone: value }))}
              placeholder={t('settings_screen.numero_du_bouton_whatsapp')}
              placeholderTextColor={colors.textMuted}
              keyboardType="phone-pad"
              accessibilityLabel={t('settings_screen.numero_whatsapp')}
            />
            <Text style={ecommerceFieldLabel}>{t('settings_screen.adresse')}</Text>
            <TextInput
              style={styles.input}
              value={ecommerceDraft.contact_address || ''}
              onChangeText={(value) => setEcommerceDraft((draft: any) => ({ ...draft, contact_address: value }))}
              placeholder={t('settings_screen.adresse_affichee_sur_le_site')}
              placeholderTextColor={colors.textMuted}
              accessibilityLabel={t('settings_screen.adresse_de_contact')}
            />
          </EcommerceStep>

<EcommerceStep
            title={t('settings_screen.livraison')}
            summary={boxtalReady || ecommerceSite?.boxtal_delivery ? t('boxtal_settings.state_active') : (ecommerceDraft.delivery_info || '').trim() ? t('settings_screen.consignes_renseignees') : t('settings_screen.consignes_a_completer')}
            incomplete={!boxtalReady && !ecommerceSite?.boxtal_delivery && !(ecommerceDraft.delivery_info || '').trim()}
            icon="bicycle-outline"
            guide={{ todo: "Indiquez zones, délais et frais.", where: "Panier et commande.", impact: "Moins de questions et d'abandons." }}
            open={ecommerceStep === 'delivery'}
            hidden={ecommerceStep !== null && ecommerceStep !== 'delivery'}
            onLayout={(e) => { ecommerceStepYRef.current.delivery = e.nativeEvent.layout.y; }}
            onToggle={() => toggleEcommerceStep('delivery')}
            styles={styles}
            colors={colors}
          >
            <Text style={ecommerceFieldLabel}>{t('settings_screen.consignes_de_livraison')}</Text>
            <TextInput
              style={[styles.input, styles.textArea]}
              value={ecommerceDraft.delivery_info || ''}
              onChangeText={(value) => setEcommerceDraft((draft: any) => ({ ...draft, delivery_info: value }))}
              placeholder={t('settings_screen.zones_desservies_retrait_delais_et_frais')}
              placeholderTextColor={colors.textMuted}
              multiline
              accessibilityLabel={t('settings_screen.consignes_de_livraison')}
            />
            <DenkmaSettingsCard canEdit={canManageStoreSettings} styles={styles} onFeedback={showFeedback} />
            <BoxtalSettingsCard canEdit={canManageStoreSettings} styles={styles} onFeedback={showFeedback} onStatusChange={(status) => setBoxtalReady(Boolean(status?.connected && status.enabled && status.setup_complete))} />
            <ShippingPromotionsCard canEdit={canManageStoreSettings} styles={styles} onFeedback={showFeedback} section="shipping" />
          </EcommerceStep>

<EcommerceStep
            title="Promotions"
            summary="Codes promo et remises automatiques"
            icon="pricetag-outline"
            guide={{ todo: "Créez un code ou une remise.", where: "Panier et commande du client.", impact: "Donne une raison d'acheter maintenant." }}
            open={ecommerceStep === 'promotions'}
            hidden={ecommerceStep !== null && ecommerceStep !== 'promotions'}
            onLayout={(e) => { ecommerceStepYRef.current.promotions = e.nativeEvent.layout.y; }}
            onToggle={() => toggleEcommerceStep('promotions')}
            styles={styles}
            colors={colors}
          >
            <ShippingPromotionsCard canEdit={canManageStoreSettings} styles={styles} onFeedback={showFeedback} section="promotions" />
          </EcommerceStep>

<EcommerceStep
            title={t('settings_screen.paiement')}
            summary={ecommercePaymentSummary || t('settings_screen.a_completer')}
            incomplete={!ecommercePaymentSummary}
            icon="wallet-outline"
            guide={{ todo: "Activez les moyens que vous acceptez.", where: "Étape de paiement de la commande.", impact: "Vos clients paient sans vous appeler." }}
            open={ecommerceStep === 'payment'}
            hidden={ecommerceStep !== null && ecommerceStep !== 'payment'}
            onLayout={(e) => { ecommerceStepYRef.current.payment = e.nativeEvent.layout.y; }}
            onToggle={() => toggleEcommerceStep('payment')}
            styles={styles}
            colors={colors}
          >
            {hasPrimaryPaymentTab && (
              <View
                accessibilityRole="tablist"
                style={{ flexDirection: 'row', gap: 6, padding: 4, borderRadius: BorderRadius.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.glass }}
              >
                <TouchableOpacity
                  accessibilityRole="tab"
                  accessibilityState={{ selected: ecommercePaymentTab === 'online' }}
                  onPress={() => setEcommercePaymentTab('online')}
                  style={{
                    flex: 1,
                    minHeight: 38,
                    borderRadius: BorderRadius.sm,
                    alignItems: 'center',
                    justifyContent: 'center',
                    paddingHorizontal: 10,
                    backgroundColor: ecommercePaymentTab === 'online' ? colors.primary : 'transparent',
                  }}
                >
                  <Text numberOfLines={1} style={{ fontSize: FontSize.xs, fontWeight: '700', color: ecommercePaymentTab === 'online' ? '#fff' : colors.text }}>
                    {stripeFirst ? t('ecommerce_payment.tab_stripe') : t('ecommerce_payment.tab_mobile_money')}
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  accessibilityRole="tab"
                  accessibilityState={{ selected: ecommercePaymentTab === 'offline' }}
                  onPress={() => setEcommercePaymentTab('offline')}
                  style={{
                    flex: 1,
                    minHeight: 38,
                    borderRadius: BorderRadius.sm,
                    alignItems: 'center',
                    justifyContent: 'center',
                    paddingHorizontal: 10,
                    backgroundColor: ecommercePaymentTab === 'offline' ? colors.primary : 'transparent',
                  }}
                >
                  <Text numberOfLines={1} style={{ fontSize: FontSize.xs, fontWeight: '700', color: ecommercePaymentTab === 'offline' ? '#fff' : colors.text }}>
                    {t('ecommerce_payment.tab_offline')}
                  </Text>
                </TouchableOpacity>
              </View>
            )}
            {stripeFirst && (
              <View style={ecommercePaymentTab === 'online' ? undefined : { display: 'none' }}>
                <StripeConnectCard
                  initialStripeFees={ecommerceSite?.stripe_fees}
                  canEdit={canManageStoreSettings}
                  styles={styles}
                  onFeedback={showFeedback}
                />
              </View>
            )}
            {hasMobileMoney && (
              <View style={ecommercePaymentTab === 'online' ? undefined : { display: 'none' }}>
                <EcommercePaymentCard mode="wallets" draft={ecommerceDraft} mobileMoneyAvailable={ecommerceSite?.mobile_money_available} wavePlatformEnabled={ecommerceSite?.wave_platform_enabled} orangeMoneyPlatformEnabled={ecommerceSite?.orange_money_platform_enabled} canEdit={canManageStoreSettings} styles={styles} onChange={(patch) => setEcommerceDraft((draft: any) => ({ ...draft, ...patch }))} />
              </View>
            )}
            <View style={!hasPrimaryPaymentTab || ecommercePaymentTab === 'offline' ? undefined : { display: 'none' }}>
              <EcommercePaymentCard mode="options" draft={ecommerceDraft} mobileMoneyAvailable={ecommerceSite?.mobile_money_available} wavePlatformEnabled={ecommerceSite?.wave_platform_enabled} orangeMoneyPlatformEnabled={ecommerceSite?.orange_money_platform_enabled} canEdit={canManageStoreSettings} styles={styles} onChange={(patch) => setEcommerceDraft((draft: any) => ({ ...draft, ...patch }))} />
            </View>
          </EcommerceStep>

<EcommerceStep
            title={t('settings_screen.nom_de_domaine')}
            summary={ecommerceSite.custom_domain ? `${ecommerceSite.custom_domain}${ecommerceSite.domain_status === 'verified' ? '' : ' · en attente d’activation'}` : 'Adresse Stockman'}
            icon="link-outline"
            guide={{ todo: "Gardez votre adresse Stockman gratuite ou connectez votre propre nom de domaine.", where: "en haut de votre boutique en ligne et dans les liens partagés.", impact: "Votre marque, facile à retenir." }}
            open={ecommerceStep === 'domain'}
            hidden={ecommerceStep !== null && ecommerceStep !== 'domain'}
            onLayout={(e) => { ecommerceStepYRef.current.domain = e.nativeEvent.layout.y; }}
            onToggle={() => toggleEcommerceStep('domain')}
            styles={styles}
            colors={colors}
          >
            <EcommerceDomainCard
              site={ecommerceSite}
              canEdit={canManageStoreSettings}
              styles={styles}
              onSiteChange={handleDomainChange}
              onFeedback={showFeedback}
              onOpenAppearance={() => setEcommerceStep('appearance')}
            />
          </EcommerceStep>

<EcommerceStep
            title={t('collections_policies.step_title')}
            summary="Optionnel · à créer si utile"
            icon="albums-outline"
            guide={{ todo: "Regroupez vos produits ; écrivez vos conditions.", where: "Menu, pages collections, pied de page.", impact: "Navigation claire, règles visibles avant la commande." }}
            open={ecommerceStep === 'collections-policies'}
            hidden={ecommerceStep !== null && ecommerceStep !== 'collections-policies'}
            onLayout={(e) => { ecommerceStepYRef.current['collections-policies'] = e.nativeEvent.layout.y; }}
            onToggle={() => toggleEcommerceStep('collections-policies')}
            styles={styles}
            colors={colors}
          >
            <CollectionsPoliciesCard canEdit={canManageStoreSettings} styles={styles} onFeedback={showFeedback} />
          </EcommerceStep>

<EcommerceStep
            title="Comptes clients et avis"
            summary="Comptes et avis à régler"
            icon="people-outline"
            guide={{ todo: "Activez les comptes ; modérez les avis.", where: "Compte client et fiches produits.", impact: "Fidélité et confiance, avis sous votre contrôle." }}
            open={ecommerceStep === 'customer-accounts'}
            hidden={ecommerceStep !== null && ecommerceStep !== 'customer-accounts'}
            onLayout={(e) => { ecommerceStepYRef.current['customer-accounts'] = e.nativeEvent.layout.y; }}
            onToggle={() => toggleEcommerceStep('customer-accounts')}
            styles={styles}
            colors={colors}
          >
            <CustomerAccountsCard canEdit={canManageStoreSettings} onFeedback={showFeedback} />
          </EcommerceStep>

<EcommerceStep
            title={t('settings_screen.referencement_google')}
            summary={(ecommerceDraft.seo_title || '').trim() || (ecommerceDraft.seo_description || '').trim() ? 'Personnalisé' : 'Automatique · rien à faire'}
            icon="search-outline"
            guide={{ todo: "Laissez en automatique ou personnalisez.", where: "Google et aperçus WhatsApp/Facebook.", impact: "Votre boutique est plus facile à trouver." }}
            open={ecommerceStep === 'seo'}
            hidden={ecommerceStep !== null && ecommerceStep !== 'seo'}
            onLayout={(e) => { ecommerceStepYRef.current.seo = e.nativeEvent.layout.y; }}
            onToggle={() => toggleEcommerceStep('seo')}
            styles={styles}
            colors={colors}
          >
            <Text style={styles.settingDesc}>Vide = automatique depuis votre boutique. Remplissez seulement pour personnaliser.</Text>
            <Text style={ecommerceFieldLabel}>{t('settings_screen.seo_titre')} · {(ecommerceDraft.seo_title || '').trim() ? `${(ecommerceDraft.seo_title || '').length}/120` : 'Automatique'}</Text>
            <TextInput
              style={styles.input}
              value={ecommerceDraft.seo_title || ''}
              maxLength={120}
              onChangeText={(value) => setEcommerceDraft((draft: any) => ({ ...draft, seo_title: value }))}
              placeholder={ecommerceSite.site_name || ecommerceSite.store_name || t('settings_screen.seo_titre_placeholder')}
              placeholderTextColor={colors.textMuted}
              accessibilityLabel={t('settings_screen.seo_titre')}
            />
            <Text style={ecommerceFieldLabel}>{t('settings_screen.seo_description')} · {(ecommerceDraft.seo_description || '').trim() ? `${(ecommerceDraft.seo_description || '').length}/320` : 'Automatique'}</Text>
            <TextInput
              style={[styles.input, { minHeight: 76, textAlignVertical: 'top' }]}
              value={ecommerceDraft.seo_description || ''}
              maxLength={320}
              multiline
              onChangeText={(value) => setEcommerceDraft((draft: any) => ({ ...draft, seo_description: value }))}
              placeholder={t('settings_screen.seo_description_placeholder')}
              placeholderTextColor={colors.textMuted}
              accessibilityLabel={t('settings_screen.seo_description')}
            />
            <Text style={ecommerceFieldLabel}>Aperçu dans Google</Text>
            <View style={{ borderRadius: 14, borderWidth: 1, borderColor: colors.border, backgroundColor: '#ffffff', padding: 14, gap: 4 }}>
              <Text numberOfLines={1} style={{ color: '#64748b', fontSize: 12 }}>{ecommercePublicUrl}</Text>
              <Text numberOfLines={1} style={{ color: '#1a0dab', fontSize: 16, fontWeight: '500' }}>{(ecommerceDraft.seo_title || '').trim() || ecommerceSite.site_name || ecommerceSite.store_name || t('settings_screen.seo_titre_placeholder')}</Text>
              <Text numberOfLines={2} style={{ color: '#475569', fontSize: 13, lineHeight: 18 }}>{(ecommerceDraft.seo_description || '').trim() || ecommerceSite.welcome_message || t('settings_screen.seo_description_placeholder')}</Text>
            </View>
          </EcommerceStep>

<EcommerceStep
            title="Marketing & suivi"
            summary="Optionnel · vos comptes publicitaires"
            icon="megaphone-outline"
            open={ecommerceStep === 'marketing'}
            hidden={ecommerceStep !== null && ecommerceStep !== 'marketing'}
            onLayout={(e) => { ecommerceStepYRef.current.marketing = e.nativeEvent.layout.y; }}
            onToggle={() => toggleEcommerceStep('marketing')}
            styles={styles}
            colors={colors}
          >
            <MarketingSettingsCard canEdit={canManageStoreSettings} onFeedback={showFeedback} />
          </EcommerceStep>

          {ecommerceDirty && (
            <View accessibilityRole="alert" style={{ marginTop: Spacing.md, padding: Spacing.md, gap: Spacing.sm, borderRadius: BorderRadius.md, borderWidth: 1, borderColor: colors.primary + '40', backgroundColor: colors.primary + '12' }}>
              <Text style={[styles.settingLabel, { fontWeight: '600' }]}>{t('settings_screen.vous_avez_des_modifications_non_enregistrees')}</Text>
              <View style={{ flexDirection: 'row', gap: Spacing.sm }}>
                <TouchableOpacity
                  accessibilityRole="button"
                  style={[styles.outlineButton, { flex: 1, minHeight: 44 }]}
                  onPress={() => setEcommerceDraft(createEcommerceDraft(ecommerceSite))}
                  disabled={ecommerceSaving}
                >
                  <Text style={styles.outlineButtonText}>{t('settings_screen.annuler')}</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  accessibilityRole="button"
                  style={[styles.outlineButton, { flex: 1, minHeight: 44, backgroundColor: colors.primary, borderColor: colors.primary }]}
                  onPress={() => saveEcommerceSettings()}
                  disabled={ecommerceSaving}
                >
                  <Ionicons name="save-outline" size={18} color="#fff" />
                  <Text style={[styles.outlineButtonText, { color: '#fff' }]}>
                    {ecommerceSaving ? 'Enregistrement...' : 'Enregistrer'}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          )}
          </>}
        </SettingsAccordionSection>
        </View>
        )}

        <SettingsSlot sectionKey="identity">
        <View style={styles.card}>
          <View style={styles.userSection}>
            <View style={styles.avatar}>
              <Text style={styles.avatarText}>
                {user?.name?.charAt(0).toUpperCase() ?? 'U'}
              </Text>
            </View>
            <View style={styles.userInfo}>
              <Text style={styles.userName}>{user?.name}</Text>
              <Text style={styles.userEmail}>{user?.email}</Text>
              <TouchableOpacity onPress={() => setShowPasswordModal(true)}>
                <Text style={{ color: colors.primary, fontSize: 12, marginTop: 4, fontWeight: '600' }}>
                  {user?.auth_type !== 'email' && !user?.password_set
                    ? t('settings.set_password', 'Définir un mot de passe')
                    : t('settings.change_password')}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
        </SettingsSlot>

        {supportSettingsSection}

        <SettingsAccordionSection
          title={t('settings.section_account')}
          description={t('settings.section_account_desc')}
          icon="settings-outline"
          accentColor={colors.primary}
          expanded={expandedSections.accountAppGroup}
          onToggle={() => toggleSection('accountAppGroup')}
          styles={styles}
          colors={colors}
        >
        {canManageBillingSettings && (
        <SettingsAccordionSection
          title={t('settings.section_subscription')}
          description={t('settings.section_subscription_desc')}
          icon="card-outline"
          accentColor={colors.warning}
          expanded={expandedSections.billing}
          onToggle={() => toggleSection('billing')}
          sectionKey="billing"
          styles={styles}
          colors={colors}
          variant="nested"
        >
          <SubscriptionPlans key={user?.user_id} embedded />
          <TouchableOpacity accessibilityRole="button" accessibilityState={{ expanded: showBillingOptions }} style={styles.supportRow} onPress={() => setShowBillingOptions((value) => !value)}>
            <Text style={[styles.settingLabel, { flex: 1 }]}>{t('settings.billing_details')}</Text>
            <Ionicons name={showBillingOptions ? 'chevron-up' : 'chevron-down'} size={20} color={colors.textMuted} />
          </TouchableOpacity>
          {showBillingOptions && <>
          <View style={[styles.settingRow, { alignItems: 'flex-start', flexDirection: 'column', gap: Spacing.sm, borderBottomWidth: 0, marginTop: Spacing.md }]}>
            <Text style={styles.settingLabel}>{t('settings.billing_contact')}</Text>
            <Text style={styles.settingDesc}>{t('settings.billing_contact_desc')}</Text>
            <Text style={{ color: colors.text, fontSize: FontSize.xs, fontWeight: '600', marginTop: 4 }}>{t('settings.billing_name_placeholder')}</Text>
            <TextInput
              style={styles.input}
              value={billingContactName}
              onChangeText={setBillingContactName}
              placeholder={t('settings.billing_name_placeholder')}
              placeholderTextColor={colors.textMuted}
            />
            <Text style={{ color: colors.text, fontSize: FontSize.xs, fontWeight: '600', marginTop: 4 }}>E-mail de facturation</Text>
            <TextInput
              style={styles.input}
              value={billingContactEmail}
              onChangeText={setBillingContactEmail}
              placeholder={t('settings_screen.email_entreprise_com')}
              keyboardType="email-address"
              autoCapitalize="none"
              placeholderTextColor={colors.textMuted}
            />
            <TouchableOpacity
              disabled={savingBilling}
              style={[
                styles.syncButton,
                {
                  backgroundColor: colors.primary + '15',
                  borderColor: colors.primary + '30',
                  alignSelf: 'stretch',
                  opacity: savingBilling ? 0.6 : 1,
                },
              ]}
              onPress={async () => {
                const trimmedEmail = billingContactEmail.trim();
                if (trimmedEmail && !EMAIL_REGEX.test(trimmedEmail)) {
                  showFeedback('Veuillez saisir une adresse e-mail de facturation valide.', 'error');
                  return;
                }
                setSavingBilling(true);
                try {
                  const updated = await settingsApi.update({
                    billing_contact_name: billingContactName.trim(),
                    billing_contact_email: trimmedEmail,
                  } as any);
                  setSettingsData(updated);
                  setBillingContactName(updated?.billing_contact_name || '');
                  setBillingContactEmail(updated?.billing_contact_email || '');
                  showFeedback(t('settings.billing_contact_saved'));
                } catch {
                  showFeedback(t('settings.billing_contact_save_error'), 'error');
                } finally {
                  setSavingBilling(false);
                }
              }}
            >
              {savingBilling ? <ActivityIndicator size="small" color={colors.primary} /> : <Ionicons name="save-outline" size={18} color={colors.primary} />}
              <Text style={{ color: colors.primary, fontSize: FontSize.sm, fontWeight: '600' }}>
                {savingBilling ? 'Enregistrement…' : t('settings.save_billing_contact')}
              </Text>
            </TouchableOpacity>
          </View>
          </>}
        </SettingsAccordionSection>
        )}
        <SettingsAccordionSection
          title={t('settings.section_profile')}
          description={t('settings.section_profile_desc')}
          icon="person-outline"
          accentColor={colors.primary}
          expanded={expandedSections.profile}
          onToggle={() => toggleSection('profile')}
          sectionKey="profile"
          styles={styles}
          colors={colors}
          variant="nested"
        >

          <View style={[styles.settingRow, { alignItems: 'flex-start', flexDirection: 'column', gap: Spacing.sm }]}>
            <Text style={{ color: colors.text, fontSize: FontSize.xs, fontWeight: '600' }}>Nom complet</Text>
            <TextInput
              style={styles.input}
              value={profileNameDraft}
              onChangeText={setProfileNameDraft}
              placeholder="Votre nom complet"
              placeholderTextColor={colors.textMuted}
            />
            <TouchableOpacity
              disabled={savingProfileName || !profileNameDraft.trim()}
              style={[
                styles.syncButton,
                {
                  backgroundColor: colors.primary + '15',
                  borderColor: colors.primary + '30',
                  alignSelf: 'stretch',
                  opacity: savingProfileName || !profileNameDraft.trim() ? 0.55 : 1,
                },
              ]}
              onPress={() => void saveProfileName()}
            >
              {savingProfileName ? <ActivityIndicator size="small" color={colors.primary} /> : <Ionicons name="save-outline" size={18} color={colors.primary} />}
              <Text style={{ color: colors.primary, fontSize: FontSize.sm, fontWeight: '600' }}>
                {savingProfileName ? 'Enregistrement…' : 'Enregistrer le nom'}
              </Text>
            </TouchableOpacity>
          </View>

          <View style={styles.settingRow}>
            <View style={styles.settingInfo}>
              <Text style={styles.settingLabel}>{t('settings.dark_mode')}</Text>
              <Text style={styles.settingDesc}>{t('settings.dark_mode_desc')}</Text>
            </View>
            <Switch
              value={isDark}
              onValueChange={(val) => setTheme(val ? 'dark' : 'light')}
              trackColor={{ false: colors.divider, true: colors.primary + '60' }}
              thumbColor={isDark ? colors.primary : colors.textMuted}
            />
          </View>

          <SettingsSlot sectionKey="notificationsToggle" hidden={usesGroupedSettings}>
          <View style={styles.settingRow}>
            <View style={styles.settingInfo}>
              <Text style={styles.settingLabel}>{t('settings.notifications')}</Text>
              <Text style={styles.settingDesc}>{t('settings.notifications_desc')}</Text>
            </View>
            <Switch
              value={settingsData?.push_notifications ?? true}
              onValueChange={toggleNotifications}
              trackColor={{ false: colors.divider, true: colors.primary + '60' }}
              thumbColor={settingsData?.push_notifications ? colors.primary : colors.textMuted}
            />
          </View>
          </SettingsSlot>

          <TouchableOpacity
            style={[styles.settingRow, { borderBottomWidth: 0 }]}
            onPress={() => setShowLanguageModal(true)}
          >
            <View style={styles.settingInfo}>
              <Text style={styles.settingLabel}>{t('settings.language')}</Text>
              <Text style={styles.settingDesc}>
                {LANGUAGE_LABELS[i18n.language.split('-')[0]] || i18n.language.toUpperCase()}
              </Text>
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Ionicons name="language-outline" size={20} color={colors.primary} />
              <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
            </View>
          </TouchableOpacity>

        </SettingsAccordionSection>

        <SettingsAccordionSection
          title={t('settings.section_sync')}
          description={t('settings.section_sync_desc')}
          icon="sync-outline"
          accentColor={colors.info}
          expanded={expandedSections.sync}
          onToggle={() => toggleSection('sync')}
          sectionKey="sync"
          styles={styles}
          colors={colors}
          variant="nested"
        >
          <View style={styles.settingRow}>
            <View style={styles.settingInfo}>
              <Text style={styles.settingLabel}>{t('settings.connection_status')}</Text>
              <Text style={styles.settingDesc}>
                {isOnline ? t('settings.online') : t('settings.offline')}
              </Text>
            </View>
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 6,
                paddingHorizontal: 10,
                paddingVertical: 4,
                borderRadius: BorderRadius.full,
                backgroundColor: (isOnline ? colors.success : colors.danger) + '1A',
                borderWidth: 1,
                borderColor: (isOnline ? colors.success : colors.danger) + '44',
              }}
            >
              <View style={[styles.statusDot, { width: 8, height: 8, borderRadius: 4, backgroundColor: isOnline ? colors.success : colors.danger }]} />
              <Text style={{ color: isOnline ? colors.success : colors.danger, fontSize: 11, fontWeight: '700' }}>
                {isOnline ? t('settings.online') : t('settings.offline')}
              </Text>
            </View>
          </View>
          <View style={styles.settingRow}>
            <View style={styles.settingInfo}>
              <Text style={styles.settingLabel}>{t('settings.last_sync')}</Text>
              <Text style={styles.settingDesc}>{lastSyncLabel}</Text>
            </View>
          </View>
          {pendingCount > 0 && (
            <View style={styles.settingRow}>
              <View style={styles.settingInfo}>
                <Text style={styles.settingLabel}>{t('settings.pending_actions')}</Text>
                <Text style={styles.settingDesc}>
                  {pendingCount === 1 ? t('settings.pending_actions_desc', { count: pendingCount }) : t('settings.pending_actions_desc_plural', { count: pendingCount })}
                </Text>
              </View>
              <View style={[styles.pendingBadge, { backgroundColor: colors.warning + '20' }]}>
                <Text style={{ color: colors.warning, fontSize: FontSize.sm, fontWeight: '700' }}>{pendingCount}</Text>
              </View>
            </View>
          )}
          <View style={{ flexDirection: 'row', gap: Spacing.sm, marginTop: Spacing.sm }}>
            <TouchableOpacity
              style={[
                styles.syncButton,
                {
                  backgroundColor: (pendingCount > 0 ? colors.success : colors.primary) + '15',
                  borderColor: (pendingCount > 0 ? colors.success : colors.primary) + '35',
                  opacity: !isOnline || refreshingSync || syncStatus === 'syncing' ? 0.55 : 1,
                },
              ]}
              onPress={() => void handleManualSyncRefresh()}
              disabled={!isOnline || refreshingSync || syncStatus === 'syncing'}
            >
              {refreshingSync || syncStatus === 'syncing' ? (
                <ActivityIndicator size="small" color={pendingCount > 0 ? colors.success : colors.primary} />
              ) : (
                <Ionicons name="refresh-outline" size={18} color={pendingCount > 0 ? colors.success : colors.primary} />
              )}
              <Text style={{ color: pendingCount > 0 ? colors.success : colors.primary, fontSize: FontSize.sm, fontWeight: '600' }}>
                {refreshingSync || syncStatus === 'syncing'
                  ? t('settings.syncing')
                  : pendingCount > 0
                    ? t('settings.sync_now')
                    : 'Actualiser les données'}
              </Text>
            </TouchableOpacity>
          </View>
        </SettingsAccordionSection>

        </SettingsAccordionSection>

        {canViewOrganizationGroup && (
        <SettingsAccordionSection
          title={t('settings.section_org')}
          description={t('settings.section_org_desc')}
          icon="business-outline"
          accentColor={colors.success}
          expanded={expandedSections.organizationGroup}
          onToggle={() => toggleSection('organizationGroup')}
          styles={styles}
          colors={colors}
        >

        {/* Modules */}
        {canManageOrganizationSettings && (
        <SettingsAccordionSection
          title={t(usesManagedSettings ? 'settings.organization_modules' : 'settings.section_modules')}
          description={t('settings.section_modules_desc')}
          icon="grid-outline"
          accentColor={colors.success}
          expanded={expandedSections.organization}
          onToggle={() => toggleSection('organization')}
          sectionKey="organization"
          styles={styles}
          colors={colors}
          variant="nested"
        >
          <Text style={styles.subsectionTitle}>{t('settings.modules')}</Text>
          {settingsData && Object.entries(settingsData.modules).filter(([key]) => canShowModule(key)).map(([key, enabled]) => (
            <View key={key} style={[styles.settingRow, { gap: Spacing.sm }]}>
              <View style={{ flex: 1 }}>
                <Text style={styles.settingLabel}>{moduleLabels[key] ?? key}</Text>
                {MODULE_DESCRIPTIONS[key] ? (
                  <Text style={styles.settingDesc}>{MODULE_DESCRIPTIONS[key]}</Text>
                ) : null}
              </View>
              <Switch
                value={enabled}
                onValueChange={() => toggleModule(key)}
                trackColor={{ false: colors.divider, true: colors.primary + '60' }}
                thumbColor={enabled ? colors.primary : colors.textMuted}
              />
            </View>
          ))}
        </SettingsAccordionSection>
        )}

        {canManageOrganizationSettings && (
        <SettingsAccordionSection
          title={t('settings.reminders', 'Règles des rappels')}
          description={t('settings.reminders_desc', 'Personnalisez les seuils et activez ou désactivez chaque rappel intelligent.')}
          icon="notifications-circle-outline"
          accentColor={colors.warning}
          expanded={expandedSections.reminders}
          onToggle={() => toggleSection('reminders')}
          sectionKey="reminders"
          styles={styles}
          colors={colors}
          variant="nested"
        >
          <ReminderRulesSettings
            rules={reminderRules}
            onUpdate={setReminderRules}
          />
          <TouchableOpacity
            disabled={savingReminders}
            style={[
              styles.syncButton,
              {
                backgroundColor: colors.primary + '15',
                borderColor: colors.primary + '30',
                alignSelf: 'stretch',
                marginTop: Spacing.md,
                opacity: savingReminders ? 0.6 : 1,
              },
            ]}
            onPress={() => void saveReminderRules()}
          >
            {savingReminders ? <ActivityIndicator size="small" color={colors.primary} /> : <Ionicons name="save-outline" size={18} color={colors.primary} />}
            <Text style={{ color: colors.primary, fontSize: FontSize.sm, fontWeight: '600' }}>
              {savingReminders ? 'Enregistrement…' : 'Enregistrer les rappels'}
            </Text>
          </TouchableOpacity>
        </SettingsAccordionSection>
        )}
        </SettingsAccordionSection>
        )}

        {canViewStoreGroup && (
        <SettingsAccordionSection
          title={t('settings.section_store')}
          description={t('settings.section_store_desc')}
          icon="storefront-outline"
          accentColor={colors.info}
          expanded={expandedSections.storeGroup}
          onToggle={() => toggleSection('storeGroup')}
          styles={styles}
          colors={colors}
        >
        {isOrgAdmin && currentStore && (
        <SettingsAccordionSection
          title={t('settings.section_store_identity').replace(/^.* · /, '')}
          description={t('settings.section_store_identity_desc')}
          icon="storefront-outline"
          accentColor={colors.info}
          expanded={expandedSections.storeIdentity}
          onToggle={() => toggleSection('storeIdentity')}
          sectionKey="storeIdentity"
          styles={styles}
          colors={colors}
          variant="nested"
        >
          <Text style={styles.settingDesc}>{t('settings.store_identity_info')}</Text>

          <View style={{ gap: Spacing.sm, marginTop: Spacing.md }}>
            <Text style={{ color: colors.text, fontSize: FontSize.xs, fontWeight: '600' }}>Nom de la boutique</Text>
            <TextInput
              style={styles.input}
              value={storeName}
              onChangeText={setStoreName}
              placeholder={t('settings.store_name_placeholder')}
              placeholderTextColor={colors.textMuted}
            />
            <Text style={{ color: colors.text, fontSize: FontSize.xs, fontWeight: '600', marginTop: 4 }}>Adresse de la boutique</Text>
            <TextInput
              style={styles.input}
              value={storeAddress}
              onChangeText={setStoreAddress}
              placeholder={t('settings.store_address_placeholder')}
              placeholderTextColor={colors.textMuted}
            />
          </View>

          <TouchableOpacity
            disabled={savingStore}
            style={[
              styles.syncButton,
              {
                backgroundColor: colors.primary + '15',
                borderColor: colors.primary + '30',
                alignSelf: 'stretch',
                marginTop: Spacing.lg,
                opacity: savingStore ? 0.6 : 1,
              },
            ]}
            onPress={() => void saveActiveStoreSettings()}
          >
            {savingStore ? <ActivityIndicator size="small" color={colors.primary} /> : <Ionicons name="save-outline" size={18} color={colors.primary} />}
            <Text style={{ color: colors.primary, fontSize: FontSize.sm, fontWeight: '600' }}>
              {savingStore ? 'Enregistrement…' : t('settings.save_store')}
            </Text>
          </TouchableOpacity>
        </SettingsAccordionSection>
        )}

        {canViewTeam && (
          <SettingsSlot sectionKey="team">
          <Link href="/(tabs)/users" asChild>
            <TouchableOpacity style={styles.supportRow}>
              <View style={[styles.supportIconWrapper, { backgroundColor: colors.info }]}>
                <Ionicons name="people" size={20} color="#fff" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.settingLabel}>{t('settings.users_permissions')}</Text>
                <Text style={styles.settingDesc}>{getCommercialPlan(user) === 'starter'
                  ? t('users.starter_staff_locked')
                  : t('settings.users_permissions_desc')}</Text>
              </View>
              <Ionicons name="chevron-forward" size={20} color={colors.textMuted} />
            </TouchableOpacity>
          </Link>
          </SettingsSlot>
        )}

        {isOrgAdmin && (() => {
          const showTapToPayHardware =
            isTapToPayRegion((user as any)?.country_code, user?.currency) &&
            (user as any)?.platform_modules?.tap_to_pay_nfc !== false;
          return (
        <SettingsAccordionSection
          title={showTapToPayHardware ? 'Matériel de caisse & sans contact' : 'Matériel de caisse'}
          description={
            showTapToPayHardware
              ? 'Imprimante de tickets, tiroir-caisse, lecteur de codes-barres, balances et paiement sans contact'
              : 'Imprimante de tickets, tiroir-caisse, lecteur de codes-barres et balances'
          }
          icon="hardware-chip-outline"
          accentColor={colors.primary}
          expanded={expandedSections.posHardware}
          onToggle={() => toggleSection('posHardware')}
          sectionKey="posHardware"
          styles={styles}
          colors={colors}
          variant="nested"
        >
          <View style={{ gap: 14 }}>
            {(user as any)?.platform_modules?.tap_to_pay_nfc !== false && (
              <TapToPaySettingsCard
                countryCode={(user as any)?.country_code}
                currency={user?.currency}
                canEdit={canManageStoreSettings}
                onFeedback={showFeedback}
                onOpenStripeSettings={() => {
                  if (usesGroupedSettings) {
                    changeStarterSection('online');
                  } else {
                    setExpandedSections((prev) => ({ ...prev, storeEcommerce: true }));
                  }
                }}
              />
            )}
            {(user as any)?.platform_modules?.thermal_printer !== false && (
              <ThermalPrinterSettingsCard
                initialConfig={settingsData?.thermal_printer_config}
                storeName={receiptName || currentStore?.name || 'Mon commerce'}
                onSaved={(updated) => setSettingsData(updated)}
                onFeedback={showFeedback}
              />
            )}
            {(user as any)?.platform_modules?.scale_barcodes !== false && (
              <ScaleBarcodeSettingsCard
                initialConfig={settingsData?.scale_barcode_config}
                currency={user?.currency}
                onSaved={(updated) => setSettingsData(updated)}
                onFeedback={showFeedback}
              />
            )}
          </View>
        </SettingsAccordionSection>
          );
        })()}

        {isOrgAdmin && currentStore && (
        <SettingsAccordionSection
          title={t('settings.section_store_docs').replace(/^.* · /, '')}
          description={t('settings.section_store_docs_desc')}
          icon="document-text-outline"
          accentColor={colors.info}
          expanded={expandedSections.storeDocuments}
          onToggle={() => toggleSection('storeDocuments')}
          sectionKey="storeDocuments"
          styles={styles}
          colors={colors}
          variant="nested"
        >
          <Text style={styles.settingDesc}>{t('settings.store_docs_info')}</Text>

          <Text style={[styles.sectionTitle, { marginTop: Spacing.sm, marginBottom: Spacing.sm }]}>{t('settings.receipt_title')}</Text>
          <View style={{ gap: Spacing.sm }}>
            <Text style={{ color: colors.text, fontSize: FontSize.xs, fontWeight: '600' }}>Nom commercial sur le ticket</Text>
            <TextInput
              style={styles.input}
              value={receiptName}
              onChangeText={setReceiptName}
              placeholder={t('settings.receipt_name_placeholder')}
              placeholderTextColor={colors.textMuted}
            />
            {!isStarterSettings && <>
              <Text style={{ color: colors.text, fontSize: FontSize.xs, fontWeight: '600', marginTop: 4 }}>Message de pied de ticket</Text>
              <TextInput
                style={styles.input}
                value={receiptFooter}
                onChangeText={setReceiptFooter}
                placeholder={t('settings.receipt_footer_placeholder')}
                placeholderTextColor={colors.textMuted}
              />
            </>}
            <View style={{ borderRadius: BorderRadius.md, borderWidth: 1, borderStyle: 'dashed', borderColor: colors.divider, backgroundColor: colors.glass, padding: Spacing.sm, alignItems: 'center', gap: 4 }}>
              <Text style={{ color: colors.textMuted, fontSize: 10, fontWeight: '700', textTransform: 'uppercase' }}>Aperçu du ticket</Text>
              <Text style={{ color: colors.text, fontSize: FontSize.sm, fontWeight: '700' }}>{receiptName.trim() || currentStore?.name || 'Mon commerce'}</Text>
              <Text style={{ color: colors.textSecondary, fontSize: FontSize.xs }}>{receiptFooter.trim() || 'Merci de votre visite !'}</Text>
            </View>
          </View>

          <Text style={[styles.sectionTitle, { marginTop: Spacing.lg, marginBottom: Spacing.sm }]}>{t('settings.invoice_title_section')}</Text>
          <View style={{ gap: Spacing.sm }}>
            <Text style={{ color: colors.text, fontSize: FontSize.xs, fontWeight: '600' }}>Nom / Raison sociale</Text>
            <TextInput
              style={styles.input}
              value={invoiceName}
              onChangeText={setInvoiceName}
              placeholder={t('settings.invoice_name_placeholder')}
              placeholderTextColor={colors.textMuted}
            />
            <Text style={{ color: colors.text, fontSize: FontSize.xs, fontWeight: '600', marginTop: 4 }}>Adresse de facturation</Text>
            <TextInput
              style={styles.input}
              value={invoiceAddress}
              onChangeText={setInvoiceAddress}
              placeholder={t('settings.invoice_address_placeholder')}
              placeholderTextColor={colors.textMuted}
            />
            {isStarterSettings && <TouchableOpacity accessibilityRole="button" accessibilityState={{ expanded: showDocumentOptions }} style={styles.supportRow} onPress={() => setShowDocumentOptions((value) => !value)}>
              <Ionicons name="options-outline" size={22} color={colors.primary} />
              <Text style={[styles.settingLabel, { flex: 1 }]}>{t('settings_screen.plus_d_options')}</Text>
              <Ionicons name={showDocumentOptions ? 'chevron-up' : 'chevron-down'} size={20} color={colors.textMuted} />
            </TouchableOpacity>}
            {(!isStarterSettings || showDocumentOptions) && <>
            {isStarterSettings && <>
              <Text style={{ color: colors.text, fontSize: FontSize.xs, fontWeight: '600', marginTop: 4 }}>Message de pied de ticket</Text>
              <TextInput
                style={styles.input}
                value={receiptFooter}
                onChangeText={setReceiptFooter}
                placeholder={t('settings.receipt_footer_placeholder')}
                placeholderTextColor={colors.textMuted}
              />
            </>}
            <Text style={{ color: colors.text, fontSize: FontSize.xs, fontWeight: '600', marginTop: 4 }}>Intitulé du document</Text>
            <TextInput
              style={styles.input}
              value={invoiceLabel}
              onChangeText={setInvoiceLabel}
              placeholder={t('settings.invoice_type_placeholder')}
              placeholderTextColor={colors.textMuted}
            />
            <Text style={{ color: colors.text, fontSize: FontSize.xs, fontWeight: '600', marginTop: 4 }}>Préfixe de numérotation</Text>
            <TextInput
              style={styles.input}
              value={invoicePrefix}
              onChangeText={setInvoicePrefix}
              placeholder={t('settings.invoice_prefix_placeholder')}
              placeholderTextColor={colors.textMuted}
              autoCapitalize="characters"
            />
            <Text style={{ color: colors.textMuted, fontSize: FontSize.xs }}>
              Aperçu : <Text style={{ color: colors.primary, fontWeight: '700' }}>{(invoicePrefix.trim() || 'FAC').toUpperCase()}-2026-0001</Text>
            </Text>
            <Text style={{ color: colors.text, fontSize: FontSize.xs, fontWeight: '600', marginTop: 4 }}>Conditions de paiement</Text>
            <TextInput
              style={styles.input}
              value={invoicePaymentTerms}
              onChangeText={setInvoicePaymentTerms}
              placeholder={t('settings.invoice_payment_terms_placeholder')}
              placeholderTextColor={colors.textMuted}
            />
            <Text style={{ color: colors.text, fontSize: FontSize.xs, fontWeight: '600', marginTop: 4 }}>Pied de page de facture</Text>
            <TextInput
              style={styles.input}
              value={invoiceFooter}
              onChangeText={setInvoiceFooter}
              placeholder={t('settings.invoice_footer_placeholder')}
              placeholderTextColor={colors.textMuted}
            />
            <InvoiceLegalFields
              values={invoiceLegal}
              fallbackCountry={user?.country_code}
              inputStyle={styles.input}
              onChange={(key, value) => setInvoiceLegal((prev) => ({ ...prev, [key]: value }))}
            />
            </>}
          </View>

          <TouchableOpacity
            disabled={savingStore}
            style={[
              styles.syncButton,
              {
                backgroundColor: colors.primary + '15',
                borderColor: colors.primary + '30',
                alignSelf: 'stretch',
                marginTop: Spacing.lg,
                opacity: savingStore ? 0.6 : 1,
              },
            ]}
            onPress={() => void saveActiveStoreSettings()}
          >
            {savingStore ? <ActivityIndicator size="small" color={colors.primary} /> : <Ionicons name="save-outline" size={18} color={colors.primary} />}
            <Text style={{ color: colors.primary, fontSize: FontSize.sm, fontWeight: '600' }}>
              {savingStore ? 'Enregistrement…' : t('settings.save_documents')}
            </Text>
          </TouchableOpacity>
        </SettingsAccordionSection>
        )}

        {isOrgAdmin && (user?.currency || 'XOF') === 'XOF' && ecommerceSite?.mobile_money_available !== false && ecommerceSite?.orange_money_platform_enabled !== false && (
        <SettingsAccordionSection
          title="Encaissement Orange Money"
          description="Code marchand à 6 chiffres pour la caisse physique et la boutique en ligne"
          icon="qr-code-outline"
          accentColor="#FF7900"
          expanded={expandedSections.orangeMoneyPos}
          onToggle={() => toggleSection('orangeMoneyPos')}
          sectionKey="orangeMoneyPos"
          styles={styles}
          colors={colors}
          variant="nested"
        >
          <Text style={styles.settingDesc}>
            Renseignez votre code marchand Orange Money Sénégal (6 chiffres) pour générer des QR codes dynamiques directement en caisse physique (POS) et sur votre boutique en ligne.
          </Text>

          {(() => {
            const omDigits = omMerchantCode.replace(/\D/g, '').slice(0, 6);
            const omStatus = omDigits.length === 6 ? 'active' : omDigits.length > 0 ? 'incomplete' : 'empty';
            return (
              <>
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: Spacing.md }}>
                  <View
                    style={{
                      paddingHorizontal: 10,
                      paddingVertical: 3,
                      borderRadius: BorderRadius.full,
                      borderWidth: 1,
                      borderColor: omStatus === 'active' ? colors.success + '55' : omStatus === 'incomplete' ? colors.warning + '55' : colors.divider,
                      backgroundColor: omStatus === 'active' ? colors.success + '18' : omStatus === 'incomplete' ? colors.warning + '18' : colors.glass,
                    }}
                  >
                    <Text
                      style={{
                        fontSize: 11,
                        fontWeight: '700',
                        color: omStatus === 'active' ? colors.success : omStatus === 'incomplete' ? colors.warning : colors.textMuted,
                      }}
                    >
                      {omStatus === 'active' ? 'Actif' : omStatus === 'incomplete' ? 'Incomplet' : 'Non configuré'}
                    </Text>
                  </View>
                  <Text style={{ color: colors.textMuted, fontSize: FontSize.xs, fontWeight: '600' }}>
                    {omDigits.length}/6 chiffres
                  </Text>
                </View>

                <View style={{ gap: 6, marginTop: Spacing.sm }}>
                  <Text style={{ color: colors.text, fontSize: FontSize.xs, fontWeight: '600' }}>
                    Code marchand Orange Money (6 chiffres)
                  </Text>
                  <TextInput
                    style={styles.input}
                    value={omDigits}
                    onChangeText={(value) => setOmMerchantCode(value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="Ex. 123456"
                    placeholderTextColor={colors.textMuted}
                    keyboardType="number-pad"
                    maxLength={6}
                    accessibilityLabel="Code marchand Orange Money (caisse)"
                  />
                  {omStatus === 'incomplete' ? (
                    <Text style={{ color: colors.warning, fontSize: FontSize.xs, fontWeight: '600' }}>
                      Saisissez exactement 6 chiffres (ou videz le champ pour le retirer).
                    </Text>
                  ) : null}
                </View>

                <TouchableOpacity
                  style={[
                    styles.syncButton,
                    {
                      backgroundColor: '#FF7900' + '18',
                      borderColor: '#FF7900' + '40',
                      alignSelf: 'stretch',
                      marginTop: Spacing.lg,
                      opacity: savingOmMerchantCode || omStatus === 'incomplete' ? 0.55 : 1,
                    },
                  ]}
                  onPress={() => void saveOmMerchantCode()}
                  disabled={savingOmMerchantCode || omStatus === 'incomplete'}
                >
                  {savingOmMerchantCode ? <ActivityIndicator size="small" color="#FF7900" /> : <Ionicons name="save-outline" size={18} color="#FF7900" />}
                  <Text style={{ color: '#FF7900', fontSize: FontSize.sm, fontWeight: '700' }}>
                    {savingOmMerchantCode ? 'Enregistrement…' : 'Enregistrer le code marchand'}
                  </Text>
                </TouchableOpacity>
              </>
            );
          })()}
        </SettingsAccordionSection>
        )}

        <SettingsSlot sectionKey="serviceSettings">
        {isOrgAdmin && (serviceFoodProfile || isRestaurant) && (
          <TouchableOpacity style={styles.supportRow} onPress={() => setShowServiceSettingsModal(true)}>
            <View style={[styles.supportIconWrapper, { backgroundColor: colors.primary }]}>
              <Ionicons name="options" size={20} color="#fff" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.settingLabel}>Réglages du service</Text>
              <Text style={styles.settingDesc}>Mode salle/comptoir, encaissement, emballage, délais cuisine et sécurité PIN</Text>
            </View>
            <Ionicons name="chevron-forward" size={20} color={colors.textMuted} />
          </TouchableOpacity>
        )}
        </SettingsSlot>

        {canManageStoreSettings && !currentStore && (
        <SettingsAccordionSection
          title={t('settings.store_settings', 'Boutique · Paramètres')}
          description={t('settings.no_store_selected', 'Aucune boutique sélectionnée pour les réglages du point de vente.')}
          icon="storefront-outline"
          accentColor={colors.info}
          expanded={expandedSections.storeEmpty}
          onToggle={() => toggleSection('storeEmpty')}
          sectionKey="storeEmpty"
          styles={styles}
          colors={colors}
          variant="nested"
        >
          <Text style={styles.settingDesc}>{t('settings.no_active_store_docs', 'Aucune boutique active n\'est sélectionnée pour personnaliser les documents.')}</Text>
          {usesGroupedSettings && <StoreSelector />}
        </SettingsAccordionSection>
        )}

        {/* TVA / Taxes */}
        {isOrgAdmin && (
        <SettingsAccordionSection
          title={t('settings.section_tax')}
          description={t('settings.section_tax_desc')}
          icon="calculator-outline"
          accentColor={colors.warning}
          expanded={expandedSections.tax}
          onToggle={() => toggleSection('tax')}
          sectionKey="tax"
          styles={styles}
          colors={colors}
          variant="nested"
        >
          <Text style={styles.sectionTitle}>{t('settings.tax')}</Text>
          <View style={styles.settingRow}>
            <View style={styles.settingInfo}>
              <Text style={styles.settingLabel}>{t('settings.tax_enabled')}</Text>
              <Text style={styles.settingDesc}>{t('settings.tax_enabled_desc')}</Text>
            </View>
            <Switch
              value={!!settingsData?.tax_enabled}
              onValueChange={async (value) => {
                try {
                  const updated = await settingsApi.update({ tax_enabled: value } as any);
                  setSettingsData(updated);
                  showFeedback(value ? 'TVA activée sur la boutique.' : 'TVA désactivée sur la boutique.');
                } catch {
                  showFeedback("Impossible de modifier l'activation de la TVA.", 'error');
                }
              }}
              trackColor={{ false: colors.divider, true: colors.primary + '60' }}
              thumbColor={settingsData?.tax_enabled ? colors.primary : colors.textMuted}
            />
          </View>
          <View style={[styles.settingRow, { alignItems: 'flex-start', flexDirection: 'column', gap: Spacing.sm }]}>
            <Text style={styles.settingLabel}>{t('settings.tax_rate')}</Text>
            <TextInput
              style={styles.input}
              value={taxRateDraft}
              onChangeText={(value) => setTaxRateDraft(value.replace(/[^0-9.,]/g, ''))}
              keyboardType="decimal-pad"
              placeholder="Ex. 18 ou 5,5"
              placeholderTextColor={colors.textMuted}
            />
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              {getTvaPresets(
                typeof invoiceLegal.invoice_country_code === 'string' && invoiceLegal.invoice_country_code.trim()
                  ? invoiceLegal.invoice_country_code.trim()
                  : user?.country_code,
                user?.currency,
              ).map((preset) => {
                const draftNum = Number(taxRateDraft.replace(',', '.'));
                const active = Number.isFinite(draftNum) && Math.abs(draftNum - preset) < 0.01;
                return (
                  <TouchableOpacity
                    key={preset}
                    onPress={() => setTaxRateDraft(String(preset))}
                    style={{
                      paddingHorizontal: 12,
                      paddingVertical: 6,
                      borderRadius: BorderRadius.full,
                      borderWidth: 1,
                      borderColor: active ? colors.primary : colors.divider,
                      backgroundColor: active ? colors.primary + '20' : colors.glass,
                    }}
                  >
                    <Text style={{ color: active ? colors.primary : colors.textSecondary, fontSize: FontSize.xs, fontWeight: '700' }}>
                      {preset.toLocaleString(getActiveLocale())} %
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
            {settingsData?.tax_enabled ? (() => {
              const base = 100;
              const mode = settingsData?.tax_mode === 'ht' ? 'ht' : 'ttc';
              const parsed = Number(taxRateDraft.replace(',', '.'));
              const rate = (Number.isFinite(parsed) && parsed >= 0 ? parsed : Number(settingsData?.tax_rate || 0)) / 100;
              const ht = mode === 'ttc' ? base / (1 + rate) : base;
              const tva = mode === 'ttc' ? base - ht : base * rate;
              const ttc = mode === 'ttc' ? base : base + tva;
              return (
                <View style={{ alignSelf: 'stretch', padding: Spacing.sm, borderRadius: BorderRadius.md, borderWidth: 1, borderColor: colors.primary + '33', backgroundColor: colors.primary + '0F', gap: 4 }}>
                  <Text style={{ color: colors.text, fontSize: FontSize.xs, fontWeight: '700' }}>
                    Aperçu sur un prix affiché de {formatMoneySample(base, user?.currency)} ({mode.toUpperCase()})
                  </Text>
                  <Text style={{ color: colors.textSecondary, fontSize: FontSize.xs }}>
                    HT : {formatMoneySample(ht, user?.currency)} · TVA : {formatMoneySample(tva, user?.currency)} · TTC : {formatMoneySample(ttc, user?.currency)}
                  </Text>
                </View>
              );
            })() : null}
            <View style={{ flexDirection: 'row', gap: Spacing.sm }}>
              {(['ttc', 'ht'] as const).map((mode) => (
                <TouchableOpacity
                  key={mode}
                  style={[
                    styles.syncButton,
                    {
                      flex: 1,
                      backgroundColor: settingsData?.tax_mode === mode ? colors.primary + '20' : 'transparent',
                      borderColor: settingsData?.tax_mode === mode ? colors.primary : colors.divider,
                    }
                  ]}
                  onPress={async () => {
                    try {
                      const updated = await settingsApi.update({ tax_mode: mode } as any);
                      setSettingsData(updated);
                      showFeedback(`Mode d'affichage TVA enregistré : ${mode.toUpperCase()}.`);
                    } catch {
                      showFeedback("Impossible de modifier le mode TVA.", 'error');
                    }
                  }}
                >
                  <Text style={{ color: settingsData?.tax_mode === mode ? colors.primary : colors.textSecondary, fontSize: FontSize.sm, fontWeight: '600' }}>
                    {mode.toUpperCase()}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
            <TouchableOpacity
              style={[styles.syncButton, { backgroundColor: colors.primary + '15', borderColor: colors.primary + '30', alignSelf: 'stretch' }]}
              onPress={async () => {
                const parsed = Number(taxRateDraft.replace(',', '.'));
                if (!Number.isFinite(parsed) || parsed < 0 || parsed > 30) {
                  showFeedback('Indiquez un taux de TVA compris entre 0 et 30 %.', 'error');
                  return;
                }
                try {
                  const updated = await settingsApi.update({ tax_rate: parsed } as any);
                  setSettingsData(updated);
                  setTaxRateDraft(String(updated?.tax_rate ?? parsed));
                  showFeedback(`Taux de TVA enregistré (${parsed} %).`);
                } catch {
                  showFeedback("Impossible d'enregistrer le taux de TVA.", 'error');
                }
              }}
            >
              <Ionicons name="save-outline" size={18} color={colors.primary} />
              <Text style={{ color: colors.primary, fontSize: FontSize.sm, fontWeight: '600' }}>
                {t('common.save')}
              </Text>
            </TouchableOpacity>
          </View>
        </SettingsAccordionSection>
        )}
        {canManageStoreSettings ? (
        <SettingsAccordionSection
          title={t('ai_connections.title', 'Connexions IA')}
          description={t('ai_connections.description', 'Autorisez Claude ou un autre client IA à travailler sur une seule boutique, avec des droits séparés en lecture et en écriture.')}
          icon="hardware-chip-outline"
          accentColor={colors.primary}
          expanded={expandedSections.aiConnections}
          onToggle={() => toggleSection('aiConnections')}
          sectionKey="aiConnections"
          styles={styles}
          colors={colors}
          variant="nested"
        >
          <AiConnectionsCard canEdit={canManageStoreSettings} onFeedback={showFeedback} />
        </SettingsAccordionSection>
        ) : null}

        </SettingsAccordionSection>
        )}

        <SettingsAccordionSection
          title={t('settings.section_alerts')}
          description={t('settings.section_alerts_desc')}
          icon="notifications-outline"
          accentColor={colors.warning}
          expanded={expandedSections.alertsGroup}
          onToggle={() => toggleSection('alertsGroup')}
          styles={styles}
          colors={colors}
        >

        {/* ── Encart d'aide e-mail ── */}
        <View style={[styles.feedbackBanner, { marginBottom: Spacing.md, borderColor: colors.warning + '40', backgroundColor: colors.warning + '12', flexDirection: 'column', alignItems: 'flex-start' }]}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 }}>
            <Ionicons name="mail-outline" size={16} color={colors.warning} />
            <Text style={[styles.settingLabel, { color: colors.warning }]}>{t('settings.email_alert_setup_label')}</Text>
          </View>
          {[
            { n: '1', text: t('settings.email_step_1') },
            { n: '2', text: t('settings.email_step_2') },
            { n: '3', text: t('settings.email_step_3') },
          ].map((step) => (
            <View key={step.n} style={{ flexDirection: 'row', gap: 8, marginBottom: 4 }}>
              <Text style={[styles.settingDesc, { fontWeight: '700', color: colors.warning, minWidth: 16 }]}>{step.n}.</Text>
              <Text style={styles.settingDesc}>{step.text}</Text>
            </View>
          ))}
        </View>

        {/* ── 1. Canaux de réception ── */}
        <SettingsAccordionSection
          title={t('settings.section_channels')}
          description={t('settings.section_channels_desc')}
          icon="megaphone-outline"
          accentColor={colors.info}
          expanded={expandedSections.notifications}
          onToggle={() => toggleSection('notifications')}
          sectionKey="notifications"
          styles={styles}
          colors={colors}
          variant="nested"
        >
          {isStarterSettings && <TouchableOpacity accessibilityRole="button" accessibilityState={{ expanded: showNotificationOptions }} style={styles.supportRow} onPress={() => setShowNotificationOptions((value) => !value)}>
            <Text style={[styles.settingLabel, { flex: 1 }]}>{t('settings_screen.plus_d_options')}</Text>
            <Ionicons name={showNotificationOptions ? 'chevron-up' : 'chevron-down'} size={20} color={colors.textMuted} />
          </TouchableOpacity>}
          {(!isStarterSettings || showNotificationOptions) && <>
          <Text style={[styles.settingDesc, { marginBottom: Spacing.md }]}>
            {t('settings.channels_intro')}
          </Text>

          {[
            { key: 'in_app', label: t('settings.channel_in_app'), desc: t('settings.channel_in_app_desc') },
            { key: 'push', label: t('settings.channel_push'), desc: t('settings.channel_push_desc') },
            { key: 'email', label: t('settings.channel_email'), desc: t('settings.channel_email_desc') },
          ].map((item, index, array) => (
            <View
              key={item.key}
              style={[
                styles.settingRow,
                index === array.length - 1 && { borderBottomWidth: 0 },
              ]}
            >
              <View style={styles.settingInfo}>
                <Text style={styles.settingLabel}>{item.label}</Text>
                <Text style={styles.settingDesc}>{item.desc}</Text>
              </View>
              <Switch
                value={Boolean(notificationPreferences[item.key as keyof typeof notificationPreferences])}
                onValueChange={(value) =>
                  setNotificationPreferences((current) => ({
                    ...current,
                    [item.key]: value,
                  }))
                }
                trackColor={{ false: colors.divider, true: colors.primary + '60' }}
                thumbColor={Boolean(notificationPreferences[item.key as keyof typeof notificationPreferences]) ? colors.primary : colors.textMuted}
              />
            </View>
          ))}

          {!isStarterSettings && <>
          <View style={{ gap: Spacing.sm, marginTop: Spacing.md }}>
            <Text style={styles.settingLabel}>{t('settings.push_severity_label')}</Text>
            <Text style={[styles.settingDesc, { marginBottom: Spacing.xs }]}>{t('settings.push_severity_desc')}</Text>
            <View style={{ flexDirection: 'row', gap: Spacing.sm }}>
              {(['info', 'warning', 'critical'] as const).map((severity) => (
                <TouchableOpacity
                  key={severity}
                  style={[
                    styles.syncButton,
                    {
                      flex: 1,
                      backgroundColor: notificationPreferences.minimum_severity_for_push === severity ? colors.primary + '20' : 'transparent',
                      borderColor: notificationPreferences.minimum_severity_for_push === severity ? colors.primary : colors.divider,
                    },
                  ]}
                  onPress={() =>
                    setNotificationPreferences((current) => ({
                      ...current,
                      minimum_severity_for_push: severity,
                    }))
                  }
                >
                  <Text style={{ color: notificationPreferences.minimum_severity_for_push === severity ? colors.primary : colors.textSecondary, fontSize: FontSize.sm, fontWeight: '600' }}>
                    {severity === 'info' ? 'Info' : severity === 'warning' ? t('settings.severity_warning') : t('settings.severity_critical')}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>

          <View style={{ gap: Spacing.sm, marginTop: Spacing.md }}>
            <Text style={styles.settingLabel}>{t('settings.email_severity_label')}</Text>
            <Text style={[styles.settingDesc, { marginBottom: Spacing.xs }]}>{t('settings.email_severity_desc')}</Text>
            <View style={{ flexDirection: 'row', gap: Spacing.sm }}>
              {(['info', 'warning', 'critical'] as const).map((severity) => (
                <TouchableOpacity
                  key={severity}
                  style={[
                    styles.syncButton,
                    {
                      flex: 1,
                      backgroundColor: notificationPreferences.minimum_severity_for_email === severity ? colors.primary + '20' : 'transparent',
                      borderColor: notificationPreferences.minimum_severity_for_email === severity ? colors.primary : colors.divider,
                    },
                  ]}
                  onPress={() =>
                    setNotificationPreferences((current) => ({
                      ...current,
                      minimum_severity_for_email: severity,
                    }))
                  }
                >
                  <Text style={{ color: notificationPreferences.minimum_severity_for_email === severity ? colors.primary : colors.textSecondary, fontSize: FontSize.sm, fontWeight: '600' }}>
                    {severity === 'info' ? 'Info' : severity === 'warning' ? t('settings.severity_warning') : t('settings.severity_critical')}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>

          </>}
          <TouchableOpacity
            style={[styles.syncButton, { backgroundColor: colors.primary + '15', borderColor: colors.primary + '30', alignSelf: 'stretch', marginTop: Spacing.lg }]}
            onPress={saveNotificationPreferences}
          >
            <Ionicons name="save-outline" size={18} color={colors.primary} />
            <Text style={{ color: colors.primary, fontSize: FontSize.sm, fontWeight: '600' }}>
              {t('settings.save_preferences')}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.outlineButton, { marginTop: Spacing.md, opacity: testPushSending ? 0.7 : 1 }]}
            onPress={sendTestPush}
            disabled={testPushSending}
          >
            {testPushSending ? (
              <ActivityIndicator size="small" color={colors.primary} />
            ) : (
              <Ionicons name="paper-plane-outline" size={18} color={colors.primary} />
            )}
            <Text style={styles.outlineButtonText}>
              {testPushSending ? t('settings.test_push_sending') : t('settings.test_push_btn')}
            </Text>
          </TouchableOpacity>
          </>}
        </SettingsAccordionSection>

        {/* ── 2. Destinataires e-mail du compte ── */}
        {canManageAlertSettings && (
        <SettingsAccordionSection
          title={t('settings.section_account_recipients')}
          description={t('settings.section_account_recipients_desc')}
          icon="mail-outline"
          accentColor={colors.warning}
          expanded={expandedSections.accountAlerts}
          onToggle={() => toggleSection('accountAlerts')}
          sectionKey="accountAlerts"
          styles={styles}
          colors={colors}
          variant="nested"
        >
          <Text style={[styles.settingDesc, { marginBottom: Spacing.md }]}>
            {t('settings.account_recipients_intro')}
          </Text>
          <View style={{ gap: Spacing.md }}>
            {NOTIFICATION_CONTACT_FIELDS.filter((field) => (!field.requiredModule || settingsData?.modules?.[field.requiredModule]) && (field.requiredModule !== 'suppliers' || suppliersModuleOn)).map((field) => (
              <View key={field.key} style={{ gap: 6 }}>
                <Text style={styles.settingLabel}>{t(field.labelKey)}</Text>
                <Text style={styles.settingDesc}>{t('settings.example')}: {field.placeholder}</Text>
                <EmailTagsInput
                  emails={notificationContacts[field.key] || []}
                  onChange={(emails) => setNotificationContacts((current) => ({ ...current, [field.key]: emails }))}
                  placeholder={t('settings.emails_placeholder')}
                  accessibilityLabel={t(field.labelKey)}
                />
              </View>
            ))}
          </View>
          <TouchableOpacity
            disabled={savingContacts === 'account'}
            style={[
              styles.syncButton,
              {
                backgroundColor: colors.primary + '15',
                borderColor: colors.primary + '30',
                alignSelf: 'stretch',
                marginTop: Spacing.lg,
                opacity: savingContacts === 'account' ? 0.6 : 1,
              },
            ]}
            onPress={() => void saveNotificationContacts()}
          >
            {savingContacts === 'account' ? <ActivityIndicator size="small" color={colors.primary} /> : <Ionicons name="save-outline" size={18} color={colors.primary} />}
            <Text style={{ color: colors.primary, fontSize: FontSize.sm, fontWeight: '600' }}>
              {savingContacts === 'account' ? 'Enregistrement…' : t('settings.save_account_recipients')}
            </Text>
          </TouchableOpacity>
        </SettingsAccordionSection>
        )}

        {/* ── 3. Destinataires e-mail de la boutique ── */}
        {canManageAlertSettings && currentStore && (
        <SettingsAccordionSection
          title={`${t('settings.recipients')}: ${currentStore.name || t('settings.section_store')}`}
          description={t('settings.section_store_recipients_desc')}
          icon="storefront-outline"
          accentColor={colors.info}
          expanded={expandedSections.storeAlerts}
          onToggle={() => toggleSection('storeAlerts')}
          sectionKey="storeAlerts"
          styles={styles}
          colors={colors}
          variant="nested"
        >
          <Text style={[styles.settingDesc, { marginBottom: Spacing.md }]}>
            {t('settings.store_recipients_intro')}
          </Text>
          <View style={{ gap: Spacing.md }}>
            {NOTIFICATION_CONTACT_FIELDS.filter((field) => (!field.requiredModule || settingsData?.modules?.[field.requiredModule]) && (field.requiredModule !== 'suppliers' || suppliersModuleOn)).map((field) => (
              <View key={field.key} style={{ gap: 6 }}>
                <Text style={styles.settingLabel}>{t(field.labelKey)}</Text>
                <Text style={styles.settingDesc}>{t('settings.example')}: {field.placeholder}</Text>
                <EmailTagsInput
                  emails={storeNotificationContacts[field.key] || []}
                  onChange={(emails) => setStoreNotificationContacts((current) => ({ ...current, [field.key]: emails }))}
                  placeholder={t('settings.store_emails_placeholder')}
                  accessibilityLabel={t(field.labelKey)}
                />
              </View>
            ))}
          </View>
          <TouchableOpacity
            disabled={savingContacts === 'store'}
            style={[
              styles.syncButton,
              {
                backgroundColor: colors.primary + '15',
                borderColor: colors.primary + '30',
                alignSelf: 'stretch',
                marginTop: Spacing.lg,
                opacity: savingContacts === 'store' ? 0.6 : 1,
              },
            ]}
            onPress={() => void saveStoreNotificationContacts()}
          >
            {savingContacts === 'store' ? <ActivityIndicator size="small" color={colors.primary} /> : <Ionicons name="save-outline" size={18} color={colors.primary} />}
            <Text style={{ color: colors.primary, fontSize: FontSize.sm, fontWeight: '600' }}>
              {savingContacts === 'store' ? 'Enregistrement…' : t('settings.save_store_recipients')}
            </Text>
          </TouchableOpacity>
        </SettingsAccordionSection>
        )}


        </SettingsAccordionSection>

        <SettingsAccordionSection
          title={t('settings.section_security')}
          description={t('settings.section_security_desc')}
          icon="shield-checkmark-outline"
          accentColor={colors.warning}
          expanded={expandedSections.securityGroup}
          onToggle={() => toggleSection('securityGroup')}
          styles={styles}
          colors={colors}
        >
        {/* Security */}
        <SettingsAccordionSection
          title={t('settings.section_account_security')}
          description={t('settings.section_account_security_desc')}
          icon="shield-checkmark-outline"
          accentColor={colors.warning}
          expanded={expandedSections.security}
          onToggle={() => toggleSection('security')}
          sectionKey="security"
          styles={styles}
          colors={colors}
          variant="nested"
        >
          <Text style={styles.sectionTitle}>{t('settings.security')}</Text>

          <TouchableOpacity style={styles.settingRow} onPress={() => setShowPasswordModal(true)}>
            <View style={{ flex: 1 }}>
              <Text style={styles.settingLabel}>
                {user?.auth_type !== 'email' && !user?.password_set
                  ? t('settings.set_password', 'Définir un mot de passe')
                  : t('settings.change_password')}
              </Text>
              <Text style={styles.settingDesc}>Protégez l&apos;accès à votre compte Stockman</Text>
            </View>
            <Ionicons name="chevron-forward" size={20} color={colors.textMuted} />
          </TouchableOpacity>

          <View style={styles.settingRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.settingLabel}>{t('settings.pin_login')}</Text>
              <Text style={styles.settingDesc}>{t('settings.pin_login_desc')}</Text>
            </View>
            <Switch
              value={isPinSet}
              onValueChange={() => handleTogglePin()}
              trackColor={{ false: colors.divider, true: colors.primary + '66' }}
              thumbColor={isPinSet ? colors.primary : colors.textMuted}
            />
          </View>

          <View style={[styles.settingRow, { borderBottomWidth: 0 }]}>
            <View style={{ flex: 1 }}>
              <Text style={styles.settingLabel}>{t('settings.biometrics')}</Text>
              <Text style={styles.settingDesc}>{t('settings.biometrics_desc')}</Text>
            </View>
            <Switch
              value={isBiometricsEnabled}
              disabled={!isPinSet}
              onValueChange={() => handleToggleBiometrics()}
              trackColor={{ false: colors.divider, true: colors.primary + '66' }}
              thumbColor={isBiometricsEnabled ? colors.primary : colors.textMuted}
            />
          </View>
          {!isPinSet && <Text style={[styles.settingDesc, { marginTop: 4, color: colors.warning }]}>{t('settings.pin_required')}</Text>}
        </SettingsAccordionSection>


        {/* About */}
        <SettingsAccordionSection
          title={t('settings.section_legal')}
          description={t('settings.section_legal_desc')}
          icon="information-circle-outline"
          accentColor={colors.info}
          expanded={expandedSections.legal}
          onToggle={() => toggleSection('legal')}
          sectionKey="legal"
          styles={styles}
          colors={colors}
          variant="nested"
        >
          <Text style={styles.sectionTitle}>{t('settings.about')}</Text>
          <View style={styles.aboutRow}>
            <Text style={styles.aboutLabel}>{t('settings.version')}</Text>
            <Text style={styles.aboutValue}>{getAppVersionLabel()}</Text>
          </View>
          <UpdatesDiagnostic colors={colors} styles={styles} />

          <TouchableOpacity
            style={[styles.aboutRow, { marginTop: Spacing.md, borderTopWidth: 1, borderTopColor: colors.divider, paddingTop: Spacing.md }]}
            onPress={() => router.push({ pathname: '/terms', params: { returnTo: '/settings' } } as any)}
          >
            <Text style={[styles.aboutLabel, { color: colors.primary }]}>{t('settings.terms')}</Text>
            <Ionicons name="chevron-forward" size={16} color={colors.primary} />
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.aboutRow, { marginTop: Spacing.sm }]}
            onPress={() => router.push({ pathname: '/privacy', params: { returnTo: '/settings' } } as any)}
          >
            <Text style={[styles.aboutLabel, { color: colors.primary }]}>{t('settings.privacy')}</Text>
            <Ionicons name="chevron-forward" size={16} color={colors.primary} />
          </TouchableOpacity>
        </SettingsAccordionSection>

        {/* GDPR - Danger Zone */}
        <SettingsAccordionSection
          title={t('settings.section_data')}
          description={t('settings.section_data_desc')}
          icon="warning-outline"
          accentColor={colors.danger}
          expanded={expandedSections.data}
          onToggle={() => toggleSection('data')}
          sectionKey="data"
          styles={styles}
          colors={colors}
          variant="nested"
        >
          <View style={[styles.dangerZoneCard, { borderColor: colors.danger + '30', borderWidth: 1 }]}>
          <Text style={[styles.sectionTitle, { color: colors.danger }]}>{t('settings.danger_zone')}</Text>
          <Text style={[styles.settingDesc, { marginBottom: Spacing.md }]}>
            {t('settings.danger_zone_desc')}
          </Text>

          {!user?.parent_user_id && (
            <TouchableOpacity style={styles.settingRow} onPress={() => setShowDataMigration(true)}>
              <View style={{ flex: 1 }}>
                <Text style={styles.settingLabel}>Reprendre mes données</Text>
                <Text style={styles.settingDesc}>Importer produits, fournisseurs, clients, ventes ou dépenses (Excel, ODS, CSV, PDF, photo ou dictée).</Text>
              </View>
              <Ionicons name="cloud-upload-outline" size={24} color={colors.primary} />
            </TouchableOpacity>
          )}

          <TouchableOpacity style={styles.settingRow} onPress={handleExportData} disabled={exportingData} accessibilityState={{ busy: exportingData, disabled: exportingData }}>
            <View style={{ flex: 1 }}>
              <Text style={styles.settingLabel}>{t('settings.export_data')}</Text>
              <Text style={styles.settingDesc}>{t('settings.export_data_desc')}</Text>
            </View>
            {exportingData ? (
              <ActivityIndicator size="small" color={colors.primary} />
            ) : (
              <Ionicons name="download-outline" size={24} color={colors.primary} />
            )}
          </TouchableOpacity>

          <TouchableOpacity style={[styles.settingRow, { borderBottomWidth: 0 }]} onPress={() => setShowDeleteModal(true)}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.settingLabel, { color: colors.danger }]}>{t('settings.delete_account')}</Text>
              <Text style={styles.settingDesc}>{t('settings.delete_account_desc')}</Text>
            </View>
            <Ionicons name="trash-outline" size={24} color={colors.danger} />
          </TouchableOpacity>
          </View>
        </SettingsAccordionSection>
        </SettingsAccordionSection>

        {/* Logout */}
        <SettingsSlot sectionKey="accounts">
        <TouchableOpacity style={styles.card} onPress={() => setShowAccountSwitcher(true)}>
          <View style={styles.supportRow}>
            <View style={[styles.supportIconWrapper, { backgroundColor: colors.primary }]}>
              <Ionicons name="swap-horizontal-outline" size={20} color="#fff" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.settingLabel}>{t('settings_screen.comptes_sur_cet_appareil')}</Text>
              <Text style={styles.settingDesc}>{t('settings_screen.ajouter_un_autre_compte_ou_basculer')}</Text>
            </View>
            <Ionicons name="chevron-forward" size={20} color={colors.textMuted} />
          </View>
        </TouchableOpacity>
        </SettingsSlot>

        <SettingsSlot sectionKey="logout">
        <TouchableOpacity style={styles.logoutBtn} onPress={handleLogout}>
          <Ionicons name="log-out-outline" size={20} color={colors.danger} />
          <Text style={styles.logoutText}>{t('settings.logout_btn')}</Text>
        </TouchableOpacity>
        </SettingsSlot>

        <View style={{ height: Spacing.xxl }} />
        </StarterSettingsLayout>
      </ScrollView>

      <HelpCenter
        visible={showHelpCenter}
        onClose={() => setShowHelpCenter(false)}
        userRole="shopkeeper"
        isRestaurant={isRestaurant}
        hasEnterprisePlan={hasEnterprisePlan}
        onLaunchGuide={(guideKey) => {
          const guide = (GUIDES as any)[usesGroupedSettings && guideKey === 'settings' ? 'mobileSettings' : guideKey];
          if (guide) {
            setHelpGuide(guide);
          }
        }}
      />

      <AiSupportModal
        visible={showAiModal}
        onClose={() => setShowAiModal(false)}
        onOpenHelpCenter={() => setShowHelpCenter(true)}
      />

      {!user?.parent_user_id && (
        <DataMigrationModal
          visible={showDataMigration}
          onClose={() => setShowDataMigration(false)}
        />
      )}

      {
        helpGuide && (
          <ScreenGuide
            visible={!!helpGuide}
            onClose={() => setHelpGuide(null)}
            title={helpGuide.title}
            steps={helpGuide.steps}
          />
        )
      }

      {showSupportModal && <ContactSupportModal
        visible={showSupportModal}
        onClose={() => setShowSupportModal(false)}
      />}

      <ChangePasswordModal
        visible={showPasswordModal}
        onClose={() => setShowPasswordModal(false)}
        mode={user?.auth_type !== 'email' && !user?.password_set ? 'set' : 'change'}
      />

      <DeleteAccountModal
        visible={showDeleteModal}
        onClose={() => setShowDeleteModal(false)}
      />

      <LanguagePickerModal
        visible={showLanguageModal}
        onClose={() => setShowLanguageModal(false)}
      />

      <AccountSwitcherModal
        visible={showAccountSwitcher}
        onClose={() => setShowAccountSwitcher(false)}
      />

      <RestaurantServiceSettingsModal
        visible={showServiceSettingsModal}
        onClose={() => setShowServiceSettingsModal(false)}
        sector={serviceSector || user?.business_type}
        foodProfile={serviceFoodProfile}
        initialSettings={restaurantServiceSettings}
        onSaved={(saved) => setRestaurantServiceSettings(saved)}
      />

      {feedback ? (
        <View
          pointerEvents="box-none"
          style={{
            position: 'absolute',
            left: Spacing.md,
            right: Spacing.md,
            bottom: insets.bottom + 16,
            zIndex: 50,
          }}
        >
          <View
            style={[
              styles.feedbackBanner,
              {
                marginBottom: 0,
                backgroundColor: colors.card,
                borderColor: feedback.tone === 'success' ? colors.success : colors.danger,
                shadowColor: '#000',
                shadowOpacity: 0.25,
                shadowRadius: 10,
                shadowOffset: { width: 0, height: 4 },
                elevation: 8,
              },
            ]}
          >
            <Ionicons
              name={feedback.tone === 'success' ? 'checkmark-circle' : 'alert-circle'}
              size={20}
              color={feedback.tone === 'success' ? colors.success : colors.danger}
            />
            <Text
              style={[
                styles.feedbackBannerText,
                { color: feedback.tone === 'success' ? colors.success : colors.danger },
              ]}
            >
              {feedback.message}
            </Text>
            <TouchableOpacity
              onPress={() => setFeedback(null)}
              accessibilityLabel="Fermer la notification"
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            >
              <Ionicons name="close" size={18} color={colors.textMuted} />
            </TouchableOpacity>
          </View>
        </View>
      ) : null}

      {/* Sector modal removed  sector is defined at registration */}
    </LinearGradient >
  );
}

const getStyles = (colors: any, glassStyle: any, compact: boolean) => StyleSheet.create({
  gradient: { flex: 1 },
  container: { flex: 1 },
  content: { padding: Spacing.md, paddingTop: Spacing.xxl },
  loadingContainer: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  feedbackBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    borderRadius: BorderRadius.md,
    borderWidth: 1,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    marginBottom: Spacing.md,
  },
  feedbackBannerSuccess: {
    backgroundColor: colors.success + '12',
    borderColor: colors.success + '30',
  },
  feedbackBannerError: {
    backgroundColor: colors.danger + '12',
    borderColor: colors.danger + '30',
  },
  feedbackBannerText: {
    flex: 1,
    fontSize: FontSize.sm,
    fontWeight: '700',
  },
  pageTitle: {
    fontSize: FontSize.xl,
    fontWeight: '700',
    color: colors.text,
    marginBottom: Spacing.lg,
  },
  card: {
    ...glassStyle,
    padding: Spacing.md,
    marginBottom: Spacing.md,
  },
  nestedCard: {
    borderBottomWidth: 1,
    borderBottomColor: colors.divider,
    paddingVertical: Spacing.sm,
  },
  accordionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 56,
    gap: compact ? Spacing.sm : Spacing.md,
  },
  accordionIconWrap: {
    width: compact ? 36 : 42,
    height: compact ? 36 : 42,
    borderRadius: compact ? 18 : 21,
    justifyContent: 'center',
    alignItems: 'center',
  },
  accordionCopy: {
    flex: 1,
    minWidth: 0,
  },
  accordionTitle: {
    fontSize: compact ? FontSize.md : FontSize.lg,
    fontWeight: '700',
    color: colors.text,
  },
  accordionDescription: {
    fontSize: FontSize.xs,
    color: colors.textMuted,
    marginTop: 4,
    lineHeight: 18,
  },
  accordionBody: {
    marginTop: Spacing.md,
    paddingTop: Spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.divider,
  },
  sectionTitle: {
    fontSize: FontSize.md,
    fontWeight: '700',
    color: colors.text,
    marginBottom: Spacing.md,
  },
  subsectionTitle: {
    fontSize: FontSize.md,
    fontWeight: '700',
    color: colors.text,
    marginBottom: Spacing.sm,
  },
  sectionDivider: {
    height: 1,
    backgroundColor: colors.divider,
    marginVertical: Spacing.md,
  },
  metricCard: {
    borderWidth: 1,
    borderColor: colors.divider,
    borderRadius: BorderRadius.md,
    backgroundColor: colors.bgDark + '35',
    padding: Spacing.sm,
  },
  metricLabel: {
    fontSize: FontSize.xs,
    color: colors.textMuted,
    fontWeight: '700',
    marginBottom: 4,
    textTransform: 'uppercase',
  },
  metricValue: {
    fontSize: FontSize.sm,
    color: colors.text,
    fontWeight: '700',
  },
  badge: {
    minWidth: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
  },
  userSection: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
  },
  avatar: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: colors.primary + '30',
    justifyContent: 'center',
    alignItems: 'center',
  },
  avatarText: {
    fontSize: FontSize.xl,
    fontWeight: '700',
    color: colors.primaryLight,
  },
  userInfo: { flex: 1 },
  userName: {
    fontSize: FontSize.lg,
    fontWeight: '700',
    color: colors.text,
  },
  userEmail: {
    fontSize: FontSize.sm,
    color: colors.textSecondary,
    marginTop: 2,
  },
  settingRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: Spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.divider,
  },
  settingInfo: { flex: 1 },
  settingLabel: {
    fontSize: FontSize.md,
    color: colors.text,
  },
  settingDesc: {
    fontSize: FontSize.xs,
    color: colors.textMuted,
    marginTop: 2,
  },
  input: {
    ...glassStyle,
    backgroundColor: colors.bgDark + '50',
    padding: Spacing.md,
    color: colors.text,
    borderRadius: BorderRadius.md,
    width: '100%',
  },
  textArea: {
    minHeight: 96,
    textAlignVertical: 'top',
  },
  aboutRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: Spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.divider,
  },
  aboutLabel: {
    fontSize: FontSize.md,
    color: colors.textSecondary,
  },
  aboutValue: {
    fontSize: FontSize.md,
    color: colors.text,
    fontWeight: '600',
  },
  logoutBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.sm,
    ...glassStyle,
    borderColor: colors.danger + '30',
    padding: Spacing.md,
  },
  supportRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    paddingVertical: Spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.divider,
  },
  supportIconWrapper: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.primary,
    justifyContent: 'center',
    alignItems: 'center',
  },
  logoutText: {
    fontSize: FontSize.md,
    fontWeight: '700',
    color: colors.danger,
  },
  statusDot: {
    width: 12,
    height: 12,
    borderRadius: 6,
  },
  pendingBadge: {
    minWidth: 28,
    height: 28,
    borderRadius: 14,
    justifyContent: 'center' as const,
    alignItems: 'center' as const,
    paddingHorizontal: 6,
  },
  syncButton: {
    flex: 1,
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    gap: Spacing.xs,
    paddingVertical: Spacing.sm,
    borderRadius: BorderRadius.md,
    borderWidth: 1,
    borderColor: colors.divider,
    backgroundColor: colors.glass,
  },
  chip: {
    borderWidth: 1,
    borderColor: colors.divider,
    borderRadius: BorderRadius.full,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    marginRight: Spacing.sm,
    backgroundColor: colors.card,
  },
  chipText: {
    color: colors.textSecondary,
    fontSize: FontSize.sm,
    fontWeight: '600',
  },
  outlineButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.sm,
    paddingVertical: Spacing.sm,
    paddingHorizontal: Spacing.md,
    borderRadius: BorderRadius.md,
    borderWidth: 1,
    borderColor: colors.primary + '40',
    backgroundColor: colors.primary + '12',
  },
  outlineButtonText: {
    fontSize: FontSize.sm,
    fontWeight: '700',
    color: colors.primary,
  },
  toggle: {
    width: 44,
    height: 24,
    borderRadius: 12,
    backgroundColor: colors.bgMid,
    borderWidth: 1,
    borderColor: colors.divider,
    padding: 2,
    justifyContent: 'center',
  },
  toggleActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  toggleCircle: {
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: '#fff',
  },
  toggleCircleActive: {
    alignSelf: 'flex-end',
  },
  dangerZoneCard: {
    borderRadius: BorderRadius.lg,
    backgroundColor: colors.danger + '0F',
    padding: Spacing.md,
  },
});
