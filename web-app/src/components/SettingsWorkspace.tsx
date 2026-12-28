'use client';

import Field, { inputClass, selectClass, textareaClass } from './ui/Field';
import Button from './ui/Button';
import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { applyWebLanguage, SUPPORTED_WEB_LANGUAGES } from '../services/i18n';
import {
    AlertCircle,
    ArrowLeft,
    Bell,
    BookOpen,
    Bot,
    Check,
    ChevronDown,
    ChevronRight,
    Copy,
    CreditCard,
    ExternalLink,
    FileUp,
    Eye,
    EyeOff,
    FileText,
    Globe,
    HelpCircle,
    Link2,
    LogOut,
    Mail,
    MessageSquare,
    Monitor,
    Package,
    Palette,
    Phone,
    Plus,
    Printer,
    QrCode,
    Save,
    Search,
    Settings as SettingsIcon,
    Shield,
    Store,
    Trash2,
    Truck,
    User,
} from 'lucide-react';
import { auth as authApi, ecommerce as ecommerceApi, orangeMoney as orangeMoneyApi, settings as settingsApi, stores as storesApi, userFeatures as userFeaturesApi } from '../services/api';
import type { NotificationContactMap, NotificationPreferences, User as AppUser } from '../services/api';
import ReminderRulesSettings, { ReminderRuleSettings } from './ReminderRulesSettings';
import { getAccessContext, hasPlatformModule } from '../utils/access';
import EcommerceSetupInvitation, { canOfferEcommerceSetupOnWeb } from './EcommerceSetupInvitation';
import EcommerceAppearancePanel from './EcommerceAppearancePanel';
import EcommerceDomainPanel from './EcommerceDomainPanel';
import { publicShopUrl } from '../lib/ecommerceDomain';
import EcommercePaymentSettings from './EcommercePaymentSettings';
import StripeConnectPanel from './StripeConnectPanel';
import type { StripeConnectStatus } from '../services/api';
import DenkmaSettingsPanel from './DenkmaSettingsPanel';
import BoxtalSettingsPanel from './BoxtalSettingsPanel';
import ShippingPromotionsPanel from './ShippingPromotionsPanel';
import MarketingSettingsPanel from './MarketingSettingsPanel';
import CustomerAccountsPanel from './CustomerAccountsPanel';
import CollectionsPoliciesPanel from './CollectionsPoliciesPanel';
import ScaleBarcodeSettingsCard from './ScaleBarcodeSettingsCard';
import ThermalPrinterSettingsCard from './ThermalPrinterSettingsCard';
import TapToPaySettingsCard from './TapToPaySettingsCard';
import InvoiceLegalFields from './InvoiceLegalFields';
import { INVOICE_LEGAL_FIELDS, invoiceLegalPayload, type InvoiceLegalValues } from '../utils/invoiceLegal';
import RestaurantServiceSettingsPanel from './RestaurantServiceSettingsPanel';
import AiConnectionsPanel from './AiConnectionsPanel';
import WhatsAppConsentPanel from './WhatsAppConsentPanel';
import EmailTagsInput from './EmailTagsInput';
import DataMigrationModal from './DataMigrationModal';
import { trWeb, getWebLocale } from '../lib/webText';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/i;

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
    const formatted = value.toLocaleString(getWebLocale(), { minimumFractionDigits: curr === 'XOF' || curr === 'XAF' ? 0 : 2, maximumFractionDigits: 2 });
    if (curr === 'XOF' || curr === 'XAF') return `${formatted} FCFA`;
    if (curr === 'EUR') return `${formatted} €`;
    if (curr === 'USD') return `${formatted} $`;
    if (curr === 'GBP') return `${formatted} £`;
    return `${formatted} ${curr}`;
}

const MODULE_DESCRIPTIONS: Record<string, string> = {
    get stock_management() { return trWeb('web_text.catalogue_produits_quantites_variantes_et_mouvem_1c56da', 'Catalogue produits, quantités, variantes et mouvements de stock.'); },
    get alerts() { return trWeb('web_text.alertes_de_rupture_stock_bas_et_92df18', 'Alertes de rupture, stock bas et anomalies importantes.'); },
    get history() { return trWeb('web_text.journal_chronologique_des_entrees_sorties_et_33bfa0', 'Journal chronologique des entrées, sorties et ajustements.'); },
    get statistics() { return trWeb('web_text.tableaux_de_bord_de_chiffre_d_bf219b', 'Tableaux de bord de chiffre d’affaires, marges et rotations.'); },
    get rules() { return trWeb('web_text.regles_automatiques_d_alerte_et_seuils_ed974b', 'Règles automatiques d’alerte et seuils personnalisés.'); },
    get export() { return trWeb('web_text.exports_csv_excel_et_comptables_des_2fcb18', 'Exports CSV, Excel et comptables des données de la boutique.'); },
    get crm() { return trWeb('web_text.fiches_clients_fidelite_historique_d_achats_a8be3c', 'Fiches clients, fidélité, historique d’achats et dettes.'); },
    get suppliers() { return trWeb('web_text.gestion_des_fournisseurs_commandes_d_achat_3cc8d4', 'Gestion des fournisseurs, commandes d’achat et réceptions.'); },
    get orders() { return trWeb('web_text.suivi_des_commandes_clients_et_ventes_d7954f', 'Suivi des commandes clients et ventes en ligne.'); },
    get accounting() { return trWeb('web_text.journaux_comptables_tva_depenses_et_exports_8966bb', 'Journaux comptables, TVA, dépenses et exports fiscaux.'); },
    get reservations() { return trWeb('web_text.prise_et_suivi_des_reservations_de_b2b903', 'Prise et suivi des réservations de tables.'); },
    get kitchen() { return trWeb('web_text.ecran_de_preparation_cuisine_kds_et_e3f69f', 'Écran de préparation cuisine (KDS) et suivi des tickets.'); },
};

type SettingsWorkspaceProps = {
    user?: AppUser | null;
    onOpenSupport?: () => void;
};

type TabId = 'service' | 'pos_hardware' | 'ecommerce' | 'support' | 'account' | 'organization' | 'notifications' | 'documents' | 'stores' | 'security';

const DEFAULT_NOTIFICATION_CONTACTS: NotificationContactMap = {
    default: [],
    stock: [],
    procurement: [],
    finance: [],
    crm: [],
    operations: [],
    billing: [],
};

const DEFAULT_NOTIFICATION_PREFERENCES: NotificationPreferences = {
    in_app: true,
    push: true,
    email: false,
    minimum_severity_for_push: 'warning',
    minimum_severity_for_email: 'critical',
};

const NOTIFICATION_CONTACT_FIELDS: { key: keyof NotificationContactMap }[] = [
    { key: 'default' },
    { key: 'stock' },
    { key: 'procurement' },
    { key: 'finance' },
    { key: 'crm' },
    { key: 'operations' },
    { key: 'billing' },
];

const CURRENCIES = [
    { code: 'XOF' },
    { code: 'XAF' },
    { code: 'EUR' },
    { code: 'USD' },
    { code: 'GHS' },
    { code: 'NGN' },
    { code: 'MAD' },
    { code: 'TND' },
    { code: 'DZD' },
    { code: 'EGP' },
    { code: 'KES' },
    { code: 'ZAR' },
];

const MODULE_OPTIONS = [
    { key: 'stock_management', showFor: 'all' },
    { key: 'alerts', showFor: 'all' },
    { key: 'history', showFor: 'all' },
    { key: 'statistics', showFor: 'all' },
    { key: 'rules', showFor: 'all' },
    { key: 'export', showFor: 'all' },
    { key: 'crm', showFor: 'all' },
    { key: 'suppliers', showFor: 'all' },
    { key: 'orders', showFor: 'all' },
    { key: 'accounting', showFor: 'all' },
    { key: 'reservations', showFor: 'restaurant' },
    { key: 'kitchen', showFor: 'restaurant' },
];

const TABS: { id: TabId }[] = [
    { id: 'service' },
    { id: 'ecommerce' },
    { id: 'stores' },
    { id: 'organization' },
    { id: 'notifications' },
    { id: 'account' },
    { id: 'support' },
    { id: 'security' },
];

const TAB_ICONS: Record<TabId, React.ComponentType<{ size?: number; className?: string }>> = {
    service: SettingsIcon,
    pos_hardware: Printer,
    documents: FileText,
    ecommerce: Globe,
    stores: Store,
    organization: Monitor,
    notifications: Bell,
    account: User,
    support: HelpCircle,
    security: Shield,
};

const TAB_KEYWORDS: Record<TabId, string[]> = {
    service: ['service', 'table', 'salle', 'comptoir', 'cuisine', 'pin', 'emballage', 'restaurant'],
    get pos_hardware() { return ['caisse', 'materiel', 'matériel', 'imprimante', 'thermique', 'ticket', 'tiroir', 'rj11', 'balance', 'ean', 'lecteur', 'douchette', 'scanner', 'nfc', 'tap to pay', 'sans contact', 'stripe', 'terminal', 'poste']; },
    get documents() { return ['tva', 'taxe', 'ttc', 'ht', 'ticket', 'facture', 'siret', 'ninea', 'rccm', 'avoir', 'prefixe', 'préfixe', 'mentions']; },
    ecommerce: ['site', 'boutique en ligne', 'ecommerce', 'e-commerce', 'domaine', 'dns', 'livraison', 'boxtal', 'denkma', 'promotion', 'stripe', 'wave', 'orange money', 'seo', 'google', 'marketing', 'apparence'],
    get stores() { return ['boutique', 'magasin', 'adresse', 'orange money', 'code marchand', 'qr', 'caisse', 'materiel', 'matériel', 'imprimante', 'thermique', 'tiroir', 'rj11', 'lecteur', 'douchette', 'scanner', 'balance', 'balances', 'ean', 'poste', 'postes', 'nfc', 'tap to pay', 'sans contact', 'documents', 'ticket', 'facture', 'tva', 'fiscalité', 'ia', 'claude', 'chatgpt', 'connexions ia']; },
    get organization() { return ['organisation', 'module', 'rappel', 'equipe', trWeb('web_text.equipe_e85e3a', 'équipe'), 'plan']; },
    notifications: ['notification', 'alerte', 'email', 'e-mail', 'push', 'destinataire'],
    account: ['compte', 'profil', 'nom', 'langue', 'devise', 'facturation', 'abonnement'],
    support: ['support', 'aide', 'ticket', 'litige', 'whatsapp'],
    get security() { return ['securite', trWeb('web_text.securite_6d1300', 'sécurité'), 'mot de passe', 'confidentialite', trWeb('web_text.confidentialite_11cdce', 'confidentialité'), 'cgu', 'deconnexion', trWeb('web_text.deconnexion_5f12ae', 'déconnexion'), 'supprimer', 'reprise', 'import', 'migration', 'excel', 'cahier']; },
};


function ScopeBadge({ label }: { label: string }) {
    return (
        <span className="inline-flex items-center rounded-full border border-primary/20 bg-primary/10 px-3 py-1 text-[11px] font-black uppercase tracking-[0.18em] text-primary">
            {label}
        </span>
    );
}

