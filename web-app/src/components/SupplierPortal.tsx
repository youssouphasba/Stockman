'use client';

import { useFeedback } from './ui/Feedback';
import Button from './ui/Button';
import SupplierDebtCard from './SupplierDebtCard';
import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
    BadgeCheck,
    Loader2,
    Package,
    Pencil,
    Plus,
    RefreshCcw,
    Search,
    ShoppingCart,
    Star,
    Store,
    Trash2,
    Truck,
    Users,
    MessageCircle,
    Upload,
    FileText,
    CheckCircle2,
    Circle,
} from 'lucide-react';
import {
    ApiError,
    CatalogProductCreate,
    CatalogProductData,
    SupplierClientData,
    SupplierDashboardData,
    SupplierOrderData,
    SupplierProfileData,
    SupplierRatingData,
    supplierCatalog,
    supplierDashboard,
    supplierOrders,
    supplierProfile,
    supplierInvoices,
    chat,
    Conversation,
    ChatMessage,
} from '../services/api';
import { trWeb, getWebLocale } from '../lib/webText';

type Section = 'overview' | 'profile' | 'catalog' | 'orders' | 'messages' | 'import' | 'invoices';

type ProfileForm = {
    company_name: string;
    description: string;
    phone: string;
    address: string;
    city: string;
    categories: string;
    delivery_zones: string;
    min_order_amount: string;
    average_delivery_days: string;
    wave_phone: string;
    wave_name: string;
    wave_link: string;
    orange_money_phone: string;
    orange_money_name: string;
    orange_money_merchant_code: string;
};

type ProductForm = {
    name: string;
    description: string;
    category: string;
    subcategory: string;
    price: string;
    unit: string;
    min_order_quantity: string;
    stock_available: string;
    available: boolean;
    image_url: string;
};

const defaultProfile: ProfileForm = {
    company_name: '',
    description: '',
    phone: '',
    address: '',
    city: '',
    categories: '',
    delivery_zones: '',
    min_order_amount: '0',
    average_delivery_days: '3',
    wave_phone: '',
    wave_name: '',
    wave_link: '',
    orange_money_phone: '',
    orange_money_name: '',
    orange_money_merchant_code: '',
};

const defaultProduct: ProductForm = {
    name: '',
    description: '',
    category: '',
    subcategory: '',
    price: '0',
    unit: 'unité',
    min_order_quantity: '1',
    stock_available: '0',
    available: true,
    image_url: '',
};

const fmtCurrency = (n?: number) => `${new Intl.NumberFormat(getWebLocale()).format(n || 0)} FCFA`;
const fmtDate = (v?: string | null) => (v ? new Date(v).toLocaleDateString(getWebLocale(), { day: '2-digit', month: 'short', year: 'numeric' }) : '-');
const splitCsv = (v: string) => v.split(',').map((x) => x.trim()).filter(Boolean);

const statusToneClasses: Record<string, string> = {
    pending: 'bg-amber-500/10 text-amber-300 border-amber-500/30',
    confirmed: 'bg-sky-500/10 text-sky-300 border-sky-500/30',
    shipped: 'bg-violet-500/10 text-violet-300 border-violet-500/30',
    partially_delivered: 'bg-orange-500/10 text-orange-300 border-orange-500/30',
    delivered: 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30',
    cancelled: 'bg-rose-500/10 text-rose-300 border-rose-500/30',
};
const statusTone = (status?: string) => statusToneClasses[status || ''] || 'bg-white/5 text-slate-300 border-white/10';

const orderActions = (order: SupplierOrderData) => {
    if (order.status === 'pending') return [{ label: 'confirm', value: 'confirmed' }, { label: 'cancel', value: 'cancelled' }];
    if (order.status === 'confirmed') return [{ label: 'ship', value: 'shipped' }];
    return [];
};