function SectionCard({
    icon,
    title,
    scope,
    description,
    actionHint,
    collapsibleId,
    open = false,
    onToggle,
    className = '',
    children,
}: {
    icon: React.ReactNode;
    title: string;
    scope?: string;
    description: string;
    actionHint?: string;
    collapsibleId?: string;
    open?: boolean;
    onToggle?: () => void;
    className?: string;
    children: React.ReactNode;
}) {
    const [mounted, setMounted] = useState(open);
    if (open && !mounted) setMounted(true);
    if (collapsibleId) {
        return (
            <section className={`glass-card overflow-hidden ${className}`}>
                <button type="button" onClick={onToggle} aria-expanded={open} className="flex w-full items-center gap-4 px-6 py-5 text-left transition-colors hover:bg-white/[0.04]">
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-primary/15">{icon}</span>
                    <span className="min-w-0 flex-1">
                        <span className="block text-base font-black text-white">{title}</span>
                        <span className="mt-0.5 block truncate text-sm text-slate-400">{description}</span>
                    </span>
                    {scope && <ScopeBadge label={scope} />}
                    <ChevronDown size={20} className={`shrink-0 text-slate-400 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
                </button>
                {mounted ? <div className={open ? 'space-y-6 border-t border-white/10 p-6' : 'hidden'}>{children}</div> : null}
            </section>
        );
    }
    return (
        <section className={`glass-card p-8 ${className}`}>
            <div className="mb-8 flex items-start justify-between gap-4">
                <div className="max-w-3xl">
                    <h3 className="flex items-center gap-3 text-xl font-black text-white">{icon}{title}</h3>
                    <p className="mt-3 text-sm leading-6 text-slate-400">{description}</p>
                    {actionHint && <p className="mt-3 text-xs font-bold uppercase tracking-[0.16em] text-slate-500">{actionHint}</p>}
                </div>
                {scope && <ScopeBadge label={scope} />}
            </div>
            <div className="space-y-6">{children}</div>
        </section>
    );
}

function Notice({ title, text }: { title: string; text: string }) {
    return (
        <div className="rounded-2xl border border-amber-500/20 bg-amber-500/10 p-4">
            <p className="text-sm font-black text-amber-300">{title}</p>
            <p className="mt-1 text-sm leading-6 text-amber-100/80">{text}</p>
        </div>
    );
}

type EcommerceStepId = 'products' | 'collections-policies' | 'appearance' | 'seo' | 'contact' | 'delivery' | 'promotions' | 'payment' | 'domain' | 'customer-accounts' | 'marketing';

// Rubrique repliable des réglages du site : le résumé indique l'état actuel sans avoir à l'ouvrir.
// Le contenu n'est monté qu'à la première ouverture, puis reste monté pour ne perdre aucune saisie.
function EcommerceStep({ stepId, icon, title, summary, incomplete = false, guide, open, hidden = false, onToggle, children }: {
    stepId: EcommerceStepId;
    icon: React.ReactNode;
    title: string;
    summary: string;
    incomplete?: boolean;
    guide?: { todo: string; where: string; impact: string };
    open: boolean;
    hidden?: boolean;
    onToggle: () => void;
    children: React.ReactNode;
}) {
    const [mounted, setMounted] = useState(open);
    if (open && !mounted) setMounted(true);
    return (
        <div id={`ecommerce-step-${stepId}`} className={hidden ? 'hidden' : 'scroll-mt-6 overflow-hidden rounded-2xl border border-white/10 bg-white/[0.03]'}>
            {open ? (
                <div className="space-y-3 px-5 py-4">
                    <button
                        type="button"
                        onClick={onToggle}
                        className="inline-flex items-center gap-1.5 text-xs font-bold text-primary hover:underline"
                    >
                        <ArrowLeft size={14} aria-hidden="true" /> Toutes les rubriques
                    </button>
                    <div className="flex items-center gap-4">
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">{icon}</span>
                        <span className="min-w-0 flex-1">
                            <span className="block text-sm font-black text-white">{title}</span>
                            <span className={`mt-0.5 block truncate text-sm ${incomplete ? 'text-amber-300' : 'text-slate-400'}`}>{summary}</span>
                        </span>
                    </div>
                </div>
            ) : (
                <button type="button" onClick={onToggle} aria-expanded={false} className="flex w-full items-center gap-4 px-5 py-4 text-left transition-colors hover:bg-white/[0.05]">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">{icon}</span>
                    <span className="min-w-0 flex-1">
                        <span className="block text-sm font-black text-white">{title}</span>
                        <span className={`mt-0.5 block truncate text-sm ${incomplete ? 'text-amber-300' : 'text-slate-400'}`}>{summary}</span>
                    </span>
                    <ChevronRight size={18} className="shrink-0 text-slate-400" aria-hidden="true" />
                </button>
            )}
            {mounted ? <div className={open ? 'space-y-5 border-t border-white/10 p-5' : 'hidden'}>
                {guide ? <p className="text-sm text-slate-400">{guide.todo} Visible : {guide.where}</p> : null}
                {children}
            </div> : null}
        </div>
    );
}

function buildEcommerceDraft(next: any) {
    return {
        store_id: next?.store_id || '',
        // Le domaine se gère dans EcommerceDomainPanel : il n'est jamais renvoyé avec ce formulaire.
        contact_email: next?.contact_email || '',
        contact_phone: next?.contact_phone || '',
        contact_address: next?.contact_address || '',
        delivery_info: next?.delivery_info || '',
        seo_title: next?.seo_title || '',
        seo_description: next?.seo_description || '',
        whatsapp_phone: next?.whatsapp_phone || '',
        payment_instructions: next?.payment_instructions || '',
        wave_phone: next?.wave_phone || '',
        wave_name: next?.wave_name || '',
        wave_link: next?.wave_link || '',
        orange_money_phone: next?.orange_money_phone || '',
        orange_money_name: next?.orange_money_name || '',
        orange_money_merchant_code: next?.orange_money_merchant_code || '',
        pay_on_delivery: next?.pay_on_delivery === true,
        reservation_enabled: next?.reservation_enabled !== false,
        unpaid_expiry_hours: next?.unpaid_expiry_hours ?? 24,
        show_out_of_stock_products: Boolean(next?.show_out_of_stock_products),
        show_stock_quantity: next?.show_stock_quantity !== false,
    };
}

export default function SettingsWorkspace({ user, onOpenSupport }: SettingsWorkspaceProps) {
    const { t } = useTranslation();
    const access = getAccessContext(user);
    // Module Fournisseurs coupé par l'admin Stockman : ni interrupteur, ni contact Appro.
    const suppliersModuleOn = hasPlatformModule(user, 'suppliers');
    const canManageOrgSettings = access.isOrgAdmin;
    const canManageBilling = access.isBillingAdmin;
    // Même règle que l'accès web en consultation : Starter et Pro personnalisent l'apparence depuis le mobile.
    const webConsultationOnly = user?.role !== 'admin' && user?.role !== 'superadmin' && user?.role !== 'supplier' && (user?.effective_plan || user?.plan) !== 'enterprise';
    const appearanceReadOnlyMessage = webConsultationOnly
        ? trWeb('web_text.personnalisez_l_apparence_depuis_l_application_6bc7cc', 'Personnalisez l\'apparence depuis l\'application mobile Stockman. L\'édition web, l\'aperçu web et l\'historique des versions sont disponibles avec Enterprise.')
        : trWeb('web_text.l_apparence_ne_peut_pas_etre_bfc000', 'L\'apparence ne peut pas être modifiée pour le moment : votre accès est en lecture seule.');

    const [requestedTab, setRequestedTab] = useState<TabId | null>(null);
    const [loading, setLoading] = useState(true);
    const [banner, setBanner] = useState<{ tone: 'success' | 'error'; message: string } | null>(null);
    const [savingKey, setSavingKey] = useState('');

    const [settings, setSettings] = useState<any>(null);
    const [storeList, setStoreList] = useState<any[]>([]);
    const [editingStore, setEditingStore] = useState<any>(null);
    const [omMerchantCode, setOmMerchantCode] = useState('');
    const [ecommerceSite, setEcommerceSite] = useState<any>(null);
    const ecommercePublicUrl = publicShopUrl(ecommerceSite);
    const [siteUrlCopied, setSiteUrlCopied] = useState(false);
    const [ecommerceDraft, setEcommerceDraft] = useState<any>({});
    const [ecommerceStep, setEcommerceStep] = useState<EcommerceStepId | null>(null);
    const [ecommercePaymentTab, setEcommercePaymentTab] = useState<'online' | 'offline'>('online');
    // État Stripe Connect relu par le panneau carte ; il nourrit le résumé de l'étape Paiement.
    const [stripeStatus, setStripeStatus] = useState<StripeConnectStatus | null>(null);
    // Livraison Boxtal connectée, complète et activée : l'étape livraison est alors validée,
    // même sans consignes de livraison écrites.
    const [boxtalReady, setBoxtalReady] = useState(false);
    const [sector, setSector] = useState('');
    const [foodProfile, setFoodProfile] = useState<string | null>(null);

    const [profileName, setProfileName] = useState('');
    const [language, setLanguage] = useState('fr');
    const [currency, setCurrency] = useState('XOF');
    const [billingContactName, setBillingContactName] = useState('');
    const [billingContactEmail, setBillingContactEmail] = useState('');
    const [notificationPreferences, setNotificationPreferences] = useState<NotificationPreferences>(DEFAULT_NOTIFICATION_PREFERENCES);
    const [notificationContacts, setNotificationContacts] = useState<NotificationContactMap>(DEFAULT_NOTIFICATION_CONTACTS);
    const [storeNotificationContacts, setStoreNotificationContacts] = useState<NotificationContactMap>(DEFAULT_NOTIFICATION_CONTACTS);
    const [reminderRules, setReminderRules] = useState<ReminderRuleSettings>({} as ReminderRuleSettings);
    const [receiptName, setReceiptName] = useState('');
    const [receiptFooter, setReceiptFooter] = useState('');
    const [invoiceName, setInvoiceName] = useState('');
    const [invoiceAddress, setInvoiceAddress] = useState('');
    const [invoiceLabel, setInvoiceLabel] = useState('');
    const [invoicePrefix, setInvoicePrefix] = useState('');
    const [invoiceFooter, setInvoiceFooter] = useState('');
    const [invoicePaymentTerms, setInvoicePaymentTerms] = useState('');
    const [invoiceLegal, setInvoiceLegal] = useState<InvoiceLegalValues>({});
    const [taxEnabled, setTaxEnabled] = useState(false);
    const [taxRate, setTaxRate] = useState(0);
    const [taxMode, setTaxMode] = useState<'ttc' | 'ht'>('ttc');
    const [terminals, setTerminals] = useState<string[]>([]);
    const [newTerminal, setNewTerminal] = useState('');
    const [modulesDraft, setModulesDraft] = useState<Record<string, boolean>>({});
    const [passwordForm, setPasswordForm] = useState({ oldPassword: '', newPassword: '', confirmPassword: '' });
    const [showPasswords, setShowPasswords] = useState({ old: false, next: false, confirm: false });
    const [deletePassword, setDeletePassword] = useState('');
    const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
    const [showMigrationModal, setShowMigrationModal] = useState(false);
    const [deletingAccount, setDeletingAccount] = useState(false);
    const [settingsQuery, setSettingsQuery] = useState('');
    const [openStoreSection, setOpenStoreSection] = useState<string | null>(null);
    const toggleStoreSection = (id: string) => setOpenStoreSection((current) => current === id ? null : id);
    const ecommerceSectionRef = useRef<HTMLDivElement | null>(null);

    const notificationContactFields = NOTIFICATION_CONTACT_FIELDS.filter((field) => field.key !== 'procurement' || suppliersModuleOn).map((field) => ({
        ...field,
        label: t(`settings_workspace.notification_groups.${field.key}.label`),
        description: t(`settings_workspace.notification_groups.${field.key}.description`),
    }));
    const currencies = CURRENCIES.map((currencyOption) => ({
        ...currencyOption,
        label: t(`settings_workspace.currencies.${currencyOption.code}`),
    }));
    const tabs = TABS.filter((tab) => {
        if (tab.id === 'service') {
            return canManageOrgSettings && Boolean(foodProfile || ['restaurant', 'fast_food', 'boulangerie', 'traiteur'].includes(sector));
        }
        if (tab.id === 'pos_hardware') {
            return canManageOrgSettings;
        }
        if (tab.id === 'ecommerce' || tab.id === 'organization' || tab.id === 'documents' || tab.id === 'stores') {
            return canManageOrgSettings;
        }
        return true;
    }).map((tab) => {
        if (tab.id === 'service') {
            return {
                ...tab,
                label: trWeb('web_text.reglages_du_service_eeb76b', 'Réglages du service'),
                description: trWeb('web_text.mode_salle_comptoir_moment_d_encaissement_b6726d', 'Mode salle/comptoir, moment d’encaissement, emballage, délais cuisine et sécurité PIN.'),
            };
        }
        if (tab.id === 'pos_hardware') {
            return {
                ...tab,
                label: trWeb('web_text.materiel_de_caisse_45264a', 'Matériel de caisse'),
                description: trWeb('web_text.imprimante_de_tickets_tiroir_caisse_lecteur_d71443', 'Imprimante de tickets, tiroir-caisse, lecteur de codes-barres, balances et postes.'),
            };
        }
        if (tab.id === 'ecommerce') {
            return {
                ...tab,
                label: trWeb('web_text.site_e_commerce_d00979', 'Site e-commerce'),
                description: trWeb('web_text.mise_en_ligne_apparence_coordonnees_livraison_4a8934', 'Mise en ligne, apparence, coordonnées, livraison, paiement et domaine.'),
            };
        }
        if (tab.id === 'support') {
            return {
                ...tab,
                label: trWeb('web_text.et_9eed32', '{{v0}} et {{v1}}', { v0: (t('support.title')), v1: (t('admin.disputes.title').toLowerCase()) }),
                description: t('settings.help_support'),
            };
        }

        return {
            ...tab,
            label: t(`settings_workspace.tabs.${tab.id}.label`),
            description: t(`settings_workspace.tabs.${tab.id}.description`),
        };
    });
    const activeTab = tabs.find((tab) => tab.id === requestedTab)?.id ?? tabs[0].id;
    const notificationChannelOptions = [
        {
            key: 'in_app',
            label: t('settings_workspace.notifications.personal.channels.in_app.label'),
            desc: t('settings_workspace.notifications.personal.channels.in_app.description'),
        },
        {
            key: 'push',
            label: t('settings_workspace.notifications.personal.channels.push.label'),
            desc: t('settings_workspace.notifications.personal.channels.push.description'),
        },
        {
            key: 'email',
            label: t('settings_workspace.notifications.personal.channels.email.label'),
            desc: t('settings_workspace.notifications.personal.channels.email.description'),
        },
    ] as const;
    const activeStore = storeList.find((store) => store.store_id === user?.active_store_id) || null;
    const ecommerceDirty = Boolean(ecommerceSite) && JSON.stringify(ecommerceDraft) !== JSON.stringify(buildEcommerceDraft(ecommerceSite));
    const ecommerceContactCount = [ecommerceDraft.contact_email, ecommerceDraft.contact_phone, ecommerceDraft.whatsapp_phone, ecommerceDraft.contact_address]
        .filter((value) => (value || '').trim()).length;
    const ecommerceContactSummary = ecommerceContactCount === 0
        ? 'À compléter'
        : ecommerceContactCount === 4
            ? 'Coordonnées complètes'
            : `${ecommerceContactCount} sur 4 ${ecommerceContactCount > 1 ? 'renseignées' : 'renseignée'}`;
    const ecommerceWallets = ecommerceSite?.mobile_money_available === false ? [] : [
        ecommerceSite?.wave_platform_enabled !== false && (ecommerceDraft.wave_phone || '').trim() ? trWeb('web_text.wave_a24d60', 'Wave') : '',
        ecommerceSite?.orange_money_platform_enabled !== false && ((ecommerceDraft.orange_money_phone || '').trim() || (ecommerceDraft.orange_money_merchant_code || '').trim()) ? trWeb('web_text.orange_money_578246', 'Orange Money') : '',
    ].filter(Boolean);
    // Le paiement en ligne Stripe compte dans le résumé comme les comptes Wave et Orange Money : une boutique
    // française carte seule n'est pas « à compléter ». Avant l'ouverture du panneau, l'état vient
    // du site chargé ; ensuite, du statut Stripe relu par le panneau.
    const stripeCardAvailable = stripeStatus ? Boolean(stripeStatus.card_available) : Boolean(ecommerceSite?.stripe_card_available);
    // « À connecter » seulement si la plateforme est ouverte ; avant l'ouverture du panneau,
    // on ne le sait pas encore, l'éligibilité du site suffit à annoncer la carte.
    const stripeEligible = stripeStatus
        ? stripeStatus.eligible && stripeStatus.platform_enabled && stripeStatus.configured
        : Boolean(ecommerceSite?.stripe_connect_eligible);
    const ecommercePaymentParts = [
        stripeCardAvailable ? trWeb('web_text.paiement_en_ligne_stripe_a3eb53', 'Paiement en ligne (Stripe)') : stripeEligible ? trWeb('web_text.stripe_a_connecter_6882da', 'Stripe à connecter') : '',
        ...ecommerceWallets,
        ecommerceDraft.pay_on_delivery === true ? trWeb('web_text.a_la_livraison_0bf67e', 'à la livraison') : '',
    ].filter(Boolean);
    const ecommercePaymentSummary = ecommercePaymentParts.length
        ? ecommercePaymentParts.join(', ')
        : (ecommerceDraft.payment_instructions || '').trim() ? 'Consignes de paiement renseignées' : '';
    const stripeFirst = ecommerceSite?.stripe_connect_eligible !== false;
    const hasMobileMoney = ecommerceSite?.mobile_money_available !== false;
    const hasPrimaryPaymentTab = stripeFirst || hasMobileMoney;
    const toggleEcommerceStep = (step: EcommerceStepId) => setEcommerceStep((current) => (current === step ? null : step));
    const visibleModules = MODULE_OPTIONS.filter((item) => (item.showFor === 'all' || ['restaurant', 'traiteur'].includes(sector)) && (item.key !== 'suppliers' || suppliersModuleOn));

    useEffect(() => {
        void loadSettings();
        // Retour de l'inscription ou de l'espace Stripe : rouvrir l'étape Paiement, où le
        // panneau carte resynchronise son état.
        if (new URLSearchParams(window.location.search).has('stripe_connect')) {
            setRequestedTab('ecommerce');
            setEcommerceStep('payment');
            setEcommercePaymentTab('online');
        }
    }, []);

    // Menu Boutique en ligne : Promotions, Marketing et les autres entrées
    // ouvrent directement leur section, dépliée et amenée à l'écran, au lieu
    // de déposer le commerçant en haut des paramètres de la boutique.
    const scrollToEcommerceStep = (step: EcommerceStepId) => {
        // La section se déplie au rendu suivant et son contenu se charge :
        // on vise l'ancre plusieurs fois pour finir dessus, pas au-dessus.
        [60, 250, 600].forEach((delay) => {
            window.setTimeout(() => {
                document.getElementById(`ecommerce-step-${step}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }, delay);
        });
    };

    const openEcommerceStep = (step: EcommerceStepId) => {
        setRequestedTab('ecommerce');
        setEcommerceStep(step);
        scrollToEcommerceStep(step);
    };

    useEffect(() => {
        const openEcommerceSettings = () => {
            if (!canManageOrgSettings) return;
            setRequestedTab('ecommerce');
            const wantedStep = window.sessionStorage.getItem('settings:ecommerce-step') as EcommerceStepId | null;
            if (wantedStep) {
                // Gardée en session tant que la section n'est pas rendue :
                // l'effet ci-dessous la consomme dès que le site est chargé.
                setEcommerceStep(wantedStep);
                scrollToEcommerceStep(wantedStep);
            } else if (ecommerceSectionRef.current) {
                ecommerceSectionRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
                window.sessionStorage.removeItem('settings:target-section');
            }
        };
        window.addEventListener('settings:open-ecommerce', openEcommerceSettings);
        return () => window.removeEventListener('settings:open-ecommerce', openEcommerceSettings);
    }, [canManageOrgSettings]);

    // Arrivée depuis le menu alors que les réglages n'étaient pas encore
    // montés : la demande en session est consommée ici, section comprise.
    useEffect(() => {
        if (loading || !canManageOrgSettings || typeof window === 'undefined') {
            return;
        }
        if (window.sessionStorage.getItem('settings:target-section') !== 'ecommerce') {
            return;
        }
        setRequestedTab('ecommerce');
        const wantedStep = window.sessionStorage.getItem('settings:ecommerce-step') as EcommerceStepId | null;
        if (wantedStep && !ecommerceSite) {
            return;
        }
        const timer = window.setTimeout(() => {
            if (wantedStep) {
                setEcommerceStep(wantedStep);
                scrollToEcommerceStep(wantedStep);
            } else {
                ecommerceSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }
            window.sessionStorage.removeItem('settings:target-section');
            window.sessionStorage.removeItem('settings:ecommerce-step');
        }, 120);
        return () => window.clearTimeout(timer);
    }, [activeTab, loading, ecommerceSite, canManageOrgSettings]);

    async function loadSettings() {
        setLoading(true);
        try {
            const [res, storesRes, features, ecommerceRes] = await Promise.all([
                settingsApi.get(),
                storesApi.list(),
                userFeaturesApi.get().catch(() => null),
                ecommerceApi.getSite().catch(() => null),
            ]);

            setSettings(res);
            setProfileName(res?.user_name || user?.name || '');
            setLanguage(res?.language || 'fr');
            setCurrency(res?.currency || 'XOF');
            setBillingContactName(res?.billing_contact_name || '');
            setBillingContactEmail(res?.billing_contact_email || '');
            setNotificationPreferences({ ...DEFAULT_NOTIFICATION_PREFERENCES, ...(res?.notification_preferences || {}) });
            setNotificationContacts({ ...DEFAULT_NOTIFICATION_CONTACTS, ...(res?.notification_contacts || {}) });
            setStoreNotificationContacts({ ...DEFAULT_NOTIFICATION_CONTACTS, ...(res?.store_notification_contacts || {}) });
            setReminderRules((res?.reminder_rules || {}) as ReminderRuleSettings);
            setReceiptName(res?.receipt_business_name || '');
            setReceiptFooter(res?.receipt_footer || '');
            setInvoiceName(res?.invoice_business_name || '');
            setInvoiceAddress(res?.invoice_business_address || '');
            setInvoiceLabel(res?.invoice_label || t('settings_workspace.documents.invoice.document_default'));
            setInvoicePrefix(res?.invoice_prefix || 'FAC');
            setInvoiceFooter(res?.invoice_footer || '');
            setInvoicePaymentTerms(res?.invoice_payment_terms || '');
            setInvoiceLegal(Object.fromEntries(INVOICE_LEGAL_FIELDS.map((field) => [
                field.key,
                (res as any)?.[field.key] ?? (field.kind === 'boolean' ? false : ''),
            ])));
            setTaxEnabled(Boolean(res?.tax_enabled));
            setTaxRate(Number(res?.tax_rate || 0));
            setTaxMode(res?.tax_mode || 'ttc');
            setTerminals(res?.terminals || []);
            setModulesDraft(res?.modules || {});
            setStoreList(storesRes || []);
            if (storesRes && storesRes.length === 1) {
                setEditingStore((current: any) => current || { ...storesRes[0] });
            }
            syncEcommerceState(ecommerceRes);
            setSector(features?.sector || '');
            setFoodProfile(features?.food_profile || null);
            orangeMoneyApi.status()
                .then((om) => setOmMerchantCode(om?.merchant_code || ecommerceRes?.orange_money_merchant_code || ''))
                .catch(() => {
                    if (ecommerceRes?.orange_money_merchant_code) {
                        setOmMerchantCode(ecommerceRes.orange_money_merchant_code);
                    }
                });
        } catch (error: any) {
            setBanner({ tone: 'error', message: error?.message || t('settings_workspace.feedback.load_error') });
        } finally {
            setLoading(false);
        }
    }

    async function runSave(key: string, action: () => Promise<void>, successMessage: string) {
        setBanner(null);
        setSavingKey(key);
        try {
            await action();
            setBanner({ tone: 'success', message: successMessage });
            window.setTimeout(() => {
                setBanner((current) => (current?.message === successMessage ? null : current));
            }, 5000);
        } catch (error: any) {
            setBanner({ tone: 'error', message: error?.message || t('settings_workspace.feedback.generic_error') });
        } finally {
            setSavingKey('');
        }
    }

    function syncFromSettings(next: any) {
        setSettings(next);
    }

    function syncEcommerceState(next: any) {
        setEcommerceSite(next);
        setEcommerceDraft(buildEcommerceDraft(next));
    }

    if (loading && !settings) {
        return (
            <div className="flex-1 p-8 flex items-center justify-center bg-background">
                <div className="w-12 h-12 border-4 border-primary/20 border-t-primary rounded-full animate-spin" />
            </div>
        );
    }

    return (
        <div className="custom-scrollbar flex-1 overflow-y-auto bg-background p-8">
            {canOfferEcommerceSetupOnWeb(user) && <EcommerceSetupInvitation
                key={`${user?.user_id}:${user?.active_store_id || ''}`}
                onConfigure={() => { window.dispatchEvent(new Event('settings:open-ecommerce')); }}
            />}
            <header className="mb-8 flex flex-col gap-6 xl:flex-row xl:items-end xl:justify-between">
                <div className="max-w-3xl">
                    <h1 className="text-3xl font-black tracking-tight text-white">{t('settings_workspace.header.title')}</h1>
                    <p className="mt-3 text-sm leading-7 text-slate-400">
                        {t('settings_workspace.header.subtitle')}
                    </p>
                </div>
                <div className="rounded-3xl border border-white/10 bg-white/[0.04] px-5 py-4 text-sm text-slate-300">
                    <p className="font-black text-white">{t('settings_workspace.header.guide_title')}</p>
                    <p className="mt-2 leading-6 text-slate-400">
                        {t('settings_workspace.header.guide_body')}
                    </p>
                </div>
            </header>

            {banner ? (
                <div
                    role="status"
                    className={`fixed bottom-6 right-6 z-50 flex max-w-md items-center gap-3 rounded-2xl border px-4 py-3 text-sm font-semibold shadow-2xl backdrop-blur-md ${
                        banner.tone === 'success'
                            ? 'border-emerald-500/40 bg-emerald-950/90 text-emerald-100'
                            : 'border-rose-500/40 bg-rose-950/90 text-rose-100'
                    }`}
                >
                    <span className="flex-1">{banner.message}</span>
                    <button
                        type="button"
                        onClick={() => setBanner(null)}
                        aria-label={trWeb('web_text.fermer_la_notification_2877c2', 'Fermer la notification')}
                        className="rounded-lg px-1.5 py-0.5 text-xs opacity-70 hover:opacity-100"
                    >
                        ✕
                    </button>
                </div>
            ) : null}

            <div className="mb-6 flex flex-wrap items-center gap-x-6 gap-y-2 rounded-2xl border border-white/10 bg-white/[0.03] px-4 py-3 text-xs text-slate-300">
                <span>
                    <strong className="text-slate-500 uppercase tracking-wider mr-1.5">{trWeb('web_text.compte_c45740', 'Compte')}</strong>
                    {user?.name || settings?.user_name || t('settings_workspace.summary.account.empty_name')}
                </span>
                <span>
                    <strong className="text-slate-500 uppercase tracking-wider mr-1.5">Droits</strong>
                    {canManageOrgSettings
                        ? t('settings_workspace.summary.organization.editable')
                        : t('settings_workspace.summary.organization.read_only')}
                </span>
                <span>
                    <strong className="text-slate-500 uppercase tracking-wider mr-1.5">{trWeb('web_text.boutique_05236d', 'Boutique')}</strong>
                    {activeStore?.name || t('settings_workspace.summary.store.empty')}
                </span>
                {user?.plan ? (
                    <span className="ml-auto rounded-full border border-primary/30 bg-primary/10 px-2.5 py-0.5 text-[10px] font-black uppercase tracking-widest text-primary">
                        {String(user.plan)}
                    </span>
                ) : null}
            </div>

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-[260px_minmax(0,1fr)] lg:items-start">
                <aside className="lg:sticky lg:top-6 space-y-3">
                    <div className="relative">
                        <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
                        <input
                            type="search"
                            value={settingsQuery}
                            onChange={(e) => setSettingsQuery(e.target.value)}
                            placeholder={trWeb('web_text.rechercher_un_reglage_ec7041', 'Rechercher un réglage…')}
                            aria-label={trWeb('web_text.rechercher_un_reglage_ba1857', 'Rechercher un réglage')}
                            className="w-full rounded-2xl border border-white/10 bg-white/[0.04] py-2.5 pl-9 pr-3 text-xs text-white placeholder:text-slate-500 outline-none focus:border-primary/50"
                        />
                    </div>
                    <nav aria-label={trWeb('web_text.sections_des_parametres_1b8ce1', 'Sections des paramètres')} className="flex gap-2 overflow-x-auto pb-1 lg:flex-col lg:overflow-visible lg:pb-0">
                        {tabs
                            .filter((tab) => {
                                const q = settingsQuery.trim().toLowerCase();
                                if (!q) return true;
                                return (
                                    tab.label.toLowerCase().includes(q) ||
                                    tab.description.toLowerCase().includes(q) ||
                                    TAB_KEYWORDS[tab.id].some((kw) => kw.includes(q))
                                );
                            })
                            .map((tab) => {
                                const Icon = TAB_ICONS[tab.id];
                                const active = activeTab === tab.id;
                                return (
                                    <button
                                        key={tab.id}
                                        type="button"
                                        onClick={() => setRequestedTab(tab.id)}
                                        aria-pressed={active}
                                        className={`flex shrink-0 items-center gap-3 rounded-2xl border px-3.5 py-2.5 text-left transition-all lg:w-full ${
                                            active
                                                ? 'border-primary/40 bg-primary/12 text-white'
                                                : 'border-white/5 bg-white/[0.02] text-slate-400 hover:border-white/15 hover:bg-white/[0.05] hover:text-white'
                                        }`}
                                    >
                                        <Icon size={16} className={`shrink-0 ${active ? 'text-primary' : 'text-slate-500'}`} />
                                        <span className="min-w-0 flex-1">
                                            <span className="block truncate text-xs font-black tracking-wide">{tab.label}</span>
                                        </span>
                                        {active && <ChevronRight size={14} className="hidden shrink-0 text-primary lg:block" />}
                                    </button>
                                );
                            })}
                    </nav>
                </aside>

                <div className="flex min-w-0 flex-col gap-6">
                {activeTab === 'stores' && canManageOrgSettings ? (() => {
                    const isEuroZoneHardware = (currency || user?.currency || '').toUpperCase() === 'EUR';
                    return (
                    <SectionCard
                        collapsibleId="hardware" open={openStoreSection === 'hardware'} onToggle={() => toggleStoreSection('hardware')} className="order-3"
                        icon={<Printer size={24} className="text-primary" />}
                        title={isEuroZoneHardware ? trWeb('web_text.materiel_de_caisse_sans_contact_a5954d', 'Matériel de caisse & sans contact') : trWeb('web_text.materiel_de_caisse_45264a', 'Matériel de caisse')}
                        scope={t('settings_workspace.scopes.store')}
                        description={
                            isEuroZoneHardware
                                ? trWeb('web_text.configurez_simplement_vos_equipements_de_caisse_25d95f', 'Configurez simplement vos équipements de caisse : paiement sans contact sur smartphone, imprimante de tickets, tiroir-caisse, lecteur de codes-barres, balances et postes.')
                                : trWeb('web_text.configurez_simplement_vos_equipements_de_caisse_7e5528', 'Configurez simplement vos équipements de caisse : imprimante de tickets, tiroir-caisse, lecteur de codes-barres, balances et postes.')
                        }
                    >
                        {user?.platform_modules?.tap_to_pay_nfc !== false && (
                            <TapToPaySettingsCard
                                onFeedback={(tone, message) => setBanner({ tone, message })}
                                onOpenStripeSettings={() => openEcommerceStep('payment')}
                            />
                        )}
                        {user?.platform_modules?.thermal_printer !== false && (
                            <ThermalPrinterSettingsCard
                                initialConfig={settings?.thermal_printer_config}
                                storeName={receiptName || settings?.receipt_business_name || storeList.find((s: any) => s.store_id === user?.active_store_id)?.name || trWeb('web_text.mon_commerce_77819e', 'Mon commerce')}
                                onSaved={syncFromSettings}
                                onFeedback={(tone, message) => setBanner({ tone, message })}
                            />
                        )}
                        {user?.platform_modules?.scale_barcodes !== false && (
                            <ScaleBarcodeSettingsCard
                                initialConfig={settings?.scale_barcode_config}
                                currency={currency || user?.currency}
                                onSaved={syncFromSettings}
                                onFeedback={(tone, message) => setBanner({ tone, message })}
                            />
                        )}
                        <div className="rounded-2xl border border-white/10 bg-white/5 p-5">
                            <p className="text-sm font-black text-white">{t('settings_workspace.documents.terminals.title')}</p>
                            <p className="mt-2 text-xs leading-5 text-slate-500">{t('settings_workspace.documents.terminals.description')}</p>
                            <div className="mt-4 space-y-3">
                                {terminals.map((terminal, index) => (
                                    <div key={`${terminal}-${index}`} className="flex items-center justify-between rounded-2xl border border-white/10 bg-background/60 px-4 py-3">
                                        <span className="text-sm text-white">{terminal}</span>
                                        <button type="button" onClick={() => setTerminals((current) => current.filter((_, currentIndex) => currentIndex !== index))} className="text-slate-500 transition-colors hover:text-rose-400">
                                            <Trash2 size={16} />
                                        </button>
                                    </div>
                                ))}
                            </div>
                            <div className="mt-4 flex flex-col gap-3 md:flex-row">
                                <input type="text" value={newTerminal} onChange={(event) => setNewTerminal(event.target.value)} className={inputClass} placeholder={t('settings_workspace.documents.terminals.placeholder')} />
                                <button type="button" onClick={() => {
                                    if (!newTerminal.trim()) return;
                                    setTerminals((current) => [...current, newTerminal.trim()]);
                                    setNewTerminal('');
                                }} className="inline-flex items-center justify-center rounded-2xl bg-white/10 px-4 py-3 text-white transition-colors hover:bg-white/15">
                                    <Plus size={18} />
                                </button>
                            </div>
                            <button
                                type="button"
                                onClick={() => void runSave('terminals', async () => {
                                    const updated = await settingsApi.update({ terminals });
                                    syncFromSettings(updated);
                                }, t('settings_workspace.feedback.terminals_saved'))}
                                disabled={savingKey === 'terminals'}
                                className="btn-primary mt-6 inline-flex items-center gap-2 rounded-2xl px-6 py-3 disabled:opacity-50"
                            >
                                <Save size={18} />
                                {savingKey === 'terminals' ? t('settings_workspace.actions.saving') : t('settings_workspace.documents.terminals.submit')}
                            </button>
                        </div>
                    </SectionCard>
                    );
                })() : null}
                {activeTab === 'service' && canManageOrgSettings ? (
                    <RestaurantServiceSettingsPanel
                        sector={sector}
                        foodProfile={foodProfile}
                        onNotify={(tone, message) => setBanner({ tone, message })}
                    />
                ) : null}

                {activeTab === 'support' ? (
                    <SectionCard
                        icon={<HelpCircle size={24} className="text-primary" />}
                        title={trWeb('web_text.et_9eed32', '{{v0}} et {{v1}}', { v0: (t('support.title')), v1: (t('admin.disputes.title').toLowerCase()) })}
                        scope={t('settings_workspace.scopes.user')}
                        description={t('settings.help_support')}
                        actionHint={t('settings.contact_admin_desc')}
                    >
                        <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.04] px-4 py-3 text-sm">
                            <Mail size={16} className="shrink-0 text-primary" />
                            <span className="text-slate-400">{trWeb('web_text.adresse_de_reponse_du_support_237689', 'Adresse de réponse du support :')}</span>
                            <span className="font-bold text-white">{settings?.email || user?.email || trWeb('web_text.non_renseignee_d6a3c5', 'Non renseignée')}</span>
                        </div>
                        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                            <div className="flex flex-col justify-between gap-4 rounded-2xl border border-white/10 bg-white/[0.03] p-5">
                                <div>
                                    <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-primary/15 text-primary">
                                        <HelpCircle size={18} />
                                    </div>
                                    <p className="text-sm font-black text-white">Ticket support</p>
                                    <p className="mt-1 text-xs leading-5 text-slate-400">{trWeb('web_text.ouvrez_une_demande_suivie_avec_notre_96fdb1', 'Ouvrez une demande suivie avec notre équipe technique ou signalez un litige.')}</p>
                                </div>
                                <Button variant="primary" size="sm" type="button" onClick={onOpenSupport} disabled={!onOpenSupport}>
                                    {t('support.newTicket')}
                                </Button>
                            </div>
                            <div className="flex flex-col justify-between gap-4 rounded-2xl border border-white/10 bg-white/[0.03] p-5">
                                <div>
                                    <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-300">
                                        <MessageSquare size={18} />
                                    </div>
                                    <p className="text-sm font-black text-white">WhatsApp Stockman Pro</p>
                                    <p className="mt-1 text-xs leading-5 text-slate-400">{trWeb('web_text.gerez_votre_consentement_whatsapp_juste_en_7d2f17', 'Gérez votre consentement WhatsApp juste en dessous pour échanger directement.')}</p>
                                </div>
                                <span className="text-xs font-bold text-emerald-300">{trWeb('web_text.reglage_ci_dessous_65005c', 'Réglage ci-dessous ↓')}</span>
                            </div>
                            <div className="flex flex-col justify-between gap-4 rounded-2xl border border-white/10 bg-white/[0.03] p-5">
                                <div>
                                    <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-sky-500/15 text-sky-300">
                                        <BookOpen size={18} />
                                    </div>
                                    <p className="text-sm font-black text-white">Guides &amp; Academy</p>
                                    <p className="mt-1 text-xs leading-5 text-slate-400">{trWeb('web_text.retrouvez_nos_modules_de_formation_pas_8abe2a', 'Retrouvez nos modules de formation pas à pas pour maîtriser Stockman.')}</p>
                                </div>
                                <a
                                    href="/academy"
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1.5 text-xs font-bold text-sky-300 hover:underline"
                                >
                                    Ouvrir Stockman Academy
                                    <ExternalLink size={13} />
                                </a>
                            </div>
                        </div>
                        <WhatsAppConsentPanel />
                    </SectionCard>
                ) : null}

                {activeTab === 'account' ? (
                    <>
                        <SectionCard
                            icon={<User size={24} className="text-primary" />}
                            title={t('settings_workspace.account.profile.title')}
                            scope={t('settings_workspace.scopes.user')}
                            description={t('settings_workspace.account.profile.description')}
                            actionHint={t('settings_workspace.account.profile.action_hint')}
                        >
                            <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
                                <Field label={t('settings_workspace.account.profile.full_name_label')} hint={t('settings_workspace.account.profile.full_name_hint')}>
                                    <input
                                        type="text"
                                        value={profileName}
                                        onChange={(event) => setProfileName(event.target.value)}
                                        className={inputClass}
                                    />
                                </Field>
                                <Field label={t('settings_workspace.account.profile.login_email_label')} hint={t('settings_workspace.account.profile.login_email_hint')}>
                                    <input
                                        type="email"
                                        value={settings?.email || user?.email || ''}
                                        disabled
                                        className={`${inputClass} cursor-not-allowed text-slate-500`}
                                    />
                                </Field>
                            </div>
                            <button
                                type="button"
                                onClick={() => void runSave('profile', async () => {
                                    const trimmed = profileName.trim();
                                    if (!trimmed) {
                                        throw new Error(trWeb('web_text.le_nom_complet_ne_peut_pas_0083aa', 'Le nom complet ne peut pas être vide.'));
                                    }
                                    await authApi.updateProfile({ name: trimmed });
                                    setProfileName(trimmed);
                                    setSettings((current: any) => ({ ...current, user_name: trimmed }));
                                }, t('settings_workspace.feedback.profile_saved'))}
                                disabled={savingKey === 'profile' || !profileName.trim()}
                                className="btn-primary inline-flex items-center gap-2 rounded-2xl px-6 py-3 disabled:opacity-50"
                            >
                                <Save size={18} />
                                {savingKey === 'profile' ? t('settings_workspace.actions.saving') : t('settings_workspace.account.profile.submit')}
                            </button>
                        </SectionCard>

                        <SectionCard
                            icon={<Globe size={24} className="text-primary" />}
                            title={t('settings_workspace.account.regional.title')}
                            scope={t('settings_workspace.scopes.user')}
                            description={t('settings_workspace.account.regional.description')}
                            actionHint={t('settings_workspace.account.regional.action_hint')}
                        >
                            <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
                                <Field label={t('settings_workspace.account.regional.language_label')} hint={t('settings_workspace.account.regional.language_hint')}>
                                    <select value={language} onChange={(event) => setLanguage(event.target.value)} className={selectClass}>
                                        {SUPPORTED_WEB_LANGUAGES.map((langOption) => (
                                            <option key={langOption.code} value={langOption.code}>
                                                {t(`settings_workspace.languages.${langOption.code}`, { defaultValue: langOption.label })}
                                            </option>
                                        ))}
                                    </select>
                                </Field>
                                <Field label={t('settings_workspace.account.regional.currency_label')} hint={trWeb('web_text.definie_a_l_inscription_pour_la_58b88d', 'Définie à l’inscription pour la cohérence comptable et de facturation. Contactez le support pour toute demande de changement.')}>
                                    <select value={currency} disabled className={`${selectClass} cursor-not-allowed text-slate-400`}>
                                        {currencies.map((currencyOption) => (
                                            <option key={currencyOption.code} value={currencyOption.code}>{currencyOption.label}</option>
                                        ))}
                                    </select>
                                </Field>
                            </div>
                            <p className="text-xs leading-5 text-slate-400">
                                {trWeb('web_text.la_langue_s_applique_immediatement_a_973006', 'La langue s\'applique immédiatement à votre interface web. La devise du compte est définie à l\'inscription afin de garantir la cohérence comptable et fiscale.')} </p>
                            <button
                                type="button"
                                onClick={() => void runSave('regional', async () => {
                                    const updated = await settingsApi.update({ language });
                                    syncFromSettings(updated);
                                    await applyWebLanguage(language);
                                    setSettings((current: any) => ({ ...current, language }));
                                }, t('settings_workspace.feedback.regional_saved'))}
                                disabled={savingKey === 'regional'}
                                className="btn-primary inline-flex items-center gap-2 rounded-2xl px-6 py-3 disabled:opacity-50"
                            >
                                <Save size={18} />
                                {savingKey === 'regional' ? t('settings_workspace.actions.saving') : t('settings_workspace.account.regional.submit')}
                            </button>
                        </SectionCard>

                        {canManageBilling ? (
                            <SectionCard
                                icon={<Mail size={24} className="text-primary" />}
                                title={t('settings_workspace.account.billing.title')}
                                scope={t('settings_workspace.scopes.account')}
                                description={t('settings_workspace.account.billing.description')}
                                actionHint={t('settings_workspace.account.billing.action_hint')}
                            >
                                <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
                                    <Field label={t('settings_workspace.account.billing.contact_name_label')} hint={t('settings_workspace.account.billing.contact_name_hint')}>
                                        <input
                                            type="text"
                                            value={billingContactName}
                                            onChange={(event) => setBillingContactName(event.target.value)}
                                            className={inputClass}
                                        />
                                    </Field>
                                    <Field label={t('settings_workspace.account.billing.contact_email_label')} hint={t('settings_workspace.account.billing.contact_email_hint')}>
                                        <input
                                            type="email"
                                            value={billingContactEmail}
                                            onChange={(event) => setBillingContactEmail(event.target.value)}
                                            className={inputClass}
                                        />
                                    </Field>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => void runSave('billing', async () => {
                                        const trimmedEmail = billingContactEmail.trim();
                                        if (trimmedEmail && !EMAIL_REGEX.test(trimmedEmail)) {
                                            throw new Error(trWeb('web_text.veuillez_saisir_une_adresse_e_mail_0d5d29', 'Veuillez saisir une adresse e-mail de facturation valide.'));
                                        }
                                        const updated = await settingsApi.update({
                                            billing_contact_name: billingContactName.trim(),
                                            billing_contact_email: trimmedEmail,
                                        });
                                        syncFromSettings(updated);
                                    }, t('settings_workspace.feedback.billing_saved'))}
                                    disabled={savingKey === 'billing'}
                                    className="btn-primary inline-flex items-center gap-2 rounded-2xl px-6 py-3 disabled:opacity-50"
                                >
                                    <Save size={18} />
                                    {savingKey === 'billing' ? t('settings_workspace.actions.saving') : t('settings_workspace.account.billing.submit')}
                                </button>
                            </SectionCard>
                        ) : (
                            <Notice
                                title={t('settings_workspace.account.billing_notice.title')}
                                text={t('settings_workspace.account.billing_notice.text')}
                            />
                        )}
                    </>
                ) : null}

                {activeTab === 'stores' && canManageOrgSettings ? (
                    <SectionCard
                        collapsibleId="tax" open={openStoreSection === 'tax'} onToggle={() => toggleStoreSection('tax')} className="order-7"
                        icon={<SettingsIcon size={24} className="text-primary" />}
                        title={t('settings_workspace.documents.tax.title')}
                        scope={t('settings_workspace.scopes.store')}
                        description={t('settings_workspace.documents.tax.description')}
                    >
                        <div className="rounded-2xl border border-white/10 bg-white/5 p-5">
                            <div className="flex items-center justify-between gap-4">
                                <div>
                                    <p className="text-sm font-black text-white">{t('settings_workspace.documents.tax.title')}</p>
                                    <p className="mt-1 text-xs leading-5 text-slate-400">{t('settings_workspace.documents.tax.description')}</p>
                                </div>
                                <button
                                    type="button"
                                    role="switch"
                                    aria-checked={taxEnabled}
                                    aria-label={t('settings_workspace.documents.tax.title')}
                                    onClick={() => setTaxEnabled((current) => !current)}
                                    className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${taxEnabled ? 'bg-primary' : 'bg-white/15'}`}
                                >
                                    <span className={`absolute top-1 h-4 w-4 rounded-full bg-white shadow transition-transform ${taxEnabled ? 'left-6' : 'left-1'}`} />
                                </button>
                            </div>
                            <div className="mt-5 grid grid-cols-1 gap-6 md:grid-cols-2">
                                <Field label={t('settings_workspace.documents.tax.rate_label')} hint={t('settings_workspace.documents.tax.rate_hint')}>
                                    <input type="number" min="0" max="30" step="0.1" value={taxRate} onChange={(event) => setTaxRate(parseFloat(event.target.value) || 0)} className={inputClass} />
                                    <div className="mt-2 flex flex-wrap gap-2">
                                        {getTvaPresets(
                                            typeof invoiceLegal.invoice_country_code === 'string' && invoiceLegal.invoice_country_code.trim()
                                                ? invoiceLegal.invoice_country_code.trim()
                                                : user?.country_code,
                                            currency || user?.currency,
                                        ).map((preset) => {
                                            const active = Math.abs(taxRate - preset) < 0.01;
                                            return (
                                                <button
                                                    key={preset}
                                                    type="button"
                                                    onClick={() => setTaxRate(preset)}
                                                    className={`rounded-full border px-3 py-1 text-xs font-bold transition-colors ${
                                                        active
                                                            ? 'border-primary/50 bg-primary/15 text-primary'
                                                            : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
                                                    }`}
                                                >
                                                    {preset.toLocaleString(getWebLocale())} %
                                                </button>
                                            );
                                        })}
                                    </div>
                                </Field>
                                <Field label={t('settings_workspace.documents.tax.mode_label')} hint={t('settings_workspace.documents.tax.mode_hint')}>
                                    <div className="grid grid-cols-2 gap-3">
                                        {(['ttc', 'ht'] as const).map((mode) => (
                                            <button key={mode} type="button" onClick={() => setTaxMode(mode)} className={`rounded-2xl border px-4 py-3 text-sm font-black uppercase tracking-[0.16em] transition-all ${taxMode === mode ? 'border-primary/40 bg-primary/10 text-primary' : 'border-white/10 bg-white/5 text-slate-300'}`}>
                                                {t(`settings_workspace.documents.tax.mode_${mode}`)}
                                            </button>
                                        ))}
                                    </div>
                                </Field>
                            </div>
                            {taxEnabled ? (() => {
                                const base = 100;
                                const rate = Math.max(0, Number(taxRate) || 0) / 100;
                                const ht = taxMode === 'ttc' ? base / (1 + rate) : base;
                                const tva = taxMode === 'ttc' ? base - ht : base * rate;
                                const ttc = taxMode === 'ttc' ? base : base + tva;
                                return (
                                    <div className="mt-5 rounded-2xl border border-primary/20 bg-primary/[0.06] p-4 text-xs">
                                        <p className="font-bold text-white">{trWeb('web_text.apercu_sur_un_prix_affiche_de_b1eb7f', 'Aperçu sur un prix affiché de')} {formatMoneySample(base, currency || user?.currency)} ({taxMode.toUpperCase()})</p>
                                        <div className="mt-2 flex flex-wrap gap-x-6 gap-y-1 text-slate-300">
                                            <span>HT : <strong className="text-white">{formatMoneySample(ht, currency || user?.currency)}</strong></span>
                                            <span>TVA ({Number(taxRate || 0).toLocaleString(getWebLocale())} %) : <strong className="text-white">{formatMoneySample(tva, currency || user?.currency)}</strong></span>
                                            <span>TTC : <strong className="text-primary">{formatMoneySample(ttc, currency || user?.currency)}</strong></span>
                                        </div>
                                    </div>
                                );
                            })() : null}
                            <button
                                type="button"
                                onClick={() => void runSave('taxes', async () => {
                                    const updated = await settingsApi.update({ tax_enabled: taxEnabled, tax_rate: taxRate, tax_mode: taxMode });
                                    syncFromSettings(updated);
                                }, t('settings_workspace.feedback.taxes_saved'))}
                                disabled={savingKey === 'taxes'}
                                className="btn-primary mt-6 inline-flex items-center gap-2 rounded-2xl px-6 py-3 disabled:opacity-50"
                            >
                                <Save size={18} />
                                {savingKey === 'taxes' ? t('settings_workspace.actions.saving') : t('settings_workspace.documents.tax.submit')}
                            </button>
                        </div>
                    </SectionCard>
                ) : null}

                {activeTab === 'ecommerce' && canManageOrgSettings ? (
                    <div ref={ecommerceSectionRef}>
                        <SectionCard
                            icon={<Globe size={24} className="text-primary" />}
                            title={trWeb('web_text.site_e_commerce_d00979', 'Site e-commerce')}
                            description={trWeb('web_text.mise_en_ligne_apparence_coordonnees_livraison_4a8934', 'Mise en ligne, apparence, coordonnées, livraison, paiement et domaine.')}
                        >
                            {ecommerceSite ? <>
                            <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-5">
                                <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
                                    <div className="min-w-0">
                                        <p className="flex items-center gap-2 text-sm font-black text-white">
                                            <span className={`h-2.5 w-2.5 rounded-full ${ecommerceSite.enabled ? 'bg-emerald-400' : 'bg-slate-500'}`} aria-hidden="true" />
                                            {ecommerceSite.enabled ? trWeb('web_text.votre_site_est_en_ligne_0314f3', 'Votre site est en ligne') : trWeb('web_text.votre_site_est_hors_ligne_d924e1', 'Votre site est hors ligne')}
                                        </p>
                                        <span className="mt-2 flex flex-wrap items-center gap-2">
                                            <a href={`${ecommercePublicUrl}?preview=1`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 break-all text-sm text-primary hover:underline">
                                                {ecommercePublicUrl}
                                                <ExternalLink size={14} className="shrink-0" aria-hidden="true" />
                                            </a>
                                            <button type="button" onClick={() => { void navigator.clipboard.writeText(ecommercePublicUrl).then(() => setSiteUrlCopied(true)); }} className="inline-flex items-center gap-1 rounded-lg border border-white/15 px-2 py-1 text-xs font-bold text-slate-200 hover:bg-white/10">
                                                <Copy size={13} aria-hidden="true" /> {siteUrlCopied ? trWeb('web_text.copie_b3ae01', 'Copié') : trWeb('web_text.copier_cdd28e', 'Copier')}
                                            </button>
                                        </span>
                                        <p className="mt-2 text-xs leading-5 text-slate-500">
                                            {ecommerceSite.enabled
                                                ? trWeb('web_text.vos_clients_peuvent_consulter_le_catalogue_add9d8', 'Vos clients peuvent consulter le catalogue et passer commande.')
                                                : trWeb('web_text.mettez_le_en_ligne_quand_vous_8eda42', 'Mettez-le en ligne quand vous êtes prêt à recevoir des commandes.')}
                                        </p>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            if (!ecommerceSite.enabled && ecommerceSite.readiness && !ecommerceSite.readiness.ready) {
                                                const first = ecommerceSite.readiness.items.find((item: any) => !item.done);
                                                if (first) openEcommerceStep(first.step as EcommerceStepId);
                                                setBanner({ tone: 'error', message: trWeb('web_text.votre_boutique_n_est_pas_encore_10a808', 'Votre boutique n\'est pas encore prête à vendre : complétez les points de la liste ci-dessous.') });
                                                return;
                                            }
                                            void runSave('ecommerce-enabled', async () => {
                                            const updated = await ecommerceApi.updateSite({ ...ecommerceDraft, enabled: !ecommerceSite.enabled });
                                            syncEcommerceState(updated);
                                            window.dispatchEvent(new Event('ecommerce:changed'));
                                        }, ecommerceSite.enabled ? 'Votre site est hors ligne.' : 'Votre site est en ligne.');
                                        }}
                                        disabled={savingKey === 'ecommerce-enabled'}
                                        className={`shrink-0 rounded-2xl px-5 py-3 text-sm font-black transition-colors disabled:opacity-50 ${ecommerceSite.enabled ? 'bg-white/10 text-slate-200 hover:bg-white/15' : 'bg-primary text-white hover:bg-primary/90'}`}
                                    >
                                        {ecommerceSite.enabled ? 'Mettre hors ligne' : trWeb('web_text.mettre_en_ligne_ead8a6', 'Mettre en ligne')}
                                    </button>
                                </div>
                            </div>

                            {ecommerceDirty && (
                                <div role="alert" className="mb-3 rounded-2xl border border-primary/30 bg-primary/10 p-4">
                                    <p className="text-sm font-bold text-white">{trWeb('web_text.modifications_non_enregistrees_ca4fbc', 'Modifications non enregistrées')}</p>
                                    <p className="mt-1 text-sm text-slate-300">{trWeb('web_text.les_resumes_ci_dessous_montrent_vos_1b942f', 'Les résumés ci-dessous montrent vos modifications, pas encore l’état en ligne. « Mettre en ligne / hors ligne » les enregistre aussi.')}</p>
                                </div>
                            )}
                            {ecommerceStep === null && ecommerceSite.readiness && (
                                <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-5" aria-label={trWeb('web_text.prete_a_vendre_2d2246', 'Prête à vendre')}>
                                    <p className="text-sm font-black text-white">
                                        {ecommerceSite.readiness.ready
                                            ? trWeb('web_text.votre_boutique_est_prete_a_vendre_a5092f', 'Votre boutique est prête à vendre')
                                            : trWeb('web_text.prete_a_vendre_sur_af4b37', 'Prête à vendre : {{v0}} sur {{v1}}', { v0: (ecommerceSite.readiness.done_count), v1: (ecommerceSite.readiness.total_count) })}
                                    </p>
                                    <ul className="mt-3 space-y-2">
                                        {ecommerceSite.readiness.items.map((item: any) => (
                                            <li key={item.key} className="flex items-start gap-3 text-sm">
                                                <span aria-hidden="true" className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-xs font-black ${item.done ? 'bg-emerald-500/20 text-emerald-300' : 'bg-amber-500/20 text-amber-300'}`}>{item.done ? '✓' : '!'}</span>
                                                <span className="flex-1 leading-6 text-slate-300"><strong className="text-white">{item.label}.</strong> {item.detail}</span>
                                                {!item.done && (
                                                    <button type="button" onClick={() => openEcommerceStep(item.step as EcommerceStepId)}
                                                        className="shrink-0 rounded-lg border border-white/15 px-3 py-1.5 text-xs font-bold text-slate-100 hover:bg-white/10">
                                                        {trWeb('web_text.completer_449b50', 'Compléter')} </button>
                                                )}
                                            </li>
                                        ))}
                                    </ul>
                                    {!ecommerceSite.enabled && !ecommerceSite.readiness.ready && (
                                        <p className="mt-3 text-xs leading-5 text-slate-400">{trWeb('web_text.la_mise_en_ligne_s_ouvrira_601c56', 'La mise en ligne s\'ouvrira quand ces points seront complets : vos clients ne doivent pas arriver sur une boutique sans produit, sans paiement ou sans conditions.')}</p>
                                    )}
                                </div>
                            )}
                            <div className="space-y-3">
                                <EcommerceStep
                                    stepId="products"
                                    icon={<Package size={18} />}
                                    title={trWeb('web_text.produits_affiches_ba3f00', 'Produits affichés')}
                                    summary={`${ecommerceDraft.show_out_of_stock_products ? 'ruptures affichées' : 'ruptures masquées'} · ${ecommerceDraft.show_stock_quantity !== false ? 'stock affiché' : 'stock masqué'}`}
                                    guide={{ todo: trWeb('web_text.choisissez_ce_que_vos_clients_voient_632298', 'Choisissez ce que vos clients voient.'), where: "Page boutique et fiches produits.", impact: trWeb('web_text.evite_les_commandes_de_produits_indisponibles_dc2949', 'Évite les commandes de produits indisponibles.') }}
                                    open={ecommerceStep === 'products'}
                                    hidden={ecommerceStep !== null && ecommerceStep !== 'products'}
                                    onToggle={() => toggleEcommerceStep('products')}
                                >
                                    {storeList.length > 1 ? (
                                        <Field label={trWeb('web_text.boutique_liee_b4f219', 'Boutique liée')} hint={trWeb('web_text.les_produits_du_site_proviennent_de_9ff103', 'Les produits du site proviennent de cette boutique.')}>
                                            <select value={ecommerceDraft.store_id || ''} onChange={(event) => setEcommerceDraft((draft: any) => ({ ...draft, store_id: event.target.value }))} className={inputClass}>
                                                {storeList.map((store) => (
                                                    <option key={store.store_id} value={store.store_id}>{store.name}</option>
                                                ))}
                                            </select>
                                        </Field>
                                    ) : null}
                                    <div className="flex items-start justify-between gap-4 rounded-2xl border border-white/10 bg-white/[0.04] p-4">
                                        <div>
                                            <span className="block text-sm font-black text-white">{trWeb('web_text.afficher_les_produits_en_rupture_6116df', 'Afficher les produits en rupture')}</span>
                                            <span className="mt-1 block text-sm leading-6 text-slate-400">{trWeb('web_text.ils_restent_visibles_mais_ne_peuvent_abc1ae', 'Ils restent visibles, mais ne peuvent pas être commandés. Désactivez pour les masquer.')}</span>
                                        </div>
                                        <button
                                            type="button"
                                            role="switch"
                                            aria-checked={Boolean(ecommerceDraft.show_out_of_stock_products)}
                                            aria-label={trWeb('web_text.afficher_les_produits_en_rupture_6116df', 'Afficher les produits en rupture')}
                                            onClick={() => setEcommerceDraft((draft: any) => ({ ...draft, show_out_of_stock_products: !draft.show_out_of_stock_products }))}
                                            className={`relative mt-0.5 h-6 w-11 shrink-0 rounded-full transition-colors ${ecommerceDraft.show_out_of_stock_products ? 'bg-primary' : 'bg-white/15'}`}
                                        >
                                            <span className={`absolute top-1 h-4 w-4 rounded-full bg-white shadow transition-transform ${ecommerceDraft.show_out_of_stock_products ? 'left-6' : 'left-1'}`} />
                                        </button>
                                    </div>
                                    <div className="flex items-start justify-between gap-4 rounded-2xl border border-white/10 bg-white/[0.04] p-4">
                                        <div>
                                            <span className="block text-sm font-black text-white">{trWeb('web_text.afficher_le_nombre_de_pieces_en_f4340a', 'Afficher le nombre de pièces en stock')}</span>
                                            <span className="mt-1 block text-sm leading-6 text-slate-400">{trWeb('web_text.desactivez_pour_afficher_seulement_disponible_sa_439887', 'Désactivez pour afficher seulement « Disponible », sans le nombre exact.')}</span>
                                        </div>
                                        <button
                                            type="button"
                                            role="switch"
                                            aria-checked={ecommerceDraft.show_stock_quantity !== false}
                                            aria-label={trWeb('web_text.afficher_le_nombre_de_pieces_en_f4340a', 'Afficher le nombre de pièces en stock')}
                                            onClick={() => setEcommerceDraft((draft: any) => ({ ...draft, show_stock_quantity: !(draft.show_stock_quantity !== false) }))}
                                            className={`relative mt-0.5 h-6 w-11 shrink-0 rounded-full transition-colors ${ecommerceDraft.show_stock_quantity !== false ? 'bg-primary' : 'bg-white/15'}`}
                                        >
                                            <span className={`absolute top-1 h-4 w-4 rounded-full bg-white shadow transition-transform ${ecommerceDraft.show_stock_quantity !== false ? 'left-6' : 'left-1'}`} />
                                        </button>
                                    </div>
                                </EcommerceStep>

<EcommerceStep
                                    stepId="appearance"
                                    icon={<Palette size={18} />}
                                    title={trWeb('web_text.apparence_80b37d', 'Apparence')}
                                    summary={ecommerceSite.model_name ? trWeb('web_text.modele_5f1ffe', 'Modèle {{v0}}', { v0: (ecommerceSite.model_name) }) : trWeb('web_text.modele_couleurs_textes_et_images_d91242', 'Modèle, couleurs, textes et images')}
                                    guide={{ todo: trWeb('web_text.personnalisez_modele_couleurs_et_textes_c6569e', 'Personnalisez modèle, couleurs et textes.'), where: "Page d'accueil de votre boutique.", impact: trWeb('web_text.une_boutique_claire_inspire_confiance_b6f8f6', 'Une boutique claire inspire confiance.') }}
                                    open={ecommerceStep === 'appearance'}
                                    hidden={ecommerceStep !== null && ecommerceStep !== 'appearance'}
                                    onToggle={() => toggleEcommerceStep('appearance')}
                                >
                                    <EcommerceAppearancePanel
                                        key={`${ecommerceSite.slug}:${user?.user_id || ''}`}
                                        readOnlyMessage={appearanceReadOnlyMessage}
                                        onPublished={() => {
                                            ecommerceApi.getSite()
                                                .then((updated) => {
                                                    syncEcommerceState(updated);
                                                    window.dispatchEvent(new Event('ecommerce:changed'));
                                                })
                                                .catch(() => null);
                                        }}
                                    />
                                </EcommerceStep>