export default function SupplierPortal() {
    const { confirm: confirmDialog, notify } = useFeedback();
    const { t } = useTranslation();
    const statusLabel = (status?: string) => t(status && Object.hasOwn(statusToneClasses, status) ? `supplier_portal_text.status_${status}` : 'supplier_portal_text.status_unknown');
    const [activeSection, setActiveSection] = useState<Section>('overview');
    const [loading, setLoading] = useState(true);
    const [sectionLoading, setSectionLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const [profile, setProfile] = useState<SupplierProfileData | null>(null);
    const [profileForm, setProfileForm] = useState<ProfileForm>(defaultProfile);
    const [stats, setStats] = useState<SupplierDashboardData | null>(null);
    const [ratings, setRatings] = useState<SupplierRatingData[]>([]);
    const [clients, setClients] = useState<SupplierClientData[]>([]);

    const [catalog, setCatalog] = useState<CatalogProductData[]>([]);
    const [catalogSearch, setCatalogSearch] = useState('');
    const [editingProduct, setEditingProduct] = useState<CatalogProductData | null>(null);
    const [productForm, setProductForm] = useState<ProductForm>(defaultProduct);
    const [showProductForm, setShowProductForm] = useState(false);

    const [orders, setOrders] = useState<SupplierOrderData[]>([]);
    const [selectedOrder, setSelectedOrder] = useState<SupplierOrderData | null>(null);
    const [statusFilter, setStatusFilter] = useState('');
    const [clientFilter, setClientFilter] = useState('');
    const [startDate, setStartDate] = useState('');
    const [endDate, setEndDate] = useState('');
    const [busyId, setBusyId] = useState<string | null>(null);
    const [conversations, setConversations] = useState<Conversation[]>([]);
    const [selectedConversation, setSelectedConversation] = useState<Conversation | null>(null);
    const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
    const [messageDraft, setMessageDraft] = useState('');
    const [invoices, setInvoices] = useState<any[]>([]);
    const [importRows, setImportRows] = useState<any[]>([]);
    const [importMapping, setImportMapping] = useState<Record<string, string>>({});
    const [importFileName, setImportFileName] = useState('');

    const filteredCatalog = useMemo(() => {
        const q = catalogSearch.trim().toLowerCase();
        if (!q) return catalog;
        return catalog.filter((p) => [p.name, p.category, p.subcategory, p.description].filter(Boolean).some((v) => v.toLowerCase().includes(q)));
    }, [catalog, catalogSearch]);

    const syncProfileForm = (data?: SupplierProfileData | null) => {
        setProfileForm(data ? {
            company_name: data.company_name || '',
            description: data.description || '',
            phone: data.phone || '',
            address: data.address || '',
            city: data.city || '',
            categories: (data.categories || []).join(', '),
            delivery_zones: (data.delivery_zones || []).join(', '),
            min_order_amount: String(data.min_order_amount ?? 0),
            average_delivery_days: String(data.average_delivery_days ?? 3),
            wave_phone: data.wave_phone || '',
            wave_name: data.wave_name || '',
            wave_link: data.wave_link || '',
            orange_money_phone: data.orange_money_phone || '',
            orange_money_name: data.orange_money_name || '',
            orange_money_merchant_code: data.orange_money_merchant_code || '',
        } : defaultProfile);
    };

    async function loadOverview() {
        const [dashboard, profileData, ratingsData, clientsData] = await Promise.all([
            supplierDashboard.get(),
            supplierProfile.get().catch((err) => err instanceof ApiError && err.status === 404 ? null : Promise.reject(err)),
            supplierDashboard.getRatings(),
            supplierOrders.getClients(),
        ]);
        setStats(dashboard);
        setProfile(profileData);
        syncProfileForm(profileData);
        setRatings(ratingsData);
        setClients(clientsData);
    }

    async function loadCatalog() {
        setCatalog(await supplierCatalog.list());
    }

    async function loadMessages() {
        const data = await chat.listConversations();
        setConversations(data);
    }

    async function openConversation(conversation: Conversation) {
        setSelectedConversation(conversation);
        const data = await chat.getMessages(conversation.conversation_id);
        setChatMessages(data.items || []);
    }

    async function sendChatMessage() {
        if (!selectedConversation || !messageDraft.trim()) return;
        const sent = await chat.sendMessage(selectedConversation.conversation_id, messageDraft.trim());
        setChatMessages((current) => [...current, sent]);
        setMessageDraft('');
    }

    async function loadInvoices() {
        setInvoices(await supplierInvoices.list());
    }

    async function parseImportFile(file: File) {
        setBusyId('import');
        try {
            const formData = new FormData();
            formData.append('file', file);
            const parsed = await supplierCatalog.parseImport(formData);
            setImportRows(parsed.data || []);
            setImportMapping(parsed.ai_mapping || {});
            setImportFileName(file.name);
        } catch {
            notify(trWeb('web_text.impossible_d_analyser_ce_fichier_csv_3437e3', 'Impossible d\'analyser ce fichier. CSV ou Excel uniquement.'));
        } finally {
            setBusyId(null);
        }
    }

    async function confirmImport() {
        setBusyId('import');
        try {
            const result = await supplierCatalog.confirmImport({
                importData: importRows, mapping: importMapping,
                fileName: importFileName, publicationStatus: 'published',
            });
            notify(trWeb('web_text.produit_s_importe_s_dans_le_bc363b', '{{v0}} produit(s) importé(s) dans le catalogue.', { v0: (result.count) }));
            setImportRows([]); setImportMapping({}); setImportFileName('');
            await loadCatalog();
        } catch {
            notify(trWeb('web_text.import_impossible_verifiez_le_fichier_puis_d2e512', 'Import impossible : vérifiez le fichier puis réessayez.'));
        } finally {
            setBusyId(null);
        }
    }

    async function loadOrders() {
        const data = await supplierOrders.list(statusFilter || undefined, clientFilter || undefined, startDate || undefined, endDate || undefined);
        setOrders(data);
        setSelectedOrder((current) => data.find((order) => order.order_id === current?.order_id) || null);
    }

    useEffect(() => {
        (async () => {
            setLoading(true);
            setError(null);
            try {
                await loadOverview();
            } catch (err) {
                console.error(err);
                setError(trWeb('web_text.impossible_de_charger_le_portail_fournisseur_d31ad8', 'Impossible de charger le portail fournisseur.'));
            } finally {
                setLoading(false);
            }
        })();
    }, []);

    useEffect(() => {
        if (loading) return;
        if (!['catalog', 'orders', 'messages', 'invoices'].includes(activeSection)) return;
        (async () => {
            setSectionLoading(true);
            setError(null);
            try {
                if (activeSection === 'catalog') await loadCatalog();
                if (activeSection === 'orders') await loadOrders();
                if (activeSection === 'messages') await loadMessages();
                if (activeSection === 'invoices') await loadInvoices();
            } catch (err) {
                console.error(err);
                setError(trWeb('web_text.impossible_de_charger_cette_section_6e8b22', 'Impossible de charger cette section.'));
            } finally {
                setSectionLoading(false);
            }
        })();
    }, [activeSection, loading, statusFilter, clientFilter, startDate, endDate]);

    const saveProfile = async () => {
        if (!profileForm.company_name.trim()) return notify(trWeb('web_text.le_nom_de_la_societe_est_a40595', 'Le nom de la société est obligatoire.'));
        setBusyId('profile');
        try {
            const payload = {
                company_name: profileForm.company_name.trim(),
                description: profileForm.description.trim(),
                phone: profileForm.phone.trim(),
                address: profileForm.address.trim(),
                city: profileForm.city.trim(),
                categories: splitCsv(profileForm.categories),
                delivery_zones: splitCsv(profileForm.delivery_zones),
                min_order_amount: Number(profileForm.min_order_amount || 0),
                average_delivery_days: Math.max(1, Number(profileForm.average_delivery_days || 3)),
                wave_phone: profileForm.wave_phone.trim(),
                wave_name: profileForm.wave_name.trim(),
                wave_link: profileForm.wave_link.trim(),
                orange_money_phone: profileForm.orange_money_phone.trim(),
                orange_money_name: profileForm.orange_money_name.trim(),
                orange_money_merchant_code: profileForm.orange_money_merchant_code.trim(),
            };
            const saved = profile ? await supplierProfile.update(payload) : await supplierProfile.create(payload);
            setProfile(saved);
            syncProfileForm(saved);
            await loadOverview();
            notify(trWeb('web_text.profil_fournisseur_enregistre_4a42b7', 'Profil fournisseur enregistré.'));
        } catch (err) {
            console.error(err);
            setError(trWeb('web_text.impossible_d_enregistrer_le_profil_3f933a', 'Impossible d\'enregistrer le profil.'));
        } finally {
            setBusyId(null);
        }
    };

    const openProductForm = (product?: CatalogProductData) => {
        setEditingProduct(product || null);
        setProductForm(product ? {
            name: product.name,
            description: product.description || '',
            category: product.category || '',
            subcategory: product.subcategory || '',
            price: String(product.price || 0),
            unit: product.unit || 'unité',
            min_order_quantity: String(product.min_order_quantity || 1),
            stock_available: String(product.stock_available || 0),
            available: !!product.available,
            image_url: product.image_url || '',
        } : defaultProduct);
        setShowProductForm(true);
    };

    const saveProduct = async () => {
        if (!productForm.name.trim()) return notify(trWeb('web_text.le_nom_du_produit_est_obligatoire_33e695', 'Le nom du produit est obligatoire.'));
        setBusyId('catalog');
        try {
            const payload: CatalogProductCreate = {
                name: productForm.name.trim(),
                description: productForm.description.trim(),
                category: productForm.category.trim(),
                subcategory: productForm.subcategory.trim(),
                price: Number(productForm.price || 0),
                unit: productForm.unit.trim() || 'unité',
                min_order_quantity: Math.max(1, Number(productForm.min_order_quantity || 1)),
                stock_available: Math.max(0, Number(productForm.stock_available || 0)),
                available: productForm.available,
                image_url: productForm.image_url.trim(),
            };
            if (editingProduct) await supplierCatalog.update(editingProduct.catalog_id, payload);
            else await supplierCatalog.create(payload);
            setShowProductForm(false);
            setEditingProduct(null);
            setProductForm(defaultProduct);
            await Promise.all([loadCatalog(), loadOverview()]);
        } catch (err) {
            console.error(err);
            setError(trWeb('web_text.impossible_d_enregistrer_ce_produit_f64241', 'Impossible d\'enregistrer ce produit.'));
        } finally {
            setBusyId(null);
        }
    };

    const deleteProduct = async (product: CatalogProductData) => {
        if (!(await confirmDialog(`Supprimer "${product.name}" du catalogue ?`))) return;
        setBusyId(product.catalog_id);
        try {
            await supplierCatalog.delete(product.catalog_id);
            await Promise.all([loadCatalog(), loadOverview()]);
        } catch (err) {
            console.error(err);
            setError(trWeb('web_text.impossible_de_supprimer_ce_produit_9f7140', 'Impossible de supprimer ce produit.'));
        } finally {
            setBusyId(null);
        }
    };

    const toggleAvailability = async (product: CatalogProductData) => {
        setBusyId(product.catalog_id);
        try {
            await supplierCatalog.update(product.catalog_id, { ...product, available: !product.available });
            await Promise.all([loadCatalog(), loadOverview()]);
        } catch (err) {
            console.error(err);
            setError(t('supplier_portal_text.availability_error'));
        } finally {
            setBusyId(null);
        }
    };

    const updateOrderStatus = async (order: SupplierOrderData, nextStatus: string) => {
        if (!(await confirmDialog(t('supplier_actions.confirm_change', { id: order.order_id, status: statusLabel(nextStatus) })))) return;
        setBusyId(order.order_id);
        try {
            await supplierOrders.updateStatus(order.order_id, nextStatus);
            await Promise.all([loadOrders(), loadOverview()]);
        } catch (err) {
            console.error(err);
            setError(trWeb('web_text.impossible_de_mettre_a_jour_cette_ed771c', 'Impossible de mettre a jour cette commande.'));
        } finally {
            setBusyId(null);
        }
    };

    const refreshAll = async () => {
        setSectionLoading(true);
        setError(null);
        try {
            await loadOverview();
            if (activeSection === 'catalog') await loadCatalog();
            if (activeSection === 'orders') await loadOrders();
        } catch (err) {
            console.error(err);
            setError(trWeb('web_text.impossible_d_actualiser_le_portail_d4e491', 'Impossible d\'actualiser le portail.'));
        } finally {
            setSectionLoading(false);
        }
    };

    if (loading) {
        return <div className="flex flex-1 items-center justify-center bg-background"><Loader2 className="h-10 w-10 animate-spin text-primary" /></div>;
    }

    return (
        <div className="flex-1 overflow-y-auto bg-background p-8 custom-scrollbar">
            <div className="mb-8 flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                <div>
                    <div className="mb-3 inline-flex items-center gap-2 rounded-full border border-primary/30 bg-primary/10 px-3 py-1 text-xs font-bold uppercase tracking-[0.2em] text-primary"><Truck className="h-4 w-4" /> Portail fournisseur marketplace</div>
                    <h1 className="text-3xl font-black text-white">{trWeb('web_text.catalogue_commandes_et_fiabilite_fournisseur_2a90d3', 'Catalogue, commandes et fiabilité fournisseur')}</h1>
                </div>
                <button type="button" onClick={() => void refreshAll()} className="inline-flex items-center gap-2 self-start rounded-xl border border-white/10 bg-white/5 px-4 py-3 text-sm font-bold text-white hover:bg-white/10"><RefreshCcw className={`h-4 w-4 ${sectionLoading ? 'animate-spin' : ''}`} /> {trWeb('web_text.actualiser_9d3b2a', 'Actualiser')}</button>
            </div>
            <div className="mb-6 flex flex-wrap gap-3">
                {[{ id: 'overview', label: trWeb('web_text.vue_d_ensemble_23bca7', 'Vue d\'ensemble'), icon: Store }, { id: 'catalog', label: trWeb('web_text.catalogue_5a2410', 'Catalogue'), icon: Package }, { id: 'import', label: t('supplier_experience.import_title'), icon: Upload }, { id: 'orders', label: trWeb('web_text.commandes_172759', 'Commandes'), icon: ShoppingCart }, { id: 'messages', label: t('supplier_experience.messages_title'), icon: MessageCircle }, { id: 'invoices', label: t('supplier_experience.invoices_title'), icon: FileText }, { id: 'profile', label: t('supplier_experience.settings_title'), icon: BadgeCheck }].map((tab) => <button key={tab.id} type="button" onClick={() => setActiveSection(tab.id as Section)} className={`inline-flex items-center gap-2 rounded-xl border px-5 py-3 text-sm font-bold ${activeSection === tab.id ? 'border-primary bg-primary text-white' : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'}`}><tab.icon className="h-4 w-4" />{tab.label}</button>)}
            </div>
            {error && <div className="mb-6 rounded-2xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-100">{error}</div>}
            {activeSection === 'overview' && <div className="space-y-6">
                <div className="text-sm font-semibold text-slate-300">{t('supplier_experience.senegal_fcfa')}</div>
                {(stats?.actions?.length ?? 0) > 0 && <div className="rounded-2xl border border-white/10 bg-white/5 p-6">
                    <div className="mb-4 text-lg font-black text-white">{t('supplier_experience.actions_title')}</div>
                    <div className="space-y-3">{stats!.actions!.map((action) => <button key={action.key} type="button" onClick={() => setActiveSection((action.action === 'settings' ? 'profile' : action.action) as Section)} className="flex w-full items-center justify-between gap-4 rounded-xl border border-white/10 bg-surface-sunken px-4 py-3 text-left hover:bg-white/5"><span><span className={`block font-bold ${action.urgent ? 'text-rose-200' : 'text-white'}`}>{action.label}</span><span className="block text-sm text-slate-400">{action.detail}</span></span><span className="text-slate-400">›</span></button>)}</div>
                </div>}
                {stats?.onboarding && !stats.onboarding.complete && <div className="rounded-2xl border border-white/10 bg-white/5 p-6">
                    <div className="mb-1 text-lg font-black text-white">{t('supplier_experience.onboarding_title')}</div>
                    <div className="mb-4 text-sm text-slate-400">{t('supplier_experience.onboarding_progress', { done: stats.onboarding.done_count, total: stats.onboarding.total_count })}</div>
                    <div className="space-y-3">{stats.onboarding.steps.map((step) => <button key={step.key} type="button" disabled={step.done} onClick={() => setActiveSection((step.action === 'settings' ? 'profile' : step.action) as Section)} className="flex w-full items-center gap-3 rounded-xl border border-white/10 bg-surface-sunken px-4 py-3 text-left disabled:opacity-70">{step.done ? <CheckCircle2 className="h-5 w-5 text-emerald-300" /> : <Circle className="h-5 w-5 text-primary" />}<span><span className="block font-bold text-white">{step.label}</span><span className="block text-sm text-slate-400">{step.detail}</span></span></button>)}</div>
                </div>}
                <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-6">
                    {[{ label: trWeb('web_text.catalogue_5a2410', 'Catalogue'), value: stats?.catalog_products || 0, icon: Package }, { label: trWeb('web_text.commandes_172759', 'Commandes'), value: stats?.total_orders || 0, icon: ShoppingCart }, { label: trWeb('web_text.actions_en_attente_d0ac7f', 'Actions en attente'), value: stats?.pending_action || 0, icon: Truck }, { label: trWeb('web_text.ca_livre_ecc183', 'CA livré'), value: fmtCurrency(stats?.total_revenue), icon: Store }, { label: trWeb('web_text.ce_mois_ci_300428', 'Ce mois-ci'), value: fmtCurrency(stats?.revenue_this_month), icon: BadgeCheck }, { label: trWeb('web_text.clients_actifs_c6ec33', 'Clients actifs'), value: stats?.active_clients || 0, icon: Users }].map((kpi) => <div key={kpi.label} className="rounded-2xl border border-white/10 bg-white/5 p-5"><div className="mb-3 flex items-center justify-between"><span className="text-xs font-bold uppercase tracking-[0.2em] text-slate-400">{kpi.label}</span><div className="rounded-xl bg-primary/10 p-2 text-primary"><kpi.icon className="h-5 w-5" /></div></div><div className="text-3xl font-black text-white">{String(kpi.value)}</div></div>)}
                </div>
                <div className="grid grid-cols-1 gap-6 xl:grid-cols-[1.2fr_0.8fr]">
                    <div className="rounded-2xl border border-white/10 bg-white/5 p-6">
                        <div className="mb-4 flex items-center justify-between gap-3"><h2 className="text-lg font-black text-white">{trWeb('web_text.fiabilite_visible_par_les_commercants_05d7e4', 'Fiabilite visible par les commercants')}</h2><span className={`rounded-full border px-3 py-1 text-xs font-bold ${profile?.is_verified ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200' : 'border-amber-500/30 bg-amber-500/10 text-amber-100'}`}>{profile?.is_verified ? 'Verifie' : t('supplier_portal_text.incomplete')}</span></div>
                        <div className="mb-5 grid grid-cols-1 gap-4 md:grid-cols-3">
                            <div className="rounded-xl border border-white/10 bg-surface-sunken p-4"><div className="text-xs font-bold uppercase tracking-[0.2em] text-slate-500">Note moyenne</div><div className="mt-3 flex items-center gap-2 text-2xl font-black text-white"><Star className="h-5 w-5 text-amber-300" />{(stats?.rating_average || 0).toFixed(1)}</div><div className="mt-2 text-sm text-slate-400">{stats?.rating_count || 0} {trWeb('web_text.avis_1a9508', 'avis')}</div></div>
                            <div className="rounded-xl border border-white/10 bg-surface-sunken p-4"><div className="text-xs font-bold uppercase tracking-[0.2em] text-slate-500">{trWeb('web_text.panier_moyen_e9ce57', 'Panier moyen')}</div><div className="mt-3 text-2xl font-black text-white">{fmtCurrency(stats?.avg_order_value)}</div></div>
                            <div className="rounded-xl border border-white/10 bg-surface-sunken p-4"><div className="text-xs font-bold uppercase tracking-[0.2em] text-slate-500">{trWeb('web_text.statuts_2dcaab', 'Statuts')}</div><div className="mt-3 flex flex-wrap gap-2">{Object.entries(stats?.orders_by_status || {}).map(([status, count]) => <span key={status} className={`rounded-full border px-3 py-1 text-xs font-bold ${statusTone(status)}`}>{statusLabel(status)}: {count}</span>)}{Object.keys(stats?.orders_by_status || {}).length === 0 && <span className="text-sm text-slate-500">{trWeb('web_text.aucune_commande_3dfe8f', 'Aucune commande')}</span>}</div></div>
                        </div>
                        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
                            <div className="rounded-xl border border-white/10 bg-surface-sunken p-4"><h3 className="mb-3 font-black text-white">Top produits</h3><div className="space-y-3">{(stats?.top_products || []).length === 0 && <div className="text-sm text-slate-500">{trWeb('web_text.pas_encore_de_tendance_produit_859ab3', 'Pas encore de tendance produit.')}</div>}{(stats?.top_products || []).map((p, index) => <div key={`${p.name}-${index}`} className="flex items-center justify-between rounded-xl border border-white/10 bg-white/5 px-4 py-3"><div className="font-semibold text-white">{p.name}</div><div className="text-lg font-black text-primary">{p.total_qty}</div></div>)}</div></div>
                            <div className="rounded-xl border border-white/10 bg-surface-sunken p-4"><h3 className="mb-3 font-black text-white">Clients marchands recents</h3><div className="space-y-3">{clients.length === 0 && <div className="text-sm text-slate-500">{trWeb('web_text.aucun_client_marchand_pour_le_moment_847b3c', 'Aucun client marchand pour le moment.')}</div>}{clients.slice(0, 6).map((client) => <div key={client.id} className="rounded-xl border border-white/10 bg-white/5 px-4 py-3"><div className="flex items-center justify-between gap-4"><div><div className="font-semibold text-white">{client.name}</div><div className="text-xs text-slate-400">Derniere commande: {fmtDate(client.latest_order_at)}</div></div><div className="text-right"><div className="text-lg font-black text-primary">{client.total_orders}</div><div className="text-xs text-slate-400">commande(s)</div></div></div></div>)}</div></div>
                        </div>
                    </div>
                    <div className="space-y-6">
                        <div className="rounded-2xl border border-white/10 bg-white/5 p-6"><h2 className="text-lg font-black text-white">Profil marketplace</h2><div className="mt-4 space-y-3 text-sm text-slate-300"><div><div className="text-xs font-bold uppercase tracking-[0.2em] text-slate-500">{t('supplier_portal_text.company')}</div><div className="mt-1 text-lg font-black text-white">{profile?.company_name || t('supplier_portal_text.incomplete')}</div></div><div><div className="text-xs font-bold uppercase tracking-[0.2em] text-slate-500">{trWeb('web_text.ville_972176', 'Ville')}</div><div className="mt-1">{profile?.city || '-'}</div></div><div><div className="text-xs font-bold uppercase tracking-[0.2em] text-slate-500">Zones</div><div className="mt-1">{(profile?.delivery_zones || []).join(', ') || '-'}</div></div><div><div className="text-xs font-bold uppercase tracking-[0.2em] text-slate-500">{trWeb('web_text.minimum_de_commande_682282', 'Minimum de commande')}</div><div className="mt-1">{fmtCurrency(profile?.min_order_amount)}</div></div><div><div className="text-xs font-bold uppercase tracking-[0.2em] text-slate-500">{t('supplier_portal_text.lead_time')}</div><div className="mt-1">{profile?.average_delivery_days || 0} jour(s)</div></div></div></div>
                        <div className="rounded-2xl border border-white/10 bg-white/5 p-6"><h2 className="text-lg font-black text-white">Avis recents</h2><div className="mt-4 space-y-3">{ratings.length === 0 && <div className="text-sm text-slate-500">{trWeb('web_text.les_premiers_avis_apparaitront_apres_vos_7624d2', 'Les premiers avis apparaitront apres vos premieres livraisons.')}</div>}{ratings.slice(0, 5).map((rating) => <div key={rating.rating_id} className="rounded-xl border border-white/10 bg-surface-sunken p-4"><div className="mb-2 flex items-center justify-between gap-4"><div className="font-semibold text-white">{rating.shopkeeper_name}</div><div className="inline-flex items-center gap-1 text-amber-300"><Star className="h-4 w-4 fill-current" /><span className="font-black">{rating.score}/5</span></div></div><div className="text-sm text-slate-300">{rating.comment || trWeb('web_text.aucun_commentaire_laisse_034268', 'Aucun commentaire laissé.')}</div><div className="mt-2 text-xs text-slate-500">{fmtDate(rating.created_at)}</div></div>)}</div></div>
                    </div>
                </div>
            </div>}
            {activeSection === 'profile' && <div className="grid grid-cols-1 gap-6 xl:grid-cols-[1.2fr_0.8fr]">
                <div className="rounded-2xl border border-white/10 bg-white/5 p-6">
                    <h2 className="mb-2 text-xl font-black text-white">{t('supplier_experience.settings_title')}</h2>
                    <p className="mb-4 text-sm text-slate-400">{t('supplier_experience.senegal_fcfa')} · {t('supplier_experience.settings_essentials')}</p>
                    <p className="mb-6 text-sm text-slate-400">{trWeb('web_text.ce_profil_doit_rester_simple_mais_40a358', 'Ce profil doit rester simple mais suffisamment fiable pour alimenter la marketplace.')}</p>
                    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                        {[[t('supplier_portal_text.company_name'), 'company_name'], [t('supplier_portal_text.phone'), 'phone'], [trWeb('web_text.ville_972176', 'Ville'), 'city'], [trWeb('web_text.adresse_522e14', 'Adresse'), 'address'], [t('supplier_portal_text.category'), 'categories'], [trWeb('web_text.zones_de_livraison_6f0c72', 'Zones de livraison'), 'delivery_zones'], [trWeb('web_text.minimum_de_commande_682282', 'Minimum de commande'), 'min_order_amount'], [t('supplier_portal_text.delivery_days'), 'average_delivery_days'], [trWeb('web_text.numero_wave_senegal_20ffd5', 'Numéro Wave (Sénégal)'), 'wave_phone'], [trWeb('web_text.nom_du_compte_wave_ff6598', 'Nom du compte Wave'), 'wave_name'], [trWeb('web_text.lien_de_paiement_wave_b3bafb', 'Lien de paiement Wave'), 'wave_link'], [trWeb('web_text.numero_orange_money_senegal_8489f9', 'Numéro Orange Money (Sénégal)'), 'orange_money_phone'], [trWeb('web_text.nom_du_compte_orange_money_edf025', 'Nom du compte Orange Money'), 'orange_money_name'], ['Code marchand Orange Money (6 chiffres)', 'orange_money_merchant_code']].filter(([, key]) => (!key.startsWith('wave_') || profile?.wave_platform_enabled !== false) && (!key.startsWith('orange_money_') || profile?.orange_money_platform_enabled !== false)).map(([label, key]) => <label key={key} className={`space-y-2 ${key === 'address' ? 'md:col-span-2' : ''}`}><span className="text-sm font-semibold text-slate-200">{label}</span><input value={(profileForm as Record<string, string>)[key]} onChange={(e) => setProfileForm((current) => ({ ...current, [key]: e.target.value }))} className="w-full rounded-xl border border-white/10 bg-surface-sunken px-4 py-3 text-white outline-none focus:border-primary/50" /></label>)}
                        <label className="space-y-2 md:col-span-2"><span className="text-sm font-semibold text-slate-200">{t('supplier_experience.photo_label')}</span>{productForm.image_url.trim() && <img src={productForm.image_url.trim()} alt="" className="h-20 w-20 rounded-xl object-cover" />}<input value={productForm.image_url} onChange={(e) => setProductForm((current) => ({ ...current, image_url: e.target.value }))} placeholder="https://…" className="w-full rounded-xl border border-white/10 bg-white/5 px-4 py-3 text-white outline-none focus:border-primary/50" /><span className="text-xs text-slate-400">{t('supplier_experience.photo_hint')}</span></label><label className="space-y-2 md:col-span-2"><span className="text-sm font-semibold text-slate-200">{trWeb('web_text.description_55f8eb', 'Description')}</span><textarea value={profileForm.description} onChange={(e) => setProfileForm((current) => ({ ...current, description: e.target.value }))} className="min-h-[120px] w-full rounded-xl border border-white/10 bg-surface-sunken px-4 py-3 text-white outline-none focus:border-primary/50" /></label>
                    </div>
                    <div className="mt-6 flex justify-end"><Button variant="primary" size="md" type="button" onClick={() => void saveProfile()} disabled={busyId === 'profile'} className="text-sm">{busyId === 'profile' ? <Loader2 className="h-4 w-4 animate-spin" /> : <BadgeCheck className="h-4 w-4" />} {trWeb('web_text.enregistrer_le_profil_f563d0', 'Enregistrer le profil')}</Button></div>
                </div>
                <div className="space-y-6">
                    <div className="rounded-2xl border border-white/10 bg-white/5 p-6"><h3 className="text-lg font-black text-white">Checklist minimale</h3><div className="mt-4 space-y-3 text-sm text-slate-300">{['company_name', 'phone', 'categories', 'delivery_zones'].map((key) => <div key={key} className="flex items-center gap-3"><div className={`h-2.5 w-2.5 rounded-full ${profileForm[key as keyof ProfileForm].trim() ? 'bg-emerald-400' : 'bg-slate-600'}`} />{key === 'company_name' ? t('supplier_portal_text.company_name') : key === 'phone' ? t('supplier_portal_text.phone') : key === 'categories' ? t('supplier_portal_text.category') : trWeb('web_text.zones_de_livraison_6f0c72', 'Zones de livraison')}</div>)}</div></div>
                    <div className="rounded-2xl border border-white/10 bg-white/5 p-6"><h3 className="text-lg font-black text-white">Rappel produit</h3><ul className="mt-4 space-y-3 text-sm text-slate-400"><li>{trWeb('web_text.ce_compte_doit_rester_un_portail_49445b', 'Ce compte doit rester un portail de publication et de commandes.')}</li><li>{trWeb('web_text.le_but_principal_est_d_ameliorer_4a08c3', 'Le but principal est d\'ameliorer les donnees et le parcours d\'approvisionnement du commercant.')}</li><li>{trWeb('web_text.un_profil_clair_augmente_la_confiance_78b1bd', 'Un profil clair augmente la confiance et reduit les allers-retours.')}</li></ul></div>
                </div>
            </div>}
            {activeSection === 'catalog' && <div className="space-y-6">
                <div className="rounded-2xl border border-white/10 bg-white/5 p-5">
                    <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between"><div><h2 className="text-xl font-black text-white">{trWeb('web_text.catalogue_fournisseur_2ffebc', 'Catalogue fournisseur')}</h2><p className="mt-1 text-sm text-slate-400">{t('supplier_experience.catalog_essentials')}</p></div><div className="flex flex-col gap-3 sm:flex-row"><label className="relative min-w-[280px]"><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" /><input value={catalogSearch} onChange={(e) => setCatalogSearch(e.target.value)} className="w-full rounded-xl border border-white/10 bg-surface-sunken py-3 pl-10 pr-4 text-white outline-none focus:border-primary/50" placeholder={trWeb('web_text.rechercher_dans_le_catalogue_1a8ad6', 'Rechercher dans le catalogue')} /></label><Button variant="primary" size="md" type="button" onClick={() => openProductForm()} className="text-sm"><Plus className="h-4 w-4" />{trWeb('web_text.nouveau_produit_c31ca3', 'Nouveau produit')}</Button></div></div>
                    {showProductForm && <div className="mt-5 rounded-2xl border border-white/10 bg-surface-sunken p-5"><div className="mb-4 flex items-center justify-between gap-4"><h3 className="text-lg font-black text-white">{editingProduct ? trWeb('web_text.modifier_le_produit_aeaa8f', 'Modifier le produit') : trWeb('web_text.ajouter_un_produit_0f13c0', 'Ajouter un produit')}</h3><button type="button" onClick={() => { setShowProductForm(false); setEditingProduct(null); setProductForm(defaultProduct); }} className="text-sm font-bold text-slate-400 hover:text-white">{trWeb('web_text.fermer_5ab4ec', 'Fermer')}</button></div><div className="grid grid-cols-1 gap-4 md:grid-cols-2">{[[trWeb('web_text.nom_7ff203', 'Nom'), 'name'], [trWeb('web_text.categorie_6b3830', 'Catégorie'), 'category'], [trWeb('web_text.sous_categorie_3f3730', 'Sous-catégorie'), 'subcategory'], ['Prix (FCFA)', 'price'], [trWeb('web_text.unite_388fd9', 'Unité'), 'unit'], [trWeb('web_text.stock_disponible_4b5080', 'Stock disponible'), 'stock_available'], [trWeb('web_text.minimum_de_commande_682282', 'Minimum de commande'), 'min_order_quantity']].filter(([, key]) => (!key.startsWith('wave_') || profile?.wave_platform_enabled !== false) && (!key.startsWith('orange_money_') || profile?.orange_money_platform_enabled !== false)).map(([label, key]) => <label key={key} className="space-y-2"><span className="text-sm font-semibold text-slate-200">{label}</span><input value={(productForm as Record<string, string | boolean>)[key] as string} onChange={(e) => setProductForm((current) => ({ ...current, [key]: e.target.value }))} className="w-full rounded-xl border border-white/10 bg-white/5 px-4 py-3 text-white outline-none focus:border-primary/50" /></label>)}<label className="space-y-2 md:col-span-2"><span className="text-sm font-semibold text-slate-200">{trWeb('web_text.description_55f8eb', 'Description')}</span><textarea value={productForm.description} onChange={(e) => setProductForm((current) => ({ ...current, description: e.target.value }))} className="min-h-[110px] w-full rounded-xl border border-white/10 bg-white/5 px-4 py-3 text-white outline-none focus:border-primary/50" /></label><label className="inline-flex items-center gap-3 rounded-xl border border-white/10 bg-white/5 px-4 py-3 text-sm text-slate-200 md:col-span-2"><input type="checkbox" checked={productForm.available} onChange={(e) => setProductForm((current) => ({ ...current, available: e.target.checked }))} />{trWeb('web_text.produit_visible_et_commandable_713e1b', 'Produit visible et commandable')}</label></div><div className="mt-5 flex justify-end gap-3"><button type="button" onClick={() => { setShowProductForm(false); setEditingProduct(null); setProductForm(defaultProduct); }} className="rounded-xl border border-white/10 bg-white/5 px-4 py-3 text-sm font-bold text-white">{trWeb('web_text.annuler_49ba32', 'Annuler')}</button><Button variant="primary" size="md" type="button" onClick={() => void saveProduct()} disabled={busyId === 'catalog'} className="text-sm">{busyId === 'catalog' ? <Loader2 className="h-4 w-4 animate-spin" /> : <BadgeCheck className="h-4 w-4" />}{editingProduct ? trWeb('web_text.mettre_a_jour_e97e6c', 'Mettre à jour') : trWeb('web_text.ajouter_au_catalogue_0a71c7', 'Ajouter au catalogue')}</Button></div></div>}
                </div>
                {sectionLoading && <div className="flex items-center gap-3 rounded-2xl border border-white/10 bg-white/5 px-4 py-3 text-sm text-slate-300"><Loader2 className="h-4 w-4 animate-spin text-primary" />{trWeb('web_text.chargement_du_catalogue_0dcd6e', 'Chargement du catalogue...')}</div>}
                <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">{!sectionLoading && filteredCatalog.length === 0 && <div className="col-span-full rounded-2xl border border-dashed border-white/10 bg-white/5 p-10 text-center text-sm text-slate-400">{trWeb('web_text.aucun_produit_catalogue_pour_le_moment_dae854', 'Aucun produit catalogue pour le moment.')}</div>}{filteredCatalog.map((product) => <div key={product.catalog_id} className="rounded-2xl border border-white/10 bg-white/5 p-5">{product.image_url && <img src={product.image_url} alt="" className="mb-4 h-28 w-full rounded-xl object-cover" />}<div className="mb-4 flex items-start justify-between gap-4"><div><div className="text-lg font-black text-white">{product.name}</div><div className="mt-1 text-sm text-slate-400">{[product.category, product.subcategory].filter(Boolean).join(' / ') || trWeb('web_text.sans_categorie_7aee0e', 'Sans catégorie')}</div></div><span className={`rounded-full border px-3 py-1 text-xs font-bold ${product.available ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200' : 'border-slate-600/30 bg-slate-700/30 text-slate-300'}`}>{product.available ? trWeb('web_text.disponible_264396', 'Disponible') : trWeb('web_text.masque_6a53bd', 'Masqué')}</span></div><div className="space-y-2 text-sm text-slate-300"><div className="flex items-center justify-between"><span className="text-slate-500">{trWeb('web_text.prix_2d5edd', 'Prix')}</span><span className="font-bold text-white">{fmtCurrency(product.price)} / {product.unit}</span></div><div className="flex items-center justify-between"><span className="text-slate-500">{trWeb('web_text.stock_bcecf4', 'Stock')}</span><span className="font-bold text-white">{product.stock_available}</span></div><div className="flex items-center justify-between"><span className="text-slate-500">MOQ</span><span className="font-bold text-white">{product.min_order_quantity}</span></div><div className="rounded-xl border border-white/10 bg-surface-sunken p-3 text-slate-400">{product.description || trWeb('web_text.aucune_description_007810', 'Aucune description.')}</div></div><div className="mt-5 flex flex-wrap gap-3"><button type="button" onClick={() => openProductForm(product)} className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-4 py-2 text-sm font-bold text-white"><Pencil className="h-4 w-4" />{trWeb('web_text.modifier_f260e7', 'Modifier')}</button><button type="button" onClick={() => void toggleAvailability(product)} disabled={busyId === product.catalog_id} className="rounded-xl border border-white/10 bg-white/5 px-4 py-2 text-sm font-bold text-white disabled:opacity-60">{product.available ? trWeb('web_text.masquer_adb05f', 'Masquer') : 'Rendre visible'}</button><button type="button" onClick={() => void deleteProduct(product)} disabled={busyId === product.catalog_id} className="inline-flex items-center gap-2 rounded-xl border border-rose-500/20 bg-rose-500/10 px-4 py-2 text-sm font-bold text-rose-100 disabled:opacity-60"><Trash2 className="h-4 w-4" />{trWeb('web_text.supprimer_1acfc1', 'Supprimer')}</button></div></div>)}</div>
            </div>}
            {activeSection === 'orders' && <div className="space-y-6">
                <div className="rounded-2xl border border-white/10 bg-white/5 p-5"><div className="mb-5"><h2 className="text-xl font-black text-white">Commandes recues</h2><p className="mt-1 text-sm text-slate-400">{trWeb('web_text.filtrez_ouvrez_les_details_et_traitez_c87634', 'Filtrez, ouvrez les details et traitez les actions encore disponibles cote fournisseur.')}</p></div><div className="grid grid-cols-1 gap-4 lg:grid-cols-4"><label className="space-y-2"><span className="text-sm font-semibold text-slate-200">{trWeb('web_text.statut_659499', 'Statut')}</span><select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="w-full rounded-xl border border-white/10 bg-surface-sunken px-4 py-3 text-white outline-none focus:border-primary/50"><option value="">{trWeb('web_text.tous_les_statuts_2d5088', 'Tous les statuts')}</option><option value="pending">{trWeb('web_text.nouvelles_f441d8', 'Nouvelles')}</option><option value="confirmed">Confirmees</option><option value="shipped">Expediees</option><option value="partially_delivered">Partiellement livrees</option><option value="delivered">Livrees</option><option value="cancelled">Annulees</option></select></label><label className="space-y-2"><span className="text-sm font-semibold text-slate-200">Client marchand</span><select value={clientFilter} onChange={(e) => setClientFilter(e.target.value)} className="w-full rounded-xl border border-white/10 bg-surface-sunken px-4 py-3 text-white outline-none focus:border-primary/50"><option value="">{trWeb('web_text.tous_les_clients_56f509', 'Tous les clients')}</option>{clients.map((client) => <option key={client.id} value={client.id}>{client.name}</option>)}</select></label><label className="space-y-2"><span className="text-sm font-semibold text-slate-200">Debut</span><input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="w-full rounded-xl border border-white/10 bg-surface-sunken px-4 py-3 text-white outline-none focus:border-primary/50" /></label><label className="space-y-2"><span className="text-sm font-semibold text-slate-200">{trWeb('web_text.fin_425106', 'Fin')}</span><input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className="w-full rounded-xl border border-white/10 bg-surface-sunken px-4 py-3 text-white outline-none focus:border-primary/50" /></label></div></div>
                {sectionLoading && <div className="flex items-center gap-3 rounded-2xl border border-white/10 bg-white/5 px-4 py-3 text-sm text-slate-300"><Loader2 className="h-4 w-4 animate-spin text-primary" />{trWeb('web_text.chargement_des_commandes_a8084b', 'Chargement des commandes...')}</div>}
                <div className="grid grid-cols-1 gap-6 xl:grid-cols-[1fr_0.9fr]"><div className="space-y-4">{!sectionLoading && orders.length === 0 && <div className="rounded-2xl border border-dashed border-white/10 bg-white/5 p-10 text-center text-sm text-slate-400">{t('supplier_portal_text.no_orders')}</div>}{orders.map((order) => <button key={order.order_id} type="button" onClick={() => setSelectedOrder(order)} className={`w-full rounded-2xl border p-5 text-left ${selectedOrder?.order_id === order.order_id ? 'border-primary bg-primary/10' : 'border-white/10 bg-white/5 hover:bg-white/10'}`}><div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between"><div><div className="text-lg font-black text-white">{order.shopkeeper_name}</div><div className="mt-1 text-sm text-slate-400">{order.order_id} - {fmtDate(order.created_at)}</div>{order.is_old_pending && <div className="mt-1 text-sm font-bold text-rose-300">{t('supplier_experience.old_pending_badge', { days: order.pending_age_days ?? 0 })}</div>}</div><span className={`rounded-full border px-3 py-1 text-xs font-bold ${statusTone(order.status)}`}>{statusLabel(order.status)}</span></div><div className="grid grid-cols-1 gap-3 text-sm text-slate-300 sm:grid-cols-3"><div className="rounded-xl border border-white/10 bg-surface-sunken px-4 py-3"><div className="text-xs font-bold uppercase tracking-[0.2em] text-slate-500">{trWeb('web_text.montant_4adcd9', 'Montant')}</div><div className="mt-2 font-black text-white">{fmtCurrency(order.total_amount)}</div></div><div className="rounded-xl border border-white/10 bg-surface-sunken px-4 py-3"><div className="text-xs font-bold uppercase tracking-[0.2em] text-slate-500">{trWeb('web_text.articles_7c4228', 'Articles')}</div><div className="mt-2 font-black text-white">{order.items_count || order.items?.length || 0}</div></div><div className="rounded-xl border border-white/10 bg-surface-sunken px-4 py-3"><div className="text-xs font-bold uppercase tracking-[0.2em] text-slate-500">{trWeb('web_text.livraison_5755a8', 'Livraison')}</div><div className="mt-2 font-black text-white">{fmtDate(order.expected_delivery)}</div></div></div></button>)}</div><aside className="rounded-2xl border border-white/10 bg-white/5 p-6">{!selectedOrder ? <div className="flex min-h-[340px] flex-col items-center justify-center text-center"><ShoppingCart className="mb-4 h-12 w-12 text-slate-600" /><h3 className="text-lg font-black text-white">{t('supplier_portal_text.select_order')}</h3><p className="mt-2 max-w-sm text-sm text-slate-400">{t('supplier_portal_text.order_details')}</p></div> : <div className="space-y-5"><div><div className="flex flex-wrap items-center gap-3"><h3 className="text-xl font-black text-white">{selectedOrder.shopkeeper_name}</h3><span className={`rounded-full border px-3 py-1 text-xs font-bold ${statusTone(selectedOrder.status)}`}>{statusLabel(selectedOrder.status)}</span></div><div className="mt-2 text-sm text-slate-400">{t('supplier_actions.created', { id: selectedOrder.order_id, date: fmtDate(selectedOrder.created_at) })}</div></div><div className="grid grid-cols-2 gap-4"><div className="rounded-xl border border-white/10 bg-surface-sunken p-4"><div className="text-xs font-bold uppercase tracking-[0.2em] text-slate-500">{trWeb('web_text.montant_4adcd9', 'Montant')}</div><div className="mt-2 text-2xl font-black text-white">{fmtCurrency(selectedOrder.total_amount)}</div></div><div className="rounded-xl border border-white/10 bg-surface-sunken p-4"><div className="text-xs font-bold uppercase tracking-[0.2em] text-slate-500">{t('supplier_portal_text.requested_delivery')}</div><div className="mt-2 text-lg font-black text-white">{fmtDate(selectedOrder.expected_delivery)}</div></div></div>{selectedOrder.notes && <div className="rounded-xl border border-white/10 bg-surface-sunken p-4"><div className="mb-2 text-xs font-bold uppercase tracking-[0.2em] text-slate-500">{t('supplier_portal_text.merchant_note')}</div><div className="text-sm leading-6 text-slate-300">{selectedOrder.notes}</div></div>}{selectedOrder.delivery && <div><div className="mb-3 text-sm font-bold uppercase tracking-[0.2em] text-slate-500">{t('supplier_experience.delivery_title')}</div><div className="space-y-2 rounded-xl border border-white/10 bg-surface-sunken p-4 text-sm text-slate-300"><div>{t('supplier_experience.delivery_address')} : {selectedOrder.delivery.delivery_address ? `${selectedOrder.delivery.delivery_address}${selectedOrder.delivery.delivery_city ? `, ${selectedOrder.delivery.delivery_city}` : ''}` : trWeb('web_text.non_precisee_d47b06', 'Non précisée')}</div><div>{t('supplier_experience.delivery_phone')} : {selectedOrder.delivery.delivery_phone || trWeb('web_text.non_precise_43f01d', 'Non précisé')}</div>{!selectedOrder.delivery.delivery_complete && <div className="text-amber-200">{t('supplier_experience.delivery_missing', { fields: selectedOrder.delivery.delivery_missing.join(', ') })}</div>}{selectedOrder.delivery.next_step && <div>{t('supplier_experience.next_step')} : {selectedOrder.delivery.next_step}</div>}</div></div>}<div><div className="mb-3 text-sm font-bold uppercase tracking-[0.2em] text-slate-500">{trWeb('web_text.lignes_de_commande_ca1d2a', 'Lignes de commande')}</div><div className="space-y-3">{(selectedOrder.items || []).map((item) => <div key={item.item_id} className="rounded-xl border border-white/10 bg-surface-sunken p-4"><div className="flex items-start justify-between gap-4"><div><div className="font-semibold text-white">{item.product_name || item.product?.name || trWeb('web_text.produit_ff673d', 'Produit')}</div><div className="mt-1 text-sm text-slate-400">{item.quantity} x {fmtCurrency(item.unit_price)}</div></div><div className="text-right"><div className="text-lg font-black text-primary">{fmtCurrency(item.total_price)}</div>{typeof selectedOrder.received_items?.[item.item_id] === 'number' && <div className="mt-1 text-xs text-slate-500">{t('supplier_actions.received', { quantity: selectedOrder.received_items[item.item_id] })}</div>}</div></div></div>)}</div></div><SupplierDebtCard orderId={selectedOrder.order_id} role="supplier" initialDebt={selectedOrder.debt} items={selectedOrder.items} orderStatus={selectedOrder.status} onChanged={() => void loadOrders()} /><div><div className="mb-3 text-sm font-bold uppercase tracking-[0.2em] text-slate-500">{trWeb('web_text.actions_disponibles_9895b0', 'Actions disponibles')}</div><div className="flex flex-wrap gap-3">{orderActions(selectedOrder).length === 0 && <div className="text-sm text-slate-500">{t('supplier_portal_text.no_action')}</div>}{orderActions(selectedOrder).map((action) => <button key={action.value} type="button" onClick={() => void updateOrderStatus(selectedOrder, action.value)} disabled={busyId === selectedOrder.order_id} className={`rounded-xl px-4 py-3 text-sm font-bold text-white ${action.value === 'cancelled' ? 'bg-rose-500/15 text-rose-100' : action.value === 'shipped' ? 'bg-sky-500/15 text-sky-100' : 'bg-primary'}`}>{busyId === selectedOrder.order_id ? t('supplier_actions.processing') : t(`supplier_actions.${action.label}`)}</button>)}</div></div></div>}</aside></div>
            </div>}
            {activeSection === 'messages' && <div className="grid grid-cols-1 gap-6 xl:grid-cols-[0.8fr_1.2fr]">
                <div className="rounded-2xl border border-white/10 bg-white/5 p-6">
                    <div className="mb-4 text-lg font-black text-white">{t('supplier_experience.messages_title')}</div>
                    {conversations.length === 0 && <div className="text-sm text-slate-400">{trWeb('web_text.aucune_conversation_pour_le_moment_un_5857d0', 'Aucune conversation pour le moment. Un commerçant rattaché pourra vous écrire ici, comme sur le mobile.')}</div>}
                    <div className="space-y-3">{conversations.map((conversation) => <button key={conversation.conversation_id} type="button" onClick={() => void openConversation(conversation)} className="flex w-full items-center justify-between gap-3 rounded-xl border border-white/10 bg-surface-sunken px-4 py-3 text-left hover:bg-white/5"><span><span className="block font-bold text-white">{conversation.shopkeeper_name}</span><span className="block truncate text-sm text-slate-400">{conversation.last_message || ''}</span></span>{conversation.unread_supplier > 0 && <span className="rounded-full bg-primary px-2 py-0.5 text-xs font-black text-white">{conversation.unread_supplier}</span>}</button>)}</div>
                </div>
                <div className="rounded-2xl border border-white/10 bg-white/5 p-6">
                    {selectedConversation ? <>
                        <div className="mb-4 text-lg font-black text-white">{selectedConversation.shopkeeper_name}</div>
                        <div className="mb-4 max-h-[420px] space-y-3 overflow-y-auto">{chatMessages.map((message) => <div key={message.message_id} className={`rounded-xl px-4 py-3 text-sm ${message.sender_id === selectedConversation.supplier_id ? 'ml-auto bg-primary/20 text-white' : 'mr-auto bg-surface-sunken text-slate-200'} max-w-[85%]`}><div>{message.content}</div><div className="mt-1 text-xs text-slate-400">{fmtDate(message.created_at)}</div></div>)}</div>
                        <div className="flex gap-3"><input value={messageDraft} onChange={(e) => setMessageDraft(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void sendChatMessage(); }} placeholder={trWeb('web_text.ecrivez_votre_message_c640ce', 'Écrivez votre message…')} className="flex-1 rounded-xl border border-white/10 bg-surface-sunken px-4 py-3 text-white outline-none focus:border-primary/50" /><Button variant="primary" size="md" type="button" onClick={() => void sendChatMessage()} className="text-sm">{trWeb('web_text.envoyer_e9ce24', 'Envoyer')}</Button></div>
                    </> : <div className="text-sm text-slate-400">{trWeb('web_text.choisissez_une_conversation_pour_lire_et_4a065e', 'Choisissez une conversation pour lire et répondre, comme sur le mobile.')}</div>}
                </div>
            </div>}
            {activeSection === 'import' && <div className="rounded-2xl border border-white/10 bg-white/5 p-6">
                <div className="mb-1 text-lg font-black text-white">{t('supplier_experience.import_title')}</div>
                <p className="mb-4 text-sm text-slate-400">{trWeb('web_text.importez_votre_catalogue_depuis_un_fichier_7faaa5', 'Importez votre catalogue depuis un fichier CSV ou Excel, comme sur le mobile : analyse, aperçu, puis confirmation. Prix en FCFA.')}</p>
                <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-white/10 bg-surface-sunken px-4 py-3 text-sm font-bold text-white hover:bg-white/5"><Upload className="h-4 w-4" />{trWeb('web_text.choisir_un_fichier_75c27e', 'Choisir un fichier')}<input type="file" accept=".csv,.xls,.xlsx" className="hidden" onChange={(e) => { const file = e.target.files?.[0]; if (file) void parseImportFile(file); }} /></label>
                {busyId === 'import' && <div className="mt-4 text-sm text-slate-300">{trWeb('web_text.traitement_en_cours_0864ca', 'Traitement en cours…')}</div>}
                {importRows.length > 0 && <div className="mt-5 space-y-3">
                    <div className="text-sm text-slate-300">{importFileName} : {importRows.length} {trWeb('web_text.ligne_s_detectee_s_colonnes_reconnues_bbb687', 'ligne(s) détectée(s). Colonnes reconnues :')} {Object.entries(importMapping).map(([field, column]) => `${field} ← ${column}`).join(', ') || trWeb('web_text.aucune_label', 'aucune')}.</div>
                    <Button variant="primary" size="md" type="button" onClick={() => void confirmImport()} disabled={busyId === 'import'} className="text-sm">{trWeb('web_text.confirmer_l_import_dans_le_catalogue_75895c', 'Confirmer l\'import dans le catalogue')}</Button>
                </div>}
            </div>}
            {activeSection === 'invoices' && <div className="rounded-2xl border border-white/10 bg-white/5 p-6">
                <div className="mb-4 text-lg font-black text-white">{t('supplier_experience.invoices_title')}</div>
                {invoices.length === 0 && <div className="text-sm text-slate-400">{trWeb('web_text.aucune_facture_pour_le_moment_les_d5107d', 'Aucune facture pour le moment. Les factures des commandes livrées apparaîtront ici, comme sur le mobile.')}</div>}
                <div className="space-y-3">{invoices.map((invoice) => <div key={invoice.invoice_id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-surface-sunken px-4 py-3"><span><span className="block font-bold text-white">{invoice.invoice_number || trWeb('web_text.facture_3953b9', 'Facture')} — {invoice.shopkeeper_name || invoice.client_name || trWeb('web_text.client_1bdd79', 'Client')}</span><span className="block text-sm text-slate-400">{fmtDate(invoice.created_at)}{invoice.due_date ? trWeb('web_text.echeance_0186ec', '· Échéance : {{v0}}', { v0: (fmtDate(invoice.due_date)) }) : ''}{invoice.debt ? trWeb('web_text.reste_a_payer_2742da', '· Reste à payer : {{v0}}', { v0: (fmtCurrency(invoice.debt.remaining_amount)) }) : ''}</span></span><span className="text-right"><span className="block font-black text-white">{fmtCurrency(invoice.total_amount)}</span><span className="block text-xs font-bold text-slate-400">{invoice.status === 'paid' ? trWeb('web_text.payee_65b240', 'Payée') : invoice.status === 'partial' ? trWeb('web_text.partiellement_payee_25cdcf', 'Partiellement payée') : trWeb('web_text.non_payee_51441d', 'Non payée')}</span></span></div>)}</div>
            </div>}
        </div>
    );
}