<EcommerceStep
                                    stepId="contact"
                                    icon={<Phone size={18} />}
                                    title={trWeb('web_text.coordonnees_7c309d', 'Coordonnées')}
                                    summary={ecommerceContactSummary}
                                    incomplete={ecommerceContactCount === 0}
                                    guide={{ todo: trWeb('web_text.ajoutez_e_mail_telephone_et_adresse_ace5d5', 'Ajoutez e-mail, téléphone et adresse.'), where: "Pied de page et page contact.", impact: trWeb('web_text.vos_clients_peuvent_vous_joindre_a1012a', 'Vos clients peuvent vous joindre.') }}
                                    open={ecommerceStep === 'contact'}
                                    hidden={ecommerceStep !== null && ecommerceStep !== 'contact'}
                                    onToggle={() => toggleEcommerceStep('contact')}
                                >
                                    <div className="grid gap-4 md:grid-cols-2">
                                        <Field label={trWeb('web_text.e_mail_0d01e2', 'E-mail')} hint={trWeb('web_text.affiche_sur_le_site_recoit_les_ae0212', 'Affiché sur le site ; reçoit les messages des clients.')}>
                                            <input type="email" value={ecommerceDraft.contact_email || ''} onChange={(event) => setEcommerceDraft((draft: any) => ({ ...draft, contact_email: event.target.value }))} className={inputClass} />
                                        </Field>
                                        <Field label={trWeb('web_text.telephone_d3b023', 'Téléphone')} hint={trWeb('web_text.numero_affiche_sur_le_site_f2e575', 'Numéro affiché sur le site.')}>
                                            <input type="tel" value={ecommerceDraft.contact_phone || ''} onChange={(event) => setEcommerceDraft((draft: any) => ({ ...draft, contact_phone: event.target.value }))} className={inputClass} />
                                        </Field>
                                        <Field label={trWeb('web_text.whatsapp_b336fc', 'WhatsApp')} hint={trWeb('web_text.numero_du_bouton_whatsapp_du_site_1ecb61', 'Numéro du bouton WhatsApp du site.')}>
                                            <input type="tel" value={ecommerceDraft.whatsapp_phone || ''} onChange={(event) => setEcommerceDraft((draft: any) => ({ ...draft, whatsapp_phone: event.target.value }))} className={inputClass} />
                                        </Field>
                                        <Field label={trWeb('web_text.adresse_522e14', 'Adresse')} hint={trWeb('web_text.adresse_affichee_dans_contactez_nous_d987d4', 'Adresse affichée dans « Contactez-nous ».')}>
                                            <input value={ecommerceDraft.contact_address || ''} onChange={(event) => setEcommerceDraft((draft: any) => ({ ...draft, contact_address: event.target.value }))} className={inputClass} />
                                        </Field>
                                    </div>
                                </EcommerceStep>

<EcommerceStep
                                    stepId="delivery"
                                    icon={<Truck size={18} />}
                                    title={trWeb('web_text.livraison_5755a8', 'Livraison')}
                                    summary={boxtalReady || ecommerceSite?.boxtal_delivery ? trWeb('web_text.livraison_boxtal_proposee_a_vos_clients_d53621', 'Livraison Boxtal proposée à vos clients') : (ecommerceDraft.delivery_info || '').trim() ? trWeb('web_text.consignes_renseignees_a1b059', 'Consignes renseignées') : trWeb('web_text.consignes_a_completer_9e462d', 'Consignes à compléter')}
                                    incomplete={!boxtalReady && !ecommerceSite?.boxtal_delivery && !(ecommerceDraft.delivery_info || '').trim()}
                                    guide={{ todo: trWeb('web_text.indiquez_zones_delais_et_frais_1c3ad0', 'Indiquez zones, délais et frais.'), where: "Panier et commande.", impact: trWeb('web_text.moins_de_questions_et_d_abandons_8d2ca8', 'Moins de questions et d\'abandons.') }}
                                    open={ecommerceStep === 'delivery'}
                                    hidden={ecommerceStep !== null && ecommerceStep !== 'delivery'}
                                    onToggle={() => toggleEcommerceStep('delivery')}
                                >
                                    <Field label={trWeb('web_text.consignes_de_livraison_c1ae1b', 'Consignes de livraison')} hint={trWeb('web_text.zones_desservies_retrait_delais_et_frais_71325e', 'Zones desservies, retrait, délais et frais.')}>
                                        <textarea value={ecommerceDraft.delivery_info || ''} onChange={(event) => setEcommerceDraft((draft: any) => ({ ...draft, delivery_info: event.target.value }))} rows={3} className={textareaClass} />
                                    </Field>
                                    <DenkmaSettingsPanel
                                        canEdit={canManageOrgSettings && !webConsultationOnly}
                                        readOnlyMessage={webConsultationOnly ? trWeb('web_text.starter_et_pro_connectent_denkma_depuis_47f93c', 'Starter et Pro connectent Denkma depuis l\'application mobile Stockman. La gestion web est disponible avec Enterprise.') : trWeb('web_text.votre_acces_ne_permet_pas_de_e063c3', 'Votre accès ne permet pas de modifier la livraison Denkma.')}
                                        onNotice={(tone, message) => setBanner({ tone, message })}
                                    />
                                    <BoxtalSettingsPanel
                                        canEdit={canManageOrgSettings && !webConsultationOnly}
                                        readOnlyMessage={webConsultationOnly ? trWeb('web_text.starter_et_pro_reglent_la_livraison_71931c', 'Starter et Pro règlent la livraison Boxtal depuis l\'application mobile Stockman. La gestion web est disponible avec Enterprise.') : trWeb('web_text.votre_acces_ne_permet_pas_de_7abb56', 'Votre accès ne permet pas de modifier la livraison Boxtal.')}
                                        onNotice={(tone, message) => setBanner({ tone, message })}
                                        onStatusChange={(status) => setBoxtalReady(Boolean(status?.connected && status.enabled && status.setup_complete))}
                                    />
                                    <ShippingPromotionsPanel
                                        section="shipping"
                                        canEdit={canManageOrgSettings && !webConsultationOnly}
                                        readOnlyMessage={webConsultationOnly ? trWeb('web_text.starter_et_pro_reglent_la_livraison_4ac70e', 'Starter et Pro règlent la livraison depuis l\'application mobile Stockman. La gestion web est disponible avec Enterprise.') : trWeb('web_text.votre_acces_ne_permet_pas_de_e9190c', 'Votre accès ne permet pas de modifier la livraison.')}
                                        onNotice={(tone, message) => setBanner({ tone, message })}
                                    />
                                </EcommerceStep>

<EcommerceStep
                                    stepId="promotions"
                                    icon={<Package size={18} />}
                                    title={trWeb('web_text.promotions_086e09', 'Promotions')}
                                    summary="Codes et remises de votre boutique"
                                    guide={{ todo: trWeb('web_text.creez_un_code_ou_une_remise_66518c', 'Créez un code ou une remise automatique.'), where: "Panier de vos clients.", impact: trWeb('web_text.donner_envie_d_acheter_sans_baisser_035394', 'Donner envie d\'acheter, sans baisser tous vos prix.') }}
                                    open={ecommerceStep === 'promotions'}
                                    hidden={ecommerceStep !== null && ecommerceStep !== 'promotions'}
                                    onToggle={() => toggleEcommerceStep('promotions')}
                                >
                                    <ShippingPromotionsPanel
                                        section="promotions"
                                        canEdit={canManageOrgSettings && !webConsultationOnly}
                                        readOnlyMessage={webConsultationOnly ? trWeb('web_text.starter_et_pro_reglent_les_promotions_06deeb', 'Starter et Pro règlent les promotions depuis l\'application mobile Stockman. La gestion web est disponible avec Enterprise.') : trWeb('web_text.votre_acces_ne_permet_pas_de_721715', 'Votre accès ne permet pas de modifier les promotions.')}
                                        onNotice={(tone, message) => setBanner({ tone, message })}
                                    />
                                </EcommerceStep>

<EcommerceStep
                                    stepId="payment"
                                    icon={<CreditCard size={18} />}
                                    title={trWeb('web_text.paiement_0564e9', 'Paiement')}
                                    summary={ecommercePaymentSummary || trWeb('web_text.a_completer_b06198', 'À compléter')}
                                    incomplete={!ecommercePaymentSummary || (stripeEligible && !stripeCardAvailable && ecommerceWallets.length === 0 && !(ecommerceDraft.payment_instructions || '').trim())}
                                    guide={{ todo: trWeb('web_text.activez_les_moyens_que_vous_acceptez_40b9e1', 'Activez les moyens que vous acceptez.'), where: "Étape de paiement de la commande.", impact: trWeb('web_text.vos_clients_paient_sans_vous_appeler_f6432b', 'Vos clients paient sans vous appeler.') }}
                                    open={ecommerceStep === 'payment'}
                                    hidden={ecommerceStep !== null && ecommerceStep !== 'payment'}
                                    onToggle={() => toggleEcommerceStep('payment')}
                                >
                                    {hasPrimaryPaymentTab && (
                                        <div role="tablist" className="grid grid-cols-2 gap-1.5 rounded-2xl border border-white/10 bg-white/[0.04] p-1">
                                            <button
                                                type="button"
                                                role="tab"
                                                aria-selected={ecommercePaymentTab === 'online'}
                                                onClick={() => setEcommercePaymentTab('online')}
                                                className={`rounded-xl px-3 py-2 text-xs font-bold transition-colors ${ecommercePaymentTab === 'online' ? 'bg-primary text-white' : 'text-slate-300 hover:bg-white/[0.06]'}`}
                                            >
                                                {stripeFirst ? 'Carte (Stripe)' : 'Mobile Money'}
                                            </button>
                                            <button
                                                type="button"
                                                role="tab"
                                                aria-selected={ecommercePaymentTab === 'offline'}
                                                onClick={() => setEcommercePaymentTab('offline')}
                                                className={`rounded-xl px-3 py-2 text-xs font-bold transition-colors ${ecommercePaymentTab === 'offline' ? 'bg-primary text-white' : 'text-slate-300 hover:bg-white/[0.06]'}`}
                                            >
                                                Livraison & stock
                                            </button>
                                        </div>
                                    )}
                                    {stripeFirst && (
                                        <div className={ecommercePaymentTab === 'online' ? 'space-y-4' : 'hidden'}>
                                            <StripeConnectPanel
                                                initialStripeFees={ecommerceSite?.stripe_fees}
                                                onStatusChange={setStripeStatus}
                                                onNotice={(tone, message) => setBanner({ tone, message })}
                                            />
                                        </div>
                                    )}
                                    {hasMobileMoney && (
                                        <div className={ecommercePaymentTab === 'online' ? 'space-y-4' : 'hidden'}>
                                            <EcommercePaymentSettings mode="wallets" draft={ecommerceDraft} mobileMoneyAvailable={ecommerceSite?.mobile_money_available} wavePlatformEnabled={ecommerceSite?.wave_platform_enabled} orangeMoneyPlatformEnabled={ecommerceSite?.orange_money_platform_enabled} onChange={(patch) => setEcommerceDraft((draft: any) => ({ ...draft, ...patch }))} />
                                        </div>
                                    )}
                                    <div className={!hasPrimaryPaymentTab || ecommercePaymentTab === 'offline' ? 'space-y-4' : 'hidden'}>
                                        <EcommercePaymentSettings mode="options" draft={ecommerceDraft} mobileMoneyAvailable={ecommerceSite?.mobile_money_available} wavePlatformEnabled={ecommerceSite?.wave_platform_enabled} orangeMoneyPlatformEnabled={ecommerceSite?.orange_money_platform_enabled} onChange={(patch) => setEcommerceDraft((draft: any) => ({ ...draft, ...patch }))} />
                                    </div>
                                </EcommerceStep>

<EcommerceStep
                                    stepId="domain"
                                    icon={<Link2 size={18} />}
                                    title={trWeb('web_text.nom_de_domaine_3e9e09', 'Nom de domaine')}
                                    summary={ecommerceSite.custom_domain ? `${ecommerceSite.custom_domain}${ecommerceSite.domain_status === 'verified' ? '' : ' · en attente d’activation'}` : 'Adresse Stockman'}
                                    guide={{ todo: trWeb('web_text.gardez_l_adresse_stockman_ou_connectez_8b6d66', 'Gardez l\'adresse Stockman ou connectez votre domaine.'), where: "Adresse que vous partagez à vos clients.", impact: trWeb('web_text.votre_marque_facile_a_retenir_307a8c', 'Votre marque, facile à retenir.') }}
                                    open={ecommerceStep === 'domain'}
                                    hidden={ecommerceStep !== null && ecommerceStep !== 'domain'}
                                    onToggle={() => toggleEcommerceStep('domain')}
                                >
                                    <EcommerceDomainPanel
                                        site={ecommerceSite}
                                        canEdit={canManageOrgSettings && !webConsultationOnly}
                                        canManageDomain={canManageOrgSettings}
                                        readOnlyMessage="Votre accès ne permet pas de modifier le domaine du site."
                                        onSiteChange={(next) => {
                                            setEcommerceSite(next);
                                            window.dispatchEvent(new Event('ecommerce:changed'));
                                        }}
                                        onNotice={(tone, message) => setBanner({ tone, message })}
                                        onOpenAppearance={() => setEcommerceStep('appearance')}
                                    />
                                </EcommerceStep>

<EcommerceStep
                                    stepId="collections-policies"
                                    icon={<Package size={18} />}
                                    title={t('collections_policies.step_title')}
                                    summary="Optionnel · à créer si utile"
                                    guide={{ todo: trWeb('web_text.regroupez_vos_produits_ecrivez_vos_conditions_2d1897', 'Regroupez vos produits ; écrivez vos conditions.'), where: "Menu, pages collections, pied de page.", impact: trWeb('web_text.navigation_claire_regles_visibles_avant_la_469e22', 'Navigation claire, règles visibles avant la commande.') }}
                                    open={ecommerceStep === 'collections-policies'}
                                    hidden={ecommerceStep !== null && ecommerceStep !== 'collections-policies'}
                                    onToggle={() => toggleEcommerceStep('collections-policies')}
                                >
                                    <CollectionsPoliciesPanel
                                        canEdit={canManageOrgSettings && !webConsultationOnly}
                                        readOnlyMessage={webConsultationOnly ? trWeb('web_text.starter_et_pro_reglent_les_collections_d49c78', 'Starter et Pro règlent les collections et les politiques depuis l\'application mobile Stockman. La gestion web est disponible avec Enterprise.') : trWeb('web_text.votre_acces_ne_permet_pas_de_51adbb', 'Votre accès ne permet pas de modifier les collections et les politiques.')}
                                        onNotice={(tone, message) => setBanner({ tone, message })}
                                    />
                                </EcommerceStep>

<EcommerceStep
                                    stepId="customer-accounts"
                                    icon={<Link2 size={18} />}
                                    title={trWeb('web_text.comptes_clients_et_avis_878adf', 'Comptes clients et avis')}
                                    summary="Comptes et avis à régler"
                                    guide={{ todo: trWeb('web_text.activez_les_comptes_moderez_les_avis_72333a', 'Activez les comptes ; modérez les avis.'), where: "Compte client et fiches produits.", impact: trWeb('web_text.fidelite_et_confiance_avis_sous_votre_919761', 'Fidélité et confiance, avis sous votre contrôle.') }}
                                    open={ecommerceStep === 'customer-accounts'}
                                    hidden={ecommerceStep !== null && ecommerceStep !== 'customer-accounts'}
                                    onToggle={() => toggleEcommerceStep('customer-accounts')}
                                >
                                    <CustomerAccountsPanel
                                        canEdit={canManageOrgSettings && !webConsultationOnly}
                                        readOnlyMessage={webConsultationOnly ? trWeb('web_text.starter_et_pro_moderent_les_avis_2ae3a2', 'Starter et Pro modèrent les avis depuis l\'application mobile Stockman. La gestion web est disponible avec Enterprise.') : trWeb('web_text.votre_acces_ne_permet_pas_de_384af5', 'Votre accès ne permet pas de gérer les comptes clients et les avis.')}
                                        onNotice={(tone, message) => setBanner({ tone, message })}
                                    />
                                </EcommerceStep>

<EcommerceStep
                                    stepId="seo"
                                    icon={<Search size={18} />}
                                    title={trWeb('web_text.referencement_google_548f70', 'Référencement Google')}
                                    summary={(ecommerceDraft.seo_title || '').trim() || (ecommerceDraft.seo_description || '').trim() ? trWeb('web_text.personnalise_8504df', 'Personnalisé') : trWeb('web_text.automatique_rien_a_faire_d0295d', 'Automatique · rien à faire')}
                                    guide={{ todo: trWeb('web_text.laissez_en_automatique_ou_personnalisez_1c182c', 'Laissez en automatique ou personnalisez.'), where: "Google et aperçus WhatsApp/Facebook.", impact: trWeb('web_text.votre_boutique_est_plus_facile_a_7de70a', 'Votre boutique est plus facile à trouver.') }}
                                    open={ecommerceStep === 'seo'}
                                    hidden={ecommerceStep !== null && ecommerceStep !== 'seo'}
                                    onToggle={() => toggleEcommerceStep('seo')}
                                >
                                    <p className="text-sm leading-6 text-slate-400">{trWeb('web_text.vide_automatique_depuis_votre_boutique_remplisse_c3cecd', 'Vide = automatique depuis votre boutique. Remplissez seulement pour personnaliser.')}</p>
                                    <Field label={trWeb('web_text.titre_google_fd6622', 'Titre Google')} hint={(ecommerceDraft.seo_title || '').trim() ? trWeb('web_text.120_caracteres_idealement_60_maximum_e05e1c', '{{v0}}/120 caractères, idéalement 60 maximum.', { v0: ((ecommerceDraft.seo_title || '').length) }) : trWeb('web_text.automatique_nom_de_votre_boutique_59cebc', 'Automatique : nom de votre boutique.')}>
                                        <input value={ecommerceDraft.seo_title || ''} maxLength={120} onChange={(event) => setEcommerceDraft((draft: any) => ({ ...draft, seo_title: event.target.value }))} placeholder={ecommerceSite.site_name || ecommerceSite.store_name || trWeb('web_text.nom_de_ma_boutique_994025', 'Nom de ma boutique')} className={inputClass} />
                                    </Field>
                                    <Field label={trWeb('web_text.description_google_d8cf72', 'Description Google')} hint={(ecommerceDraft.seo_description || '').trim() ? trWeb('web_text.320_caracteres_idealement_160_maximum_2391e8', '{{v0}}/320 caractères, idéalement 160 maximum.', { v0: ((ecommerceDraft.seo_description || '').length) }) : trWeb('web_text.automatique_texte_d_accueil_de_votre_806fe2', 'Automatique : texte d’accueil de votre boutique.')}>
                                        <textarea value={ecommerceDraft.seo_description || ''} maxLength={320} rows={3} onChange={(event) => setEcommerceDraft((draft: any) => ({ ...draft, seo_description: event.target.value }))} placeholder={trWeb('web_text.produits_prix_a_jour_et_commande_811a72', 'Produits, prix à jour et commande en ligne.')} className={textareaClass} />
                                    </Field>
                                    <p className="text-sm font-black text-white">{trWeb('web_text.apercu_dans_google_9d00b1', 'Aperçu dans Google')}</p>
                                    <div className="rounded-2xl border border-white/10 bg-white p-4">
                                        <p className="truncate text-xs text-slate-500">{ecommercePublicUrl}</p>
                                        <p className="mt-1 truncate text-base font-medium text-[#1a0dab]">{(ecommerceDraft.seo_title || '').trim() || ecommerceSite.site_name || ecommerceSite.store_name || trWeb('web_text.nom_de_ma_boutique_994025', 'Nom de ma boutique')}</p>
                                        <p className="mt-1 line-clamp-2 text-sm leading-5 text-slate-600">{(ecommerceDraft.seo_description || '').trim() || ecommerceSite.welcome_message || trWeb('web_text.catalogue_en_ligne_prix_et_disponibilite_d39f84', 'Catalogue en ligne, prix et disponibilité à jour, commande en ligne.')}</p>
                                    </div>
                                    <details className="text-xs leading-5 text-slate-500"><summary className="cursor-pointer font-bold text-slate-400">{trWeb('web_text.en_savoir_plus_6b59e1', 'En savoir plus')}</summary><p className="mt-2">{trWeb('web_text.chaque_produit_publie_a_sa_propre_95cdb2', 'Chaque produit publié a sa propre page référencée, avec prix et disponibilité. Plan du site :')} <a href={`${ecommercePublicUrl}/sitemap.xml`} target="_blank" rel="noreferrer" className="text-primary hover:underline">{`${ecommercePublicUrl}/sitemap.xml`}</a></p></details>
                                </EcommerceStep>

<EcommerceStep
                                    stepId="marketing"
                                    icon={<Link2 size={18} />}
                                    title="Marketing & suivi"
                                    summary="Optionnel · vos comptes publicitaires"
                                    open={ecommerceStep === 'marketing'}
                                    hidden={ecommerceStep !== null && ecommerceStep !== 'marketing'}
                                    onToggle={() => toggleEcommerceStep('marketing')}
                                >
                                    <MarketingSettingsPanel
                                        canEdit={canManageOrgSettings && !webConsultationOnly}
                                        readOnlyMessage={webConsultationOnly ? trWeb('web_text.starter_et_pro_reglent_le_marketing_d20dae', 'Starter et Pro règlent le marketing depuis l\'application mobile Stockman. La gestion web est disponible avec Enterprise.') : trWeb('web_text.votre_acces_ne_permet_pas_de_2d1a6f', 'Votre accès ne permet pas de modifier le marketing.')}
                                        onNotice={(tone, message) => setBanner({ tone, message })}
                                    />
                                </EcommerceStep>
                            </div>

                            {ecommerceDirty ? (
                                <div role="status" className="sticky bottom-4 z-10 flex flex-col gap-3 rounded-2xl border border-primary/40 bg-background p-4 shadow-2xl md:flex-row md:items-center md:justify-between">
                                    <p className="text-sm font-semibold text-white">{trWeb('web_text.vous_avez_des_modifications_non_enregistrees_80479b', 'Vous avez des modifications non enregistrées.')}</p>
                                    <div className="flex flex-wrap gap-3">
                                        <button
                                            type="button"
                                            onClick={() => syncEcommerceState(ecommerceSite)}
                                            disabled={savingKey === 'ecommerce-settings'}
                                            className="rounded-2xl bg-white/10 px-5 py-3 text-sm font-black text-slate-200 transition-colors hover:bg-white/15 disabled:opacity-50"
                                        >
                                            {trWeb('web_text.annuler_49ba32', 'Annuler')} </button>
                                        <button
                                            type="button"
                                            onClick={() => void runSave('ecommerce-settings', async () => {
                                                const updated = await ecommerceApi.updateSite({ ...ecommerceDraft, enabled: ecommerceSite.enabled });
                                                syncEcommerceState(updated);
                                                window.dispatchEvent(new Event('ecommerce:changed'));
                                            }, 'Réglages e-commerce enregistrés.')}
                                            disabled={savingKey === 'ecommerce-settings'}
                                            className="btn-primary inline-flex items-center gap-2 rounded-2xl px-6 py-3 disabled:opacity-50"
                                        >
                                            <Save size={18} />
                                            {savingKey === 'ecommerce-settings' ? t('settings_workspace.actions.saving') : trWeb('web_text.enregistrer_f7c8bc', 'Enregistrer')}
                                        </button>
                                    </div>
                                </div>
                            ) : null}
                            </> : (
                                <div className="space-y-3">
                                    <p className="text-sm text-slate-300" role="status">{trWeb('web_text.les_reglages_du_site_n_ont_2cd627', 'Les réglages du site n’ont pas pu être chargés.')}</p>
                                    <button type="button" className="btn-primary" onClick={() => void loadSettings()}>{trWeb('web_text.reessayer_895d41', 'Réessayer')}</button>
                                    <StripeConnectPanel
                                        onStatusChange={setStripeStatus}
                                        onNotice={(tone, message) => setBanner({ tone, message })}
                                    />
                                </div>
                            )}
                        </SectionCard>
                    </div>
                ) : null}

                {activeTab === 'stores' ? (
                    <>
                        {canManageOrgSettings && currency === 'XOF' && ecommerceSite?.mobile_money_available !== false && ecommerceSite?.orange_money_platform_enabled !== false && (
                            <SectionCard
                                collapsibleId="orange-money" open={openStoreSection === 'orange-money'} onToggle={() => toggleStoreSection('orange-money')} className="order-5"
                                icon={<QrCode size={24} className="text-[#FF7900]" />}
                                title="Encaissement Orange Money (Caisse & Boutique)"
                                scope={t('settings_workspace.scopes.organization')}
                                description={trWeb('web_text.branchez_votre_code_marchand_orange_money_10516f', 'Branchez votre code marchand Orange Money Sénégal à 6 chiffres pour encaisser par QR dynamique en caisse physique (POS) et sur votre boutique en ligne.')}
                                actionHint="Synchronisé avec le réglage de paiement de votre boutique en ligne."
                            >
                                <div className="space-y-4">
                                    {(() => {
                                        const omDigits = omMerchantCode.replace(/\D/g, '').slice(0, 6);
                                        const omStatus = omDigits.length === 6 ? 'active' : omDigits.length > 0 ? 'incomplete' : 'empty';
                                        return (
                                            <>
                                                <div className="flex flex-wrap items-center justify-between gap-2">
                                                    <span
                                                        className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${
                                                            omStatus === 'active'
                                                                ? 'border-emerald-500/30 bg-emerald-500/15 text-emerald-200'
                                                                : omStatus === 'incomplete'
                                                                    ? 'border-amber-500/30 bg-amber-500/15 text-amber-200'
                                                                    : 'border-white/15 bg-white/5 text-slate-400'
                                                        }`}
                                                    >
                                                        {omStatus === 'active' ? trWeb('web_text.actif_2eb75f', 'Actif') : omStatus === 'incomplete' ? 'Incomplet' : trWeb('web_text.non_configure_309abd', 'Non configuré')}
                                                    </span>
                                                    <span className="text-xs font-semibold text-slate-400">{omDigits.length}/6 chiffres</span>
                                                </div>
                                                <Field
                                                    label="Code marchand Orange Money (6 chiffres)"
                                                    hint={trWeb('web_text.saisissez_uniquement_les_6_chiffres_de_0608dd', 'Saisissez uniquement les 6 chiffres de votre code marchand Sonatel (laissez vide pour le retirer).')}
                                                    error={omStatus === 'incomplete' ? trWeb('web_text.le_code_marchand_doit_contenir_exactement_de8f6b', 'Le code marchand doit contenir exactement 6 chiffres.') : undefined}
                                                >
                                                    <input
                                                        type="text"
                                                        inputMode="numeric"
                                                        maxLength={6}
                                                        value={omDigits}
                                                        aria-invalid={omStatus === 'incomplete'}
                                                        onChange={(event) => setOmMerchantCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
                                                        placeholder={trWeb('web_text.code_marchand_a_6_chiffres_821fea', 'Code marchand à 6 chiffres')}
                                                        className={inputClass}
                                                    />
                                                </Field>
                                                <button
                                                    type="button"
                                                    onClick={() => void runSave('om-merchant-code', async () => {
                                                        if (omDigits.length > 0 && omDigits.length !== 6) {
                                                            throw new Error(trWeb('web_text.le_code_marchand_orange_money_doit_531c30', 'Le code marchand Orange Money doit contenir exactement 6 chiffres.'));
                                                        }
                                                        const saved = await orangeMoneyApi.updateMerchantCode(omDigits || null);
                                                        setOmMerchantCode(saved.merchant_code || '');
                                                        setEcommerceDraft((current: any) => ({ ...current, orange_money_merchant_code: saved.merchant_code || '' }));
                                                        setEcommerceSite((current: any) => (current ? { ...current, orange_money_merchant_code: saved.merchant_code || null } : current));
                                                    }, 'Code marchand Orange Money enregistré.')}
                                                    disabled={savingKey === 'om-merchant-code' || omStatus === 'incomplete'}
                                                    className="btn-primary inline-flex items-center gap-2 rounded-2xl px-6 py-3 disabled:opacity-50"
                                                >
                                                    <Save size={18} />
                                                    {savingKey === 'om-merchant-code' ? t('settings_workspace.actions.saving') : trWeb('web_text.enregistrer_le_code_marchand_940cef', 'Enregistrer le code marchand')}
                                                </button>
                                            </>
                                        );
                                    })()}
                                </div>
                            </SectionCard>
                        )}
                        {canManageOrgSettings && storeList.length ? (
                            <SectionCard
                                collapsibleId="identity" open={openStoreSection === 'identity'} onToggle={() => toggleStoreSection('identity')} className="order-1"
                                icon={<Store size={24} className="text-primary" />}
                                title={t('settings_workspace.stores.profile.title')}
                                scope={t('settings_workspace.scopes.store')}
                                description={t('settings_workspace.stores.profile.description')}
                                actionHint={t('settings_workspace.stores.profile.action_hint')}
                            >
                                <div className="space-y-3">
                                    {storeList.map((store) => (
                                        <div key={store.store_id} className="overflow-hidden rounded-2xl border border-white/10">
                                            <button
                                                type="button"
                                                onClick={() => setEditingStore(editingStore?.store_id === store.store_id ? null : { ...store })}
                                                className="flex w-full items-center justify-between bg-white/5 px-5 py-4 text-left transition-colors hover:bg-white/10"
                                            >
                                                <div>
                                                    <div className="flex flex-wrap items-center gap-2">
                                                        <p className="text-sm font-black text-white">{store.name}</p>
                                                        {store.store_id === user?.active_store_id ? (
                                                            <span className="rounded-full border border-emerald-500/30 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-emerald-200">
                                                                {trWeb('web_text.boutique_active_e513a5', 'Boutique active')} </span>
                                                        ) : null}
                                                    </div>
                                                    <p className="mt-1 text-xs text-slate-400">{store.address || t('settings_workspace.stores.profile.empty_address')}</p>
                                                </div>
                                                <ChevronRight size={18} className={`text-slate-500 transition-transform ${editingStore?.store_id === store.store_id ? 'rotate-90' : ''}`} />
                                            </button>
                                            {editingStore?.store_id === store.store_id ? (
                                                <div className="space-y-4 border-t border-white/10 bg-white/[0.03] px-5 py-5">
                                                    <Field label={t('settings_workspace.stores.profile.store_name_label')} hint={t('settings_workspace.stores.profile.store_name_hint')}>
                                                        <input type="text" value={editingStore.name || ''} onChange={(event) => setEditingStore((current: any) => ({ ...current, name: event.target.value }))} className={inputClass} />
                                                    </Field>
                                                    <Field label={t('settings_workspace.stores.profile.address_label')} hint={t('settings_workspace.stores.profile.address_hint')}>
                                                        <input type="text" value={editingStore.address || ''} onChange={(event) => setEditingStore((current: any) => ({ ...current, address: event.target.value }))} className={inputClass} />
                                                    </Field>
                                                    <button
                                                        type="button"
                                                        onClick={() => void runSave('store-editor', async () => {
                                                            const updated = await storesApi.update(store.store_id, { name: editingStore.name, address: editingStore.address });
                                                            setStoreList((current) => current.map((item) => item.store_id === store.store_id ? { ...item, ...updated } : item));
                                                            setEditingStore(null);
                                                        }, t('settings_workspace.feedback.store_saved'))}
                                                        disabled={savingKey === 'store-editor'}
                                                        className="btn-primary inline-flex items-center gap-2 rounded-2xl px-6 py-3 disabled:opacity-50"
                                                    >
                                                        <Save size={18} />
                                                        {savingKey === 'store-editor' ? t('settings_workspace.actions.saving') : t('settings_workspace.stores.profile.submit')}
                                                    </button>
                                                </div>
                                            ) : null}
                                        </div>
                                    ))}
                                </div>
                            </SectionCard>
                        ) : null}
                    </>
                ) : null}

                {activeTab === 'stores' ? (
                    canManageOrgSettings ? (
                        <>
                            <SectionCard
                                collapsibleId="documents" open={openStoreSection === 'documents'} onToggle={() => toggleStoreSection('documents')} className="order-4"
                                icon={<Printer size={24} className="text-primary" />}
                                title={t('settings_workspace.documents.receipt.title')}
                                scope={t('settings_workspace.scopes.store')}
                                description={t('settings_workspace.documents.receipt.description')}
                                actionHint={t('settings_workspace.documents.receipt.action_hint')}
                            >
                                <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
                                    <Field label={t('settings_workspace.documents.receipt.business_name_label')} hint={t('settings_workspace.documents.receipt.business_name_hint')}>
                                        <input type="text" value={receiptName} onChange={(event) => setReceiptName(event.target.value)} className={inputClass} />
                                    </Field>
                                    <Field label={t('settings_workspace.documents.receipt.footer_label')} hint={t('settings_workspace.documents.receipt.footer_hint')}>
                                        <input type="text" value={receiptFooter} onChange={(event) => setReceiptFooter(event.target.value)} className={inputClass} />
                                    </Field>
                                </div>
                                <div className="rounded-2xl border border-dashed border-white/15 bg-black/20 p-4 text-center font-mono text-xs text-slate-300">
                                    <p className="text-[10px] font-sans font-bold uppercase tracking-widest text-slate-500">{trWeb('web_text.apercu_en_tete_pied_de_ticket_0aaf17', 'Aperçu en-tête / pied de ticket')}</p>
                                    <p className="mt-2 font-bold text-white">{receiptName.trim() || activeStore?.name || trWeb('web_text.mon_commerce_77819e', 'Mon commerce')}</p>
                                    <p className="mt-3 border-t border-white/10 pt-2 text-slate-400">{receiptFooter.trim() || trWeb('web_text.merci_de_votre_visite_04eb56', 'Merci de votre visite !')}</p>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => void runSave('receipt', async () => {
                                        const updated = await settingsApi.update({ receipt_business_name: receiptName, receipt_footer: receiptFooter });
                                        syncFromSettings(updated);
                                    }, t('settings_workspace.feedback.receipt_saved'))}
                                    disabled={savingKey === 'receipt'}
                                    className="btn-primary inline-flex items-center gap-2 rounded-2xl px-6 py-3 disabled:opacity-50"
                                >
                                    <Save size={18} />
                                    {savingKey === 'receipt' ? t('settings_workspace.actions.saving') : t('settings_workspace.documents.receipt.submit')}
                                </button>
                            </SectionCard>

                            <SectionCard
                                collapsibleId="documents-invoice" open={openStoreSection === 'documents-invoice'} onToggle={() => toggleStoreSection('documents-invoice')} className="order-[41]"
                                icon={<FileText size={24} className="text-primary" />}
                                title={t('settings_workspace.documents.invoice.title')}
                                scope={t('settings_workspace.scopes.store')}
                                description={t('settings_workspace.documents.invoice.description')}
                                actionHint={t('settings_workspace.documents.invoice.action_hint')}
                            >
                                <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
                                    <Field label={t('settings_workspace.documents.invoice.business_name_label')} hint={t('settings_workspace.documents.invoice.business_name_hint')}>
                                        <input type="text" value={invoiceName} onChange={(event) => setInvoiceName(event.target.value)} className={inputClass} />
                                    </Field>
                                    <Field label={t('settings_workspace.documents.invoice.document_label_label')} hint={t('settings_workspace.documents.invoice.document_label_hint')}>
                                        <input type="text" value={invoiceLabel} onChange={(event) => setInvoiceLabel(event.target.value)} className={inputClass} />
                                    </Field>
                                    <Field label={t('settings_workspace.documents.invoice.prefix_label')} hint={t('settings_workspace.documents.invoice.prefix_hint')}>
                                        <input type="text" value={invoicePrefix} onChange={(event) => setInvoicePrefix(event.target.value)} className={inputClass} />
                                        <p className="mt-1.5 text-xs text-slate-400">
                                            {trWeb('web_text.apercu_de_numerotation_0c86d7', 'Aperçu de numérotation :')}{' '}
                                            <span className="font-mono font-bold text-primary">
                                                {(invoicePrefix.trim() || 'FAC').toUpperCase()}-2026-0001
                                            </span>
                                        </p>
                                    </Field>
                                    <Field label={t('settings_workspace.documents.invoice.payment_terms_label')} hint={t('settings_workspace.documents.invoice.payment_terms_hint')}>
                                        <input type="text" value={invoicePaymentTerms} onChange={(event) => setInvoicePaymentTerms(event.target.value)} className={inputClass} />
                                    </Field>
                                    <Field label={t('settings_workspace.documents.invoice.address_label')} hint={t('settings_workspace.documents.invoice.address_hint')}>
                                        <input type="text" value={invoiceAddress} onChange={(event) => setInvoiceAddress(event.target.value)} className={inputClass} />
                                    </Field>
                                    <Field label={t('settings_workspace.documents.invoice.footer_label')} hint={t('settings_workspace.documents.invoice.footer_hint')}>
                                        <input type="text" value={invoiceFooter} onChange={(event) => setInvoiceFooter(event.target.value)} className={inputClass} />
                                    </Field>
                                    <InvoiceLegalFields
                                        values={invoiceLegal}
                                        fallbackCountry={user?.country_code}
                                        onChange={(key, value) => setInvoiceLegal((prev) => ({ ...prev, [key]: value }))}
                                    />
                                </div>
                                <button
                                    type="button"
                                    onClick={() => void runSave('invoice', async () => {
                                        const updated = await settingsApi.update({
                                            invoice_business_name: invoiceName,
                                            invoice_business_address: invoiceAddress,
                                            invoice_label: invoiceLabel,
                                            invoice_prefix: invoicePrefix,
                                            invoice_footer: invoiceFooter,
                                            invoice_payment_terms: invoicePaymentTerms,
                                            ...invoiceLegalPayload(invoiceLegal),
                                        });
                                        syncFromSettings(updated);
                                    }, t('settings_workspace.feedback.invoice_saved'))}
                                    disabled={savingKey === 'invoice'}
                                    className="btn-primary inline-flex items-center gap-2 rounded-2xl px-6 py-3 disabled:opacity-50"
                                >
                                    <Save size={18} />
                                    {savingKey === 'invoice' ? t('settings_workspace.actions.saving') : t('settings_workspace.documents.invoice.submit')}
                                </button>
                            </SectionCard>
                        </>
                    ) : (
                        <Notice
                            title={t('settings_workspace.documents.notice.title')}
                            text={t('settings_workspace.documents.notice.text')}
                        />
                    )
                ) : null}

                {activeTab === 'notifications' ? (
                    <>
                        <SectionCard
                            icon={<Bell size={24} className="text-primary" />}
                            title={t('settings_workspace.notifications.personal.title')}
                            scope={t('settings_workspace.scopes.user')}
                            description={t('settings_workspace.notifications.personal.description')}
                            actionHint={t('settings_workspace.notifications.personal.action_hint')}
                        >
                            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                                {notificationChannelOptions.map((item) => {
                                    const enabled = notificationPreferences[item.key];
                                    return (
                                        <button
                                            key={item.key}
                                            type="button"
                                            onClick={() => setNotificationPreferences((current) => ({ ...current, [item.key]: !enabled }))}
                                            className={`rounded-2xl border p-4 text-left transition-all ${enabled ? 'border-primary/40 bg-primary/10 text-white' : 'border-white/10 bg-white/5 text-slate-300'}`}
                                        >
                                            <p className="text-sm font-black uppercase tracking-[0.16em]">{item.label}</p>
                                            <p className="mt-2 text-xs leading-5 text-slate-400">{item.desc}</p>
                                        </button>
                                    );
                                })}
                            </div>
                            <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
                                <Field label={t('settings_workspace.notifications.personal.push_severity_label')} hint={t('settings_workspace.notifications.personal.push_severity_hint')}>
                                    <select
                                        value={notificationPreferences.minimum_severity_for_push}
                                        onChange={(event) => setNotificationPreferences((current) => ({ ...current, minimum_severity_for_push: event.target.value as NotificationPreferences['minimum_severity_for_push'] }))}
                                        className={selectClass}
                                    >
                                        <option value="info">{t('settings_workspace.notifications.personal.severity.info')}</option>
                                        <option value="warning">{t('settings_workspace.notifications.personal.severity.warning')}</option>
                                        <option value="critical">{t('settings_workspace.notifications.personal.severity.critical')}</option>
                                    </select>
                                </Field>
                                <Field label={t('settings_workspace.notifications.personal.email_severity_label')} hint={t('settings_workspace.notifications.personal.email_severity_hint')}>
                                    <select
                                        value={notificationPreferences.minimum_severity_for_email}
                                        onChange={(event) => setNotificationPreferences((current) => ({ ...current, minimum_severity_for_email: event.target.value as NotificationPreferences['minimum_severity_for_email'] }))}
                                        className={selectClass}
                                    >
                                        <option value="info">{t('settings_workspace.notifications.personal.severity.info')}</option>
                                        <option value="warning">{t('settings_workspace.notifications.personal.severity.warning')}</option>
                                        <option value="critical">{t('settings_workspace.notifications.personal.severity.critical')}</option>
                                    </select>
                                </Field>
                            </div>
                            <button
                                type="button"
                                onClick={() => void runSave('personal-notifications', async () => {
                                    const updated = await settingsApi.update({
                                        push_notifications: notificationPreferences.push,
                                        notification_preferences: notificationPreferences,
                                    });
                                    syncFromSettings(updated);
                                }, t('settings_workspace.feedback.personal_notifications_saved'))}
                                disabled={savingKey === 'personal-notifications'}
                                className="btn-primary inline-flex items-center gap-2 rounded-2xl px-6 py-3 disabled:opacity-50"
                            >
                                <Save size={18} />
                                {savingKey === 'personal-notifications' ? t('settings_workspace.actions.saving') : t('settings_workspace.notifications.personal.submit')}
                            </button>
                        </SectionCard>

                        {canManageOrgSettings ? (
                            <>
                                <SectionCard
                                    icon={<Mail size={24} className="text-primary" />}
                                    title={t('settings_workspace.notifications.organization.title')}
                                    scope={t('settings_workspace.scopes.account')}
                                    description={t('settings_workspace.notifications.organization.description')}
                                    actionHint={t('settings_workspace.notifications.organization.action_hint')}
                                >
                                    <div className="grid grid-cols-1 gap-5">
                                        {notificationContactFields.map((field) => (
                                            <Field key={field.key} label={field.label} hint={field.description}>
                                                <EmailTagsInput
                                                    emails={notificationContacts[field.key] || []}
                                                    onChange={(emails) => setNotificationContacts((current) => ({ ...current, [field.key]: emails }))}
                                                    placeholder={t('settings_workspace.notifications.organization.placeholder')}
                                                    ariaLabel={field.label}
                                                />
                                            </Field>
                                        ))}
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => void runSave('org-notifications', async () => {
                                            const updated = await settingsApi.update({ notification_contacts: notificationContacts });
                                            syncFromSettings(updated);
                                        }, t('settings_workspace.feedback.org_recipients_saved'))}
                                        disabled={savingKey === 'org-notifications'}
                                        className="btn-primary inline-flex items-center gap-2 rounded-2xl px-6 py-3 disabled:opacity-50"
                                    >
                                        <Save size={18} />
                                        {savingKey === 'org-notifications' ? t('settings_workspace.actions.saving') : t('settings_workspace.notifications.organization.submit')}
                                    </button>
                                </SectionCard>

                                {activeStore ? (
                                    <SectionCard
                                        icon={<Store size={24} className="text-primary" />}
                                        title={t('settings_workspace.notifications.store.title', { store: activeStore.name })}
                                        scope={t('settings_workspace.scopes.store')}
                                        description={t('settings_workspace.notifications.store.description')}
                                        actionHint={t('settings_workspace.notifications.store.action_hint')}
                                    >
                                        <div className="grid grid-cols-1 gap-5">
                                            {notificationContactFields.map((field) => (
                                                <Field key={field.key} label={field.label} hint={field.description}>
                                                    <EmailTagsInput
                                                        emails={storeNotificationContacts[field.key] || []}
                                                        onChange={(emails) => setStoreNotificationContacts((current) => ({ ...current, [field.key]: emails }))}
                                                        placeholder={t('settings_workspace.notifications.store.placeholder')}
                                                        ariaLabel={field.label}
                                                    />
                                                </Field>
                                            ))}
                                        </div>
                                        <button
                                            type="button"
                                            onClick={() => void runSave('store-notifications', async () => {
                                                const updated = await settingsApi.update({ store_notification_contacts: storeNotificationContacts });
                                                syncFromSettings(updated);
                                            }, t('settings_workspace.feedback.store_recipients_saved'))}
                                            disabled={savingKey === 'store-notifications'}
                                            className="btn-primary inline-flex items-center gap-2 rounded-2xl px-6 py-3 disabled:opacity-50"
                                        >
                                            <Save size={18} />
                                            {savingKey === 'store-notifications' ? t('settings_workspace.actions.saving') : t('settings_workspace.notifications.store.submit')}
                                        </button>
                                    </SectionCard>
                                ) : null}
                            </>
                        ) : null}
                    </>
                ) : null}

                {activeTab === 'organization' ? (
                    canManageOrgSettings ? (
                        <>
                            <SectionCard
                                icon={<Eye size={24} className="text-primary" />}
                                title={t('settings_workspace.organization.modules.title')}
                                scope={t('settings_workspace.scopes.account')}
                                description={t('settings_workspace.organization.modules.description')}
                                actionHint={t('settings_workspace.organization.modules.action_hint')}
                            >
                                <div className="space-y-3">
                                    {visibleModules.map((module) => {
                                        const enabled = modulesDraft[module.key] !== false;
                                        return (
                                            <div key={module.key} className="flex items-center justify-between gap-4 rounded-2xl border border-white/10 bg-white/5 px-4 py-3.5">
                                                <div className="min-w-0">
                                                    <p className="text-sm font-bold text-white">{t(`settings_workspace.modules.${module.key}`)}</p>
                                                    {MODULE_DESCRIPTIONS[module.key] ? (
                                                        <p className="mt-0.5 text-xs text-slate-400">{MODULE_DESCRIPTIONS[module.key]}</p>
                                                    ) : null}
                                                </div>
                                                <button
                                                    type="button"
                                                    role="switch"
                                                    aria-checked={enabled}
                                                    aria-label={t(`settings_workspace.modules.${module.key}`)}
                                                    onClick={() => setModulesDraft((current) => ({ ...current, [module.key]: !enabled }))}
                                                    className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${enabled ? 'bg-primary' : 'bg-white/15'}`}
                                                >
                                                    <span className={`absolute top-1 h-4 w-4 rounded-full bg-white shadow transition-transform ${enabled ? 'left-6' : 'left-1'}`} />
                                                </button>
                                            </div>
                                        );
                                    })}
                                </div>
                                <button
                                type="button"
                                onClick={() => void runSave('modules', async () => {
                                    const updated = await settingsApi.update({ modules: modulesDraft });
                                    syncFromSettings(updated);
                                }, t('settings_workspace.feedback.modules_saved'))}
                                disabled={savingKey === 'modules'}
                                className="btn-primary inline-flex items-center gap-2 rounded-2xl px-6 py-3 disabled:opacity-50"
                            >
                                <Save size={18} />
                                {savingKey === 'modules' ? t('settings_workspace.actions.saving') : t('settings_workspace.organization.modules.submit')}
                            </button>
                        </SectionCard>

                        <SectionCard
                            icon={<Bell size={24} className="text-primary" />}
                            title={t('settings_workspace.organization.reminders.title')}
                            scope={t('settings_workspace.scopes.account')}
                            description={t('settings_workspace.organization.reminders.description')}
                            actionHint={t('settings_workspace.organization.reminders.action_hint')}
                        >
                            <ReminderRulesSettings
                                rules={reminderRules}
                                onUpdate={setReminderRules}
                                currency={currency || user?.currency}
                                suppliersEnabled={suppliersModuleOn}
                            />
                            <button
                                type="button"
                                onClick={() => void runSave('reminders', async () => {
                                    const updated = await settingsApi.update({ reminder_rules: reminderRules });
                                    syncFromSettings(updated);
                                }, t('settings_workspace.feedback.reminders_saved'))}
                                disabled={savingKey === 'reminders'}
                                className="btn-primary inline-flex items-center gap-2 rounded-2xl px-6 py-3 disabled:opacity-50"
                            >
                                <Save size={18} />
                                {savingKey === 'reminders' ? t('settings_workspace.actions.saving') : t('settings_workspace.organization.reminders.submit')}
                            </button>
                        </SectionCard>
                    </>
                ) : (
                    <Notice
                        title={t('settings_workspace.organization.notice.title')}
                        text={t('settings_workspace.organization.notice.text')}
                    />
                )
            ) : null}

                {activeTab === 'stores' && canManageOrgSettings ? (
                    <SectionCard
                        collapsibleId="ai-connections" open={openStoreSection === 'ai-connections'} onToggle={() => toggleStoreSection('ai-connections')} className="order-8"
                        icon={<Bot size={24} className="text-primary" />}
                        title={t('ai_connections.title', 'Connexions IA')}
                        scope={t('settings_workspace.scopes.store', 'Boutique')}
                        description={t('ai_connections.description', 'Autorisez Claude ou un autre client IA à travailler sur une seule boutique, avec des droits séparés en lecture et en écriture.')}
                        actionHint={t('ai_connections.action_hint', 'Révocation immédiate à tout moment.')}
                    >
                        <AiConnectionsPanel onNotice={(message, tone) => setBanner({ tone: tone || 'success', message })} />
                    </SectionCard>
                ) : null}

                {activeTab === 'security' ? (
                    <>
                        <SectionCard
                            icon={<Shield size={24} className="text-primary" />}
                            title={t('settings_workspace.security.password.title')}
                            scope={t('settings_workspace.scopes.user')}
                            description={t('settings_workspace.security.password.description')}
                            actionHint={t('settings_workspace.security.password.action_hint')}
                        >
                            <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
                                <Field label={t('settings_workspace.security.password.current_label')} hint={t('settings_workspace.security.password.current_hint')}>
                                    <div className="relative">
                                        <input
                                            type={showPasswords.old ? 'text' : 'password'}
                                            value={passwordForm.oldPassword}
                                            onChange={(event) => setPasswordForm((current) => ({ ...current, oldPassword: event.target.value }))}
                                            className={`${inputClass} pr-10`}
                                        />
                                        <button
                                            type="button"
                                            onClick={() => setShowPasswords((current) => ({ ...current, old: !current.old }))}
                                            aria-label={showPasswords.old ? trWeb('web_text.masquer_le_mot_de_passe_actuel_d438a0', 'Masquer le mot de passe actuel') : trWeb('web_text.afficher_le_mot_de_passe_actuel_321f4d', 'Afficher le mot de passe actuel')}
                                            className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
                                        >
                                            {showPasswords.old ? <EyeOff size={16} /> : <Eye size={16} />}
                                        </button>
                                    </div>
                                </Field>
                                <Field label={t('settings_workspace.security.password.new_label')} hint={t('settings_workspace.security.password.new_hint')}>
                                    <div className="relative">
                                        <input
                                            type={showPasswords.next ? 'text' : 'password'}
                                            value={passwordForm.newPassword}
                                            onChange={(event) => setPasswordForm((current) => ({ ...current, newPassword: event.target.value }))}
                                            className={`${inputClass} pr-10`}
                                        />
                                        <button
                                            type="button"
                                            onClick={() => setShowPasswords((current) => ({ ...current, next: !current.next }))}
                                            aria-label={showPasswords.next ? trWeb('web_text.masquer_le_nouveau_mot_de_passe_a7e032', 'Masquer le nouveau mot de passe') : trWeb('web_text.afficher_le_nouveau_mot_de_passe_a15f22', 'Afficher le nouveau mot de passe')}
                                            className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
                                        >
                                            {showPasswords.next ? <EyeOff size={16} /> : <Eye size={16} />}
                                        </button>
                                    </div>
                                </Field>
                                <Field label={t('settings_workspace.security.password.confirm_label')} hint={t('settings_workspace.security.password.confirm_hint')}>
                                    <div className="relative">
                                        <input
                                            type={showPasswords.confirm ? 'text' : 'password'}
                                            value={passwordForm.confirmPassword}
                                            onChange={(event) => setPasswordForm((current) => ({ ...current, confirmPassword: event.target.value }))}
                                            className={`${inputClass} pr-10`}
                                        />
                                        <button
                                            type="button"
                                            onClick={() => setShowPasswords((current) => ({ ...current, confirm: !current.confirm }))}
                                            aria-label={showPasswords.confirm ? trWeb('web_text.masquer_la_confirmation_1b9123', 'Masquer la confirmation') : trWeb('web_text.afficher_la_confirmation_aafb6e', 'Afficher la confirmation')}
                                            className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
                                        >
                                            {showPasswords.confirm ? <EyeOff size={16} /> : <Eye size={16} />}
                                        </button>
                                    </div>
                                </Field>
                            </div>
                            <div className="flex flex-wrap gap-x-6 gap-y-2 text-xs">
                                <span className={`inline-flex items-center gap-1.5 font-semibold ${passwordForm.newPassword.length >= 8 ? 'text-emerald-300' : 'text-slate-400'}`}>
                                    {passwordForm.newPassword.length >= 8 ? <Check size={14} /> : <AlertCircle size={14} />}
                                    {trWeb('web_text.au_moins_8_caracteres_748180', 'Au moins 8 caractères')} </span>
                                <span className={`inline-flex items-center gap-1.5 font-semibold ${passwordForm.confirmPassword && passwordForm.newPassword === passwordForm.confirmPassword ? 'text-emerald-300' : passwordForm.confirmPassword ? 'text-rose-400' : 'text-slate-400'}`}>
                                    {passwordForm.confirmPassword && passwordForm.newPassword === passwordForm.confirmPassword ? <Check size={14} /> : <AlertCircle size={14} />}
                                    {trWeb('web_text.les_deux_mots_de_passe_correspondent_0882ed', 'Les deux mots de passe correspondent')} </span>
                            </div>
                            <button
                                type="button"
                                onClick={() => void runSave('password', async () => {
                                    if (passwordForm.newPassword.length < 8) {
                                        throw new Error(trWeb('web_text.le_nouveau_mot_de_passe_doit_b0219c', 'Le nouveau mot de passe doit contenir au moins 8 caractères.'));
                                    }
                                    if (passwordForm.newPassword !== passwordForm.confirmPassword) {
                                        throw new Error(t('settings_workspace.feedback.password_mismatch'));
                                    }
                                    await authApi.changePassword({ old_password: passwordForm.oldPassword, new_password: passwordForm.newPassword });
                                    setPasswordForm({ oldPassword: '', newPassword: '', confirmPassword: '' });
                                    setShowPasswords({ old: false, next: false, confirm: false });
                                }, t('settings_workspace.feedback.password_saved'))}
                                disabled={
                                    savingKey === 'password'
                                    || !passwordForm.oldPassword
                                    || passwordForm.newPassword.length < 8
                                    || passwordForm.newPassword !== passwordForm.confirmPassword
                                }
                                className="btn-primary inline-flex items-center gap-2 rounded-2xl px-6 py-3 disabled:opacity-50"
                            >
                                <Save size={18} />
                                {savingKey === 'password' ? t('settings_workspace.actions.saving') : t('settings_workspace.security.password.submit')}
                            </button>
                        </SectionCard>

                        <SectionCard
                            icon={<FileText size={24} className="text-primary" />}
                            title={trWeb('web_text.mentions_legales_414291', 'Mentions légales')}
                            scope={t('settings_workspace.scopes.user')}
                            description={trWeb('web_text.consultez_les_conditions_generales_d_utilisation_b6f937', 'Consultez les conditions générales d\'utilisation et la politique de confidentialité de Stockman.')}
                            actionHint="Ces documents sont mis à jour régulièrement."
                        >
                            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                                <a
                                    href="/terms"
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="flex items-center gap-3 rounded-2xl border border-white/10 bg-white/5 px-5 py-4 text-left transition-colors hover:border-primary/40 hover:bg-primary/5"
                                >
                                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10">
                                        <FileText size={18} className="text-primary" />
                                    </div>
                                    <div>
                                        <p className="text-sm font-black text-white">{trWeb('web_text.conditions_generales_e01276', 'Conditions Générales')}</p>
                                        <p className="mt-0.5 text-xs text-slate-500">{trWeb('web_text.cgu_mdash_lire_le_document_5f855e', 'CGU &mdash; Lire le document')}</p>
                                    </div>
                                    <ChevronRight size={16} className="ml-auto text-slate-500" />
                                </a>
                                <a
                                    href="/privacy"
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="flex items-center gap-3 rounded-2xl border border-white/10 bg-white/5 px-5 py-4 text-left transition-colors hover:border-primary/40 hover:bg-primary/5"
                                >
                                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10">
                                        <Eye size={18} className="text-primary" />
                                    </div>
                                    <div>
                                        <p className="text-sm font-black text-white">{trWeb('web_text.politique_de_confidentialite_a8ebb0', 'Politique de Confidentialité')}</p>
                                        <p className="mt-0.5 text-xs text-slate-500">{trWeb('web_text.vie_privee_mdash_lire_le_document_cb31f7', 'Vie privée &mdash; Lire le document')}</p>
                                    </div>
                                    <ChevronRight size={16} className="ml-auto text-slate-500" />
                                </a>
                            </div>
                        </SectionCard>

                        {!user?.parent_user_id && (
                            <SectionCard
                                icon={<FileUp size={24} className="text-primary" />}
                                title={trWeb('web_text.reprise_de_donnees_e4d535', 'Reprise de données')}
                                scope={t('settings_workspace.scopes.store')}
                                description={trWeb('web_text.importez_vos_produits_fournisseurs_clients_vente_dc5f02', 'Importez vos produits, fournisseurs, clients, ventes ou dépenses depuis Excel, ODS, CSV, PDF, photo de cahier ou dictée vocale.')}
                                actionHint="Chaque import peut être relu ligne par ligne et annulé pendant 30 jours."
                            >
                                <Button variant="primary" size="md" onClick={() => setShowMigrationModal(true)}>
                                    <FileUp size={16} /> {trWeb('web_text.reprendre_mes_donnees_570fac', 'Reprendre mes données')} </Button>
                                <DataMigrationModal
                                    isOpen={showMigrationModal}
                                    onClose={() => setShowMigrationModal(false)}
                                />
                            </SectionCard>
                        )}

                        <SectionCard
                            icon={<LogOut size={24} className="text-rose-400" />}
                            title={t('settings_workspace.security.logout.title')}
                            scope={t('settings_workspace.scopes.user')}
                            description={t('settings_workspace.security.logout.description')}
                            actionHint={t('settings_workspace.security.logout.action_hint')}
                        >
                            <button
                                type="button"
                                onClick={() => {
                                    authApi.logout();
                                    window.location.reload();
                                }}
                                className="inline-flex items-center gap-2 rounded-2xl bg-rose-500/10 px-6 py-3 font-bold text-rose-300 transition-colors hover:bg-rose-500 hover:text-white"
                            >
                                <LogOut size={18} />
                                {t('settings_workspace.security.logout.submit')}
                            </button>
                        </SectionCard>

                        <SectionCard
                            icon={<Trash2 size={24} className="text-red-500" />}
                            title={t('modals.deleteAccount.dangerZone')}
                            scope={t('settings_workspace.scopes.user')}
                            description={t('modals.deleteAccount.warningText')}
                            actionHint={t('modals.deleteAccount.confirmationDesc')}
                        >
                            {!showDeleteConfirm ? (
                                <button
                                    type="button"
                                    onClick={() => setShowDeleteConfirm(true)}
                                    className="inline-flex items-center gap-2 rounded-2xl bg-red-500/10 px-6 py-3 font-bold text-red-400 transition-colors hover:bg-red-500 hover:text-white"
                                >
                                    <Trash2 size={18} />
                                    {t('modals.deleteAccount.deleteBtn')}
                                </button>
                            ) : (
                                <div className="space-y-4">
                                    <Field label={t('modals.deleteAccount.confirmPasswordLabel')} hint={t('modals.deleteAccount.confirmPasswordPlaceholder')}>
                                        <input
                                            type="password"
                                            value={deletePassword}
                                            onChange={(e) => setDeletePassword(e.target.value)}
                                            placeholder={t('modals.deleteAccount.confirmPasswordPlaceholder')}
                                            className={`${inputClass} focus:border-red-500/60 focus-visible:ring-red-500/20`}
                                        />
                                    </Field>
                                    <div className="flex gap-3">
                                        <button
                                            type="button"
                                            onClick={() => { setShowDeleteConfirm(false); setDeletePassword(''); }}
                                            className="inline-flex items-center gap-2 rounded-2xl bg-white/5 px-6 py-3 font-bold text-slate-300 transition-colors hover:bg-white/10"
                                        >
                                            {t('modals.cancel')}
                                        </button>
                                        <button
                                            type="button"
                                            disabled={!deletePassword || deletingAccount}
                                            onClick={async () => {
                                                setDeletingAccount(true);
                                                try {
                                                    await authApi.deleteAccount(deletePassword);
                                                    await authApi.logout().catch(() => null);
                                                    window.location.reload();
                                                } catch (err: any) {
                                                    setBanner({ tone: 'error', message: err?.message || t('modals.deleteAccount.errorDelete') });
                                                    setDeletingAccount(false);
                                                }
                                            }}
                                            className="inline-flex items-center gap-2 rounded-2xl bg-red-500/20 px-6 py-3 font-bold text-red-400 transition-colors hover:bg-red-500 hover:text-white disabled:opacity-40"
                                        >
                                            <Trash2 size={18} />
                                            {deletingAccount ? t('settings_workspace.actions.saving') : t('modals.deleteAccount.deleteAllBtn')}
                                        </button>
                                    </div>
                                </div>
                            )}
                        </SectionCard>
                    </>
                ) : null}
                </div>
            </div>
        </div>
    );
}
