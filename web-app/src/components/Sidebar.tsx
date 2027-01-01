'use client';

import React, { useState, useEffect } from 'react';
import {
    LayoutDashboard,
    Package,
    ShoppingCart,
    Users,
    Settings,
    LogOut,
    TrendingUp,
    Clock,
    CreditCard,
    Globe,
    Truck,
    AlertCircle,
    BarChart3,
    FileText,
    History as HistoryIcon,
    ShieldCheck,
    MessageCircle,
    ChevronDown,
    ChevronRight,
    ClipboardList,
    X,
    UserCheck,
    RefreshCcw,
    Store,
    Factory,
    UtensilsCrossed,
    CalendarCheck,
    ChefHat,
    Bell,
    HelpCircle,
    MapPin,
    Sun,
    Moon,
    GraduationCap,
} from 'lucide-react';
import Image from 'next/image';
import { publicShopUrl } from '../lib/ecommerceDomain';
import { useTranslation } from 'react-i18next';
import { getAccessContext, hasPlatformModule } from '../utils/access';
import { isRestaurantSector } from '../../../shared/restaurant';
import type { UserPermissions } from '../services/api';
import StaffPinSwitchModal from './StaffPinSwitchModal';
import EcommerceStatsPanel from './EcommerceStatsPanel';
import { KeyRound } from 'lucide-react';
import { academy as academyApi, ecommerce as ecommerceApi, stores as storesApi, type Store as StoreRecord } from '../services/api';
import { useTheme } from '../contexts/ThemeContext';
import { trWeb } from '../lib/webText';

interface SidebarProps {
    activeTab: string;
    setActiveTab: (tab: string) => void;
    onLogout: () => void;
    user?: any;
    isMobileOpen: boolean;
    onMobileClose: () => void;
    onOpenChat: () => void;
    onOpenSupport: () => void;
    onOpenNotifications: () => void;
    unreadMessages?: number;
    unreadNotifications?: number;
    unreadAdminAlerts?: number;
    features?: {
        has_production: boolean;
        is_restaurant?: boolean;
        sector?: string;
        restaurant_service_mode?: string | null;
        has_staff_operators?: boolean;
    };
    modules?: Record<string, boolean>;
}

type SidebarItem = {
    id: string;
    icon: any;
    label: string;
    roles?: string[];
    permission?: keyof UserPermissions;
    accountRole?: 'billing_admin' | 'org_admin';
    managerOnly?: boolean;
    operational?: boolean;
};

type SidebarGroup = {
    id: string;
    icon: any;
    label: string;
    children: SidebarItem[];
    roles?: string[];
    permission?: keyof UserPermissions;
    accountRole?: 'billing_admin' | 'org_admin';
    managerOnly?: boolean;
    operational?: boolean;
};

type SidebarSectionHeader = {
    id: string;
    type: 'section';
    label: string;
    badge?: string;
    accent?: 'service' | 'gestion';
};

type SidebarEntry = SidebarSectionHeader | SidebarItem | (SidebarGroup & { children: SidebarItem[] });

function isSectionHeader(entry: SidebarEntry): entry is SidebarSectionHeader {
    return 'type' in entry && entry.type === 'section';
}

function isGroup(entry: SidebarEntry): entry is SidebarGroup {
    return 'children' in entry;
}

export default function Sidebar({
    activeTab,
    setActiveTab,
    onLogout,
    user,
    isMobileOpen,
    onMobileClose,
    onOpenChat,
    onOpenSupport,
    onOpenNotifications,
    unreadMessages = 0,
    unreadNotifications = 0,
    unreadAdminAlerts = 0,
    features,
    modules = {},
}: SidebarProps) {
    const { t } = useTranslation();
    const { isDark, toggleTheme } = useTheme();
    const [academyAvailable, setAcademyAvailable] = useState(false);
    const [showPinSwitch, setShowPinSwitch] = useState(false);

    useEffect(() => {
        let active = true;
        academyApi.status().then((res) => {
            if (active) setAcademyAvailable(Boolean(res?.available));
        }).catch(() => {
            if (active) setAcademyAvailable(false);
        });
        return () => { active = false; };
    }, [user?.user_id, user?.plan]);

    const sector = features?.sector || '';
    const isRestaurant = features?.is_restaurant ?? isRestaurantSector(sector);
    const isFastFood = sector === 'fast_food';
    const isTraiteur = sector === 'traiteur';
    const isCounterOnly = isRestaurant && features?.restaurant_service_mode === 'counter';
    const isProductionOnly = features?.has_production && !isRestaurant;

    // Helper: returns false only when explicitly disabled in modules
    const modEnabled = (key: string) => modules[key] !== false;
    const access = getAccessContext(user);
    const accountRoles = access.accountRoles;
    const effectivePermissions = access.effectivePermissions;
    const isSuperAdmin = access.isSuperAdmin;
    const isOrgAdmin = access.isOrgAdmin;
    const isBillingAdmin = access.isBillingAdmin;
    const hasOperationalAccess = access.hasOperationalAccess;
    const hasEnterpriseLocations = user?.role === 'admin' || user?.role === 'superadmin' || (user?.effective_plan || user?.plan) === 'enterprise';
    const [storeList, setStoreList] = useState<StoreRecord[]>([]);
    const [storesLoading, setStoresLoading] = useState(false);
    const [switchingStoreId, setSwitchingStoreId] = useState<string | null>(null);
    const [openingEcommerceSite, setOpeningEcommerceSite] = useState(false);
    const [ecommerceSite, setEcommerceSite] = useState<{ site_url: string; enabled: boolean } | null>(null);
    const [ecommerceMenuOpen, setEcommerceMenuOpen] = useState(false);
    const [ecommerceStatsOpen, setEcommerceStatsOpen] = useState(false);

    // Entrées communes (toujours visibles)
    const commonBottom: SidebarEntry[] = [
        { id: 'admin', icon: ShieldCheck, label: t('tabs.admin'), roles: ['admin', 'superadmin'] },
        {
            id: 'account_group',
            icon: Settings,
            label: t('settings.account'),
            children: [
                { id: 'subscription', icon: CreditCard, label: t('tabs.subscription'), roles: ['shopkeeper', 'staff', 'admin'], accountRole: 'billing_admin' },
                { id: 'settings', icon: Settings, label: t('admin.segments.settings'), roles: ['shopkeeper', 'staff', 'admin'], accountRole: 'org_admin' },
            ],
        },
    ];

    const serviceModeBadge =
        features?.restaurant_service_mode === 'counter'
            ? 'Comptoir'
            : features?.restaurant_service_mode === 'hybrid'
                ? 'Hybride'
                : 'À table';

    const menuEntries: SidebarEntry[] = isRestaurant ? [
        // ── ESPACE SERVICE (en direct pendant le coup de feu) ──
        { id: 'sec_service', type: 'section', label: trWeb('web_text.service_329cb8', 'Service'), badge: serviceModeBadge, accent: 'service' },
        ...(!isCounterOnly ? [
            { id: 'tables', icon: UtensilsCrossed, label: 'Salle & Tables', roles: ['shopkeeper', 'staff', 'admin'], permission: 'pos' as keyof UserPermissions },
        ] : []),
        { id: 'pos', icon: ShoppingCart, label: isCounterOnly ? 'Comptoir & Caisse' : 'Caisse & Additions', roles: ['shopkeeper', 'staff', 'admin'], permission: 'pos' },
        { id: 'kitchen', icon: ChefHat, label: isTraiteur ? trWeb('web_text.atelier_preparation_424e29', 'Atelier / Préparation') : trWeb('web_text.cuisine_kds_26bfb6', 'Cuisine (KDS)'), roles: ['shopkeeper', 'staff', 'admin'], permission: 'kitchen' as keyof UserPermissions },
        ...(!isCounterOnly && !isTraiteur ? [
            { id: 'reservations', icon: CalendarCheck, label: t('sidebar.reservations'), roles: ['shopkeeper', 'staff', 'admin'], permission: 'pos' as keyof UserPermissions },
        ] : []),
        ...(ecommerceSite?.enabled ? [
            { id: 'orders', icon: ClipboardList, label: trWeb('web_text.commandes_en_ligne_c1013e', 'Commandes en ligne'), roles: ['shopkeeper', 'staff', 'admin'], permission: 'pos' as keyof UserPermissions },
        ] : []),

        // ── ESPACE GESTION (back-office gérant) ───────────────
        { id: 'sec_gestion', type: 'section', label: trWeb('web_text.gestion_30af5a', 'Gestion'), accent: 'gestion' },
        { id: 'dashboard', icon: LayoutDashboard, label: t('dashboard.title'), roles: ['shopkeeper', 'staff', 'admin'], permission: 'dashboard' },
        { id: 'inventory', icon: UtensilsCrossed, label: trWeb('web_text.carte_ingredients_452680', 'Carte & Ingrédients'), roles: ['shopkeeper', 'staff', 'admin'], permission: 'stock' as keyof UserPermissions },
        { id: 'production', icon: Factory, label: 'Fiches techniques', roles: ['shopkeeper', 'staff', 'admin'], permission: 'stock' as keyof UserPermissions },
        { id: 'alerts', icon: AlertCircle, label: trWeb('web_text.alertes_ingredients_d76d9b', 'Alertes Ingrédients'), roles: ['shopkeeper', 'staff', 'admin'], permission: 'stock' as keyof UserPermissions },
        { id: 'crm', icon: Users, label: 'Clients & Ardoises', roles: ['shopkeeper', 'staff', 'admin'], permission: 'crm' as keyof UserPermissions },
        { id: 'suppliers', icon: Truck, label: trWeb('web_text.fournisseurs_06b6d8', 'Fournisseurs'), roles: ['shopkeeper', 'staff', 'admin'], permission: 'suppliers' as keyof UserPermissions },
        ...(ecommerceSite?.enabled ? [
            { id: 'ecommerce', icon: Globe, label: trWeb('web_text.menu_commande_en_ligne_3d8ed7', 'Menu & Commande en ligne'), roles: ['shopkeeper', 'staff', 'admin'], permission: 'pos' as keyof UserPermissions },
        ] : []),
        { id: 'accounting', icon: TrendingUp, label: t('admin.segments.finance'), roles: ['shopkeeper', 'staff', 'admin'], permission: 'accounting' },
        { id: 'reports', icon: FileText, label: t('sidebar.reports'), roles: ['shopkeeper', 'staff', 'admin'], permission: 'accounting' },
        { id: 'staff', icon: UserCheck, label: t('sidebar.staff'), roles: ['shopkeeper', 'admin', 'staff'], permission: 'staff' },
        { id: 'multi_stores', icon: Store, label: trWeb('web_text.mes_etablissements_e04da9', 'Mes établissements'), roles: ['shopkeeper', 'staff', 'admin'], accountRole: 'org_admin', managerOnly: true },
        {
            id: 'system_group', icon: Clock, label: t('sidebar.system'), roles: ['shopkeeper', 'staff', 'admin'], accountRole: 'org_admin', managerOnly: true,
            children: [{ id: 'activity', icon: Clock, label: t('sidebar.system_history'), roles: ['shopkeeper', 'staff', 'admin'], accountRole: 'org_admin' }],
        },
        ...commonBottom,
    ] : isProductionOnly ? [
        // ── PRODUCTION (boulangerie, couture, forge…) ─────────────
        { id: 'dashboard', icon: LayoutDashboard, label: t('dashboard.title'), roles: ['shopkeeper', 'staff', 'admin'], permission: 'dashboard' },
        { id: 'multi_stores', icon: Store, label: t('sidebar.multi_stores'), roles: ['shopkeeper', 'staff', 'admin'], accountRole: 'org_admin', managerOnly: true },
        { id: 'pos', icon: ShoppingCart, label: t('sidebar.pos'), roles: ['shopkeeper', 'staff', 'admin'], permission: 'pos' },
        { id: 'production', icon: Factory, label: t('production.title'), roles: ['shopkeeper', 'staff', 'admin'], permission: 'stock' },
        {
            id: 'stock_group', icon: Package, label: t('sidebar.stock_inventory'), roles: ['shopkeeper', 'staff', 'admin'],
            children: [
                { id: 'inventory', icon: Package, label: t('common.stock'), roles: ['shopkeeper', 'staff', 'admin'], permission: 'stock' },
                ...(hasEnterpriseLocations ? [{ id: 'locations', icon: MapPin, label: t('settings_workspace.stores.locations.title'), roles: ['shopkeeper', 'staff', 'admin'], permission: 'stock' } as SidebarItem] : []),
                { id: 'alerts', icon: AlertCircle, label: t('alerts.title'), roles: ['shopkeeper', 'staff', 'admin'], permission: 'stock' },
                { id: 'stock_history', icon: HistoryIcon, label: t('sidebar.stock_history'), roles: ['shopkeeper', 'staff', 'admin'], permission: 'stock' },
                { id: 'expiry_alerts', icon: AlertCircle, label: t('sidebar.expiry'), roles: ['shopkeeper', 'staff', 'admin'], permission: 'stock' },
            ],
        },
        { id: 'accounting', icon: TrendingUp, label: t('admin.segments.finance'), roles: ['shopkeeper', 'staff', 'admin'], permission: 'accounting' },
        { id: 'staff', icon: UserCheck, label: t('sidebar.staff'), roles: ['shopkeeper', 'admin', 'staff'], permission: 'staff' },
        {
            id: 'suppliers_group', icon: Truck, label: t('tabs.suppliers'), roles: ['shopkeeper', 'staff', 'supplier', 'admin'],
            children: [
                { id: 'suppliers', icon: Users, label: t('sidebar.my_suppliers'), roles: ['shopkeeper', 'staff', 'admin'], permission: 'suppliers' },
                { id: 'supplier_portal', icon: Truck, label: t('sidebar.supplier_portal'), roles: ['supplier', 'admin'] },
            ],
        },
        {
            id: 'system_group', icon: Clock, label: t('sidebar.system'), roles: ['shopkeeper', 'staff', 'admin'], accountRole: 'org_admin', managerOnly: true,
            children: [{ id: 'activity', icon: Clock, label: t('sidebar.system_history'), roles: ['shopkeeper', 'staff', 'admin'], accountRole: 'org_admin' }],
        },
        ...commonBottom,
    ] : [
        // ── COMMERCE (défaut) ─────────────────────────────────────
        { id: 'dashboard', icon: LayoutDashboard, label: t('dashboard.title'), roles: ['shopkeeper', 'staff', 'admin'], permission: 'dashboard' },
        { id: 'multi_stores', icon: Store, label: t('sidebar.multi_stores'), roles: ['shopkeeper', 'staff', 'admin'], accountRole: 'org_admin', managerOnly: true },
        { id: 'pos', icon: ShoppingCart, label: t('sidebar.pos'), roles: ['shopkeeper', 'staff', 'admin'], permission: 'pos' },
        // Commandes en ligne : visibles seulement une fois la boutique en ligne activée.
        ...(ecommerceSite?.enabled ? [{ id: 'orders', icon: ClipboardList, label: t('tabs.orders'), roles: ['shopkeeper', 'staff', 'admin'], permission: 'stock' } as SidebarItem] : []),
        { id: 'accounting', icon: TrendingUp, label: t('admin.segments.finance'), roles: ['shopkeeper', 'staff', 'admin'], permission: 'accounting' },
        { id: 'reports', icon: FileText, label: t('sidebar.reports'), roles: ['shopkeeper', 'staff', 'admin'], permission: 'accounting' },
        {
            id: 'stock_group', icon: Package, label: t('sidebar.stock_inventory'), roles: ['shopkeeper', 'staff', 'admin'],
            children: [
                { id: 'inventory', icon: Package, label: t('common.stock'), roles: ['shopkeeper', 'staff', 'admin'], permission: 'stock' },
                ...(hasEnterpriseLocations ? [{ id: 'locations', icon: MapPin, label: t('settings_workspace.stores.locations.title'), roles: ['shopkeeper', 'staff', 'admin'], permission: 'stock' } as SidebarItem] : []),
                { id: 'alerts', icon: AlertCircle, label: t('alerts.title'), roles: ['shopkeeper', 'staff', 'admin'], permission: 'stock' },
                { id: 'stock_history', icon: HistoryIcon, label: t('sidebar.stock_history'), roles: ['shopkeeper', 'staff', 'admin'], permission: 'stock' },
                { id: 'inventory_counting', icon: RefreshCcw, label: t('dashboard.rotating_inventory'), roles: ['shopkeeper', 'staff', 'admin'], permission: 'stock' },
                { id: 'expiry_alerts', icon: AlertCircle, label: t('sidebar.expiry'), roles: ['shopkeeper', 'staff', 'admin'], permission: 'stock' },
                { id: 'stats', icon: BarChart3, label: t('sidebar.abc_analysis'), roles: ['shopkeeper', 'staff', 'admin'], permission: 'stock', managerOnly: true },
            ],
        },
        { id: 'crm', icon: Users, label: t('crm.title'), roles: ['shopkeeper', 'staff', 'admin'], permission: 'crm' },
        ...(hasEnterpriseLocations ? [{ id: 'planner', icon: CalendarCheck, label: t('planner.title'), roles: ['shopkeeper', 'staff', 'admin'] } as SidebarItem] : []),
        { id: 'staff', icon: UserCheck, label: t('sidebar.staff'), roles: ['shopkeeper', 'admin', 'staff'], permission: 'staff' },
        {
            id: 'suppliers_group', icon: Truck, label: t('tabs.suppliers'), roles: ['shopkeeper', 'staff', 'supplier', 'admin'],
            children: [
                { id: 'suppliers', icon: Users, label: t('sidebar.my_suppliers'), roles: ['shopkeeper', 'staff', 'admin'], permission: 'suppliers' },
                { id: 'supplier_portal', icon: Truck, label: t('sidebar.supplier_portal'), roles: ['supplier', 'admin'] },
            ],
        },
        {
            id: 'system_group', icon: Clock, label: t('sidebar.system'), roles: ['shopkeeper', 'staff', 'admin'], accountRole: 'org_admin', managerOnly: true,
            children: [{ id: 'activity', icon: Clock, label: t('sidebar.system_history'), roles: ['shopkeeper', 'staff', 'admin'], accountRole: 'org_admin' }],
        },
        ...commonBottom,
    ];

    // IDs that can be disabled via modules dict
    const MODULE_GATED: Record<string, string> = {
        reservations: 'reservations',
        kitchen: 'kitchen',
        crm: 'crm',
        orders: 'orders',
        accounting: 'accounting',
        reports: 'accounting',
        inventory: 'stock_management',
        inventory_counting: 'stock_management',
        locations: 'stock_management',
        alerts: 'alerts',
        stock_history: 'history',
        expiry_alerts: 'alerts',
        stats: 'statistics',
    };

    const filteredMenuEntries = menuEntries.filter(entry => {
        const modKey = MODULE_GATED[entry.id];
        if (modKey) return modEnabled(modKey);
        return true;
    });

    const canSeeItem = (roles?: string[], permission?: keyof UserPermissions, accountRole?: 'billing_admin' | 'org_admin', managerOnly?: boolean) => {
        if (!roles) return true;
        if (!user) return true;
        if (isSuperAdmin) return true;
        if (user.role === 'supplier') return roles.includes(user.role);
        // Fournisseurs : module activé par l'admin Stockman, coupé par défaut.
        if (permission === 'suppliers' && !hasPlatformModule(user, 'suppliers')) return false;
        if (managerOnly && !isOrgAdmin) return false;
        if (accountRole === 'billing_admin' && !isBillingAdmin) return false;
        if (accountRole === 'org_admin' && !isOrgAdmin) return false;
        if (!hasOperationalAccess && accountRole !== 'billing_admin') return false;
        if (!roles.includes(user.role)) return false;
        if (permission && !isOrgAdmin) {
            if (permission === 'kitchen') {
                const rawPerms = user.permissions as Record<string, unknown> | undefined;
                const storePerms = user.active_store_id
                    ? ((user.store_permissions?.[user.active_store_id] as Record<string, unknown> | undefined) || undefined)
                    : undefined;
                const kitchenExplicit = Boolean(
                    (rawPerms && 'kitchen' in rawPerms) || (storePerms && 'kitchen' in storePerms),
                );
                const perm = kitchenExplicit ? effectivePermissions.kitchen : effectivePermissions.pos;
                return perm === 'read' || perm === 'write';
            }
            const perm = effectivePermissions[permission];
            return perm === 'read' || perm === 'write';
        }
        return true;
    };

    useEffect(() => {
        let cancelled = false;

        if (!user || user.role === 'supplier') {
            setStoreList([]);
            setStoresLoading(false);
            setSwitchingStoreId(null);
            return () => {
                cancelled = true;
            };
        }

        setStoresLoading(true);
        storesApi.list()
            .then((stores) => {
                if (cancelled) return;
                setStoreList(stores || []);
            })
            .catch(() => {
                if (cancelled) return;
                setStoreList([]);
            })
            .finally(() => {
                if (cancelled) return;
                setStoresLoading(false);
            });

        return () => {
            cancelled = true;
        };
    }, [user?.user_id, user?.active_store_id, (user?.store_ids || []).join(',')]);

    const refreshEcommerceSite = React.useCallback(() => {
        let cancelled = false;
        if (!user || user.role === 'supplier' || !hasOperationalAccess) {
            setEcommerceSite(null);
            return () => { cancelled = true; };
        }
        ecommerceApi.getSite()
            .then((site) => {
                if (cancelled) return;
                setEcommerceSite(site?.enabled ? { site_url: site.site_url, enabled: true } : null);
            })
            .catch(() => {
                if (!cancelled) setEcommerceSite(null);
            });
        return () => {
            cancelled = true;
        };
    }, [hasOperationalAccess, user, user?.active_store_id]);

    useEffect(() => refreshEcommerceSite(), [refreshEcommerceSite]);

    useEffect(() => {
        window.addEventListener('ecommerce:changed', refreshEcommerceSite);
        return () => window.removeEventListener('ecommerce:changed', refreshEcommerceSite);
    }, [refreshEcommerceSite]);

    // Pastille de « Commandes » : nombre de commandes E-com qui attendent un geste. Recalculée au chargement,
    // au retour sur l'onglet du navigateur, après chaque chargement des commandes et toutes les deux minutes
    // tant que la page est visible ; aucune notification n'est envoyée.
    const [ordersActionCount, setOrdersActionCount] = useState(0);
    const showsOnlineOrders = Boolean(ecommerceSite?.enabled);
    useEffect(() => {
        if (!showsOnlineOrders) {
            setOrdersActionCount(0);
            return;
        }
        let cancelled = false;
        const refresh = () => {
            if (document.visibilityState !== 'visible') return;
            ecommerceApi.getActionCount()
                .then((result) => { if (!cancelled) setOrdersActionCount(Math.max(0, Number(result?.count) || 0)); })
                .catch(() => null);
        };
        refresh();
        const interval = window.setInterval(refresh, 120000);
        window.addEventListener('ecommerce:orders-changed', refresh);
        document.addEventListener('visibilitychange', refresh);
        return () => {
            cancelled = true;
            window.clearInterval(interval);
            window.removeEventListener('ecommerce:orders-changed', refresh);
            document.removeEventListener('visibilitychange', refresh);
        };
    }, [showsOnlineOrders, user?.user_id, user?.active_store_id]);

    const activeStore = storeList.find((store) => store.store_id === user?.active_store_id) || null;
    const canSwitchStores = storeList.length > 1;

    const handleStoreSwitch = async (storeId: string) => {
        if (!storeId || storeId === user?.active_store_id) {
            return;
        }
        setSwitchingStoreId(storeId);
        try {
            await storesApi.setActive(storeId);
            window.location.reload();
        } catch (error) {
            console.error(error);
            setSwitchingStoreId(null);
        }
    };

    const openEcommerceSite = async () => {
        if (openingEcommerceSite) return;
        setOpeningEcommerceSite(true);
        try {
            const site = await ecommerceApi.getSite();
            const publicUrl = publicShopUrl(site);
            if (site?.enabled && publicUrl) {
                const url = new URL(publicUrl);
                url.searchParams.set('preview', '1');
                window.open(url.toString(), '_blank', 'noopener,noreferrer');
            }
        } catch (error) {
            console.error(error);
        } finally {
            setOpeningEcommerceSite(false);
        }
    };

    const openEcommerceStats = () => {
        setEcommerceMenuOpen(false);
        setEcommerceStatsOpen(true);
    };

    // Bouton « Voir mes statistiques » des réglages marketing.
    useEffect(() => {
        const open = () => setEcommerceStatsOpen(true);
        window.addEventListener('ecommerce:open-stats', open);
        return () => window.removeEventListener('ecommerce:open-stats', open);
    }, []);

    // Entrées principales de la boutique, comme chez Shopify : Boutique,
    // Commandes, Promotions, Marketing et Statistiques se trouvent sans
    // fouiller les réglages, même avant la mise en ligne.
    const openEcommerceSettings = (step?: string) => {
        setEcommerceMenuOpen(false);
        if (typeof window !== 'undefined') {
            window.sessionStorage.setItem('settings:target-section', 'ecommerce');
            if (step) window.sessionStorage.setItem('settings:ecommerce-step', step);
            else window.sessionStorage.removeItem('settings:ecommerce-step');
        }
        handleTabClick('settings');
        window.setTimeout(() => window.dispatchEvent(new Event('settings:open-ecommerce')), 0);
    };

    const getDefaultOpenGroups = (): Set<string> => {
        const open = new Set<string>();
        for (const entry of menuEntries) {
            if (isGroup(entry)) {
                for (const child of entry.children) {
                    if (child.id === activeTab) {
                        open.add(entry.id);
                    }
                }
            }
        }
        return open;
    };

    const [openGroups, setOpenGroups] = useState<Set<string>>(getDefaultOpenGroups);

    useEffect(() => {
        for (const entry of menuEntries) {
            if (isGroup(entry)) {
                for (const child of entry.children) {
                    if (child.id === activeTab) {
                        setOpenGroups(prev => new Set([...prev, entry.id]));
                        return;
                    }
                }
            }
        }
    }, [activeTab]);

    const toggleGroup = (groupId: string) => {
        setOpenGroups(prev => {
            const next = new Set(prev);
            if (next.has(groupId)) {
                next.delete(groupId);
            } else {
                next.add(groupId);
            }
            return next;
        });
    };

    const handleTabClick = (tabId: string) => {
        setActiveTab(tabId);
        onMobileClose();
    };

    const renderItem = (item: SidebarItem, indent = false) => {
        const modKey = MODULE_GATED[item.id];
        if (modKey && !modEnabled(modKey)) return null;
        if (!canSeeItem(item.roles, item.permission, item.accountRole, item.managerOnly)) return null;
        const Icon = item.icon;
        const isActive = activeTab === item.id;
        return (
            <a
                key={item.id}
                href={`#${item.id}`}
                onClick={(event) => {
                    const isPrimaryClick = event.button === 0;
                    const hasModifier = event.metaKey || event.ctrlKey || event.shiftKey || event.altKey;
                    if (!isPrimaryClick || hasModifier) return;
                    event.preventDefault();
                    handleTabClick(item.id);
                }}
                className={`w-full flex items-center gap-3 rounded-xl transition-all duration-200 group ${indent ? 'py-2 pl-8 pr-3' : 'p-3'
                    } ${isActive
                        ? 'bg-primary/10 text-primary border border-primary/20'
                        : 'text-slate-400 hover:bg-white/5 hover:text-white'
                    }`}
            >
                <Icon
                    size={16}
                    className={isActive ? 'text-primary shrink-0' : 'group-hover:text-primary transition-colors shrink-0'}
                />
                <span className="font-medium text-sm text-left">{item.label}</span>
                {item.id === 'orders' && ordersActionCount > 0 && (
                    <span
                        aria-label={trWeb('web_text.commande_s_a_traiter_da74ff', '{{v0}} commande(s) à traiter', { v0: (ordersActionCount) })}
                        className="ml-auto min-w-[20px] rounded-full bg-amber-500 px-1.5 py-0.5 text-center text-[11px] font-black leading-4 text-white"
                    >
                        {ordersActionCount > 9 ? '9+' : ordersActionCount}
                    </span>
                )}
                {item.id === 'admin' && unreadAdminAlerts > 0 && (
                    <span
                        aria-label={`${unreadAdminAlerts} alerte(s) ou message(s) admin non lu(s)`}
                        className="ml-auto min-w-[20px] rounded-full bg-rose-500 px-1.5 py-0.5 text-center text-[11px] font-black leading-4 text-white"
                    >
                        {unreadAdminAlerts > 99 ? '99+' : unreadAdminAlerts}
                    </span>
                )}
            </a>
        );
    };

    const renderGroup = (group: SidebarGroup) => {
        if (!canSeeItem(group.roles, group.permission, group.accountRole, group.managerOnly)) return null;
        const visibleChildren = group.children.filter(c => {
            const modKey = MODULE_GATED[c.id];
            return (!modKey || modEnabled(modKey)) && canSeeItem(c.roles, c.permission, c.accountRole, c.managerOnly);
        });
        if (visibleChildren.length === 0) return null;

        const isOpen = openGroups.has(group.id);
        const hasActiveChild = group.children.some(c => c.id === activeTab);
        const GroupIcon = group.icon;

        return (
            <div key={group.id} className="flex flex-col">
                <button
                    onClick={() => toggleGroup(group.id)}
                    className={`flex items-center gap-3 p-3 rounded-xl transition-all duration-200 group ${hasActiveChild
                        ? 'text-primary'
                        : 'text-slate-400 hover:bg-white/5 hover:text-white'
                        }`}
                >
                    <GroupIcon
                        size={16}
                        className={hasActiveChild ? 'text-primary shrink-0' : 'group-hover:text-primary transition-colors shrink-0'}
                    />
                    <span className="font-medium text-sm flex-1 text-left">{group.label}</span>
                    {isOpen
                        ? <ChevronDown size={13} className="shrink-0 opacity-60" />
                        : <ChevronRight size={13} className="shrink-0 opacity-60" />
                    }
                </button>

                <div
                    className={`overflow-hidden transition-all duration-300 ease-in-out ${isOpen ? 'max-h-[400px] opacity-100' : 'max-h-0 opacity-0'
                        }`}
                >
                    <div className="flex flex-col gap-0.5 py-1 pl-3 border-l border-white/10 ml-5 mt-0.5">
                        {visibleChildren.map(child => renderItem(child, true))}
                    </div>
                </div>
            </div>
        );
    };

    return (
        <>
            {/* Mobile overlay */}
            {isMobileOpen && (
                <div
                    className="fixed inset-0 bg-black/60 z-40 md:hidden backdrop-blur-sm"
                    onClick={onMobileClose}
                />
            )}

            {ecommerceStatsOpen && (
                <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
                    <div className="max-h-[90vh] w-full max-w-5xl overflow-y-auto rounded-3xl border border-white/10 bg-background p-6 shadow-2xl">
                        <div className="mb-5 flex items-start justify-between gap-4">
                            <div>
                                <p className="text-xs font-black uppercase tracking-[0.2em] text-primary">{trWeb('web_text.statistiques_e_com_ab3f63', 'Statistiques E-com')}</p>
                                <h2 className="mt-1 text-2xl font-black text-white">{trWeb('web_text.performance_de_la_boutique_0f0610', 'Performance de la boutique')}</h2>
                                <p className="mt-1 text-sm text-slate-400">{trWeb('web_text.choisissez_la_periode_7_30_ou_ebb3c3', 'Choisissez la période : 7, 30 ou 90 jours.')}</p>
                            </div>
                            <button type="button" onClick={() => setEcommerceStatsOpen(false)} className="rounded-full border border-white/10 p-2 text-slate-400 hover:text-white">
                                <X size={18} />
                            </button>
                        </div>
                        <EcommerceStatsPanel
                            onOpenOrders={() => { setEcommerceStatsOpen(false); handleTabClick('orders'); }}
                            onOpenSettings={() => { setEcommerceStatsOpen(false); openEcommerceSettings(); }}
                        />
                    </div>
                </div>
            )}

            <aside
                className={`w-64 max-w-[calc(100vw-2rem)] h-dvh theme-sidebar border-r flex flex-col p-4 shrink-0 transition-transform duration-300 fixed left-0 top-0 z-50 md:static md:z-auto ${isMobileOpen ? 'visible translate-x-0' : 'invisible -translate-x-full md:visible md:translate-x-0'
                    }`}
            >
                {/* Logo + Theme Toggle */}
                <div className="flex items-center gap-2.5 mb-6 px-1">
                    <Image
                        src="/icon.png"
                        alt={trWeb('web_text.stockman_e14846', 'Stockman')}
                        width={36}
                        height={36}
                        className="rounded-lg shrink-0"
                    />
                    <h2 className="text-xl text-gradient tracking-tight flex-1">{trWeb('web_text.stockman_e14846', 'Stockman')}</h2>
                    <button
                        onClick={toggleTheme}
                        className="p-1.5 rounded-lg hover:bg-white/5 transition-colors theme-text-muted"
                        title={isDark ? 'Mode clair' : trWeb('web_text.mode_sombre_18a505', 'Mode sombre')}
                    >
                        {isDark ? <Sun size={16} /> : <Moon size={16} />}
                    </button>
                    <button
                        onClick={onMobileClose}
                        className="md:hidden theme-text-muted hover:text-foreground transition-colors p-1"
                    >
                        <X size={18} />
                    </button>
                </div>

                {hasOperationalAccess && user?.role !== 'supplier' && (
                    <div className="relative mb-4">
                        <button
                            type="button"
                            onClick={() => setEcommerceMenuOpen((open) => !open)}
                            disabled={openingEcommerceSite}
                            className="flex w-full items-center gap-3 rounded-2xl border border-primary/25 bg-primary/10 px-4 py-3 text-left text-primary transition-all hover:bg-primary/15 disabled:opacity-60"
                        >
                            <Globe size={17} className="shrink-0" />
                            <span className="flex-1 text-sm font-black">{trWeb('web_text.boutique_en_ligne_9e4adc', 'Boutique en ligne')}</span>
                            <span className="text-[11px] font-bold text-slate-400">{ecommerceSite?.enabled ? trWeb('web_text.en_ligne_2810e2', 'En ligne') : trWeb('web_text.hors_ligne_2b3e7d', 'Hors ligne')}</span>
                            <ChevronDown size={14} />
                        </button>
                        {ecommerceMenuOpen && (
                            <div className="absolute left-0 right-0 top-full z-30 mt-2 rounded-2xl border border-white/10 bg-surface p-2 shadow-2xl">
                                <button type="button" onClick={() => openEcommerceSettings()} className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-bold text-slate-200 hover:bg-white/5">
                                    <Globe size={16} className="text-primary" />
                                    {trWeb('web_text.boutique_prete_a_vendre_beb66e', 'Boutique : prête à vendre')} </button>
                                {ecommerceSite?.enabled && (
                                    <button type="button" onClick={() => { setEcommerceMenuOpen(false); handleTabClick('orders'); }} className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-bold text-slate-200 hover:bg-white/5">
                                        <ClipboardList size={16} className="text-primary" />
                                        {trWeb('web_text.commandes_en_ligne_c1013e', 'Commandes en ligne')} </button>
                                )}
                                <button type="button" onClick={() => openEcommerceSettings('promotions')} className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-bold text-slate-200 hover:bg-white/5">
                                    <CreditCard size={16} className="text-primary" />
                                    {trWeb('web_text.promotions_086e09', 'Promotions')} </button>
                                <button type="button" onClick={() => openEcommerceSettings('marketing')} className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-bold text-slate-200 hover:bg-white/5">
                                    <TrendingUp size={16} className="text-primary" />
                                    {trWeb('web_text.marketing_e0c534', 'Marketing')} </button>
                                <button type="button" onClick={openEcommerceStats} className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-bold text-slate-200 hover:bg-white/5">
                                    <BarChart3 size={16} className="text-primary" />
                                    {trWeb('web_text.statistiques_fdce30', 'Statistiques')} </button>
                                {ecommerceSite?.enabled && (
                                    <button type="button" onClick={openEcommerceSite} className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-bold text-slate-200 hover:bg-white/5">
                                        <Globe size={16} className="text-primary" />
                                        {trWeb('web_text.voir_le_site_5bf013', 'Voir le site')} </button>
                                )}
                            </div>
                        )}
                    </div>
                )}

                {storeList.length > 0 && (
                    <div className="mb-4 rounded-2xl border border-white/10 bg-white/[0.04] p-3">
                        <div className="flex items-center gap-2 text-[11px] font-black uppercase tracking-[0.16em] text-slate-500">
                            <Store size={13} className="text-primary" />
                            <span>{isRestaurant ? trWeb('web_text.etablissement_actif_5725f3', 'Établissement actif') : t('sidebar.store_switcher.title', { defaultValue: 'Boutique active' })}</span>
                        </div>
                        <p className="mt-2 truncate text-sm font-bold text-white">
                            {activeStore?.name || user?.store_name || t('sidebar.store_switcher.empty', { defaultValue: 'Aucune boutique active' })}
                        </p>
                        {canSwitchStores ? (
                            <select
                                value={switchingStoreId || user?.active_store_id || ''}
                                onChange={(event) => void handleStoreSwitch(event.target.value)}
                                disabled={storesLoading || !!switchingStoreId}
                                className="mt-3 w-full rounded-xl border border-white/10 bg-surface px-3 py-2 text-sm text-white outline-none transition-colors focus:border-primary disabled:opacity-60"
                            >
                                {storeList.map((store) => (
                                    <option key={store.store_id} value={store.store_id}>
                                        {store.name}
                                    </option>
                                ))}
                            </select>
                        ) : (
                            <p className="mt-2 text-xs text-slate-400">
                                {storesLoading
                                    ? t('sidebar.store_switcher.loading', { defaultValue: 'Chargement des boutiques...' })
                                    : t('sidebar.store_switcher.single', { defaultValue: 'Une seule boutique vous est attribuée.' })}
                            </p>
                        )}
                    </div>
                )}

                {/* Navigation */}
                <nav className="flex-1 flex flex-col gap-0.5 overflow-y-auto custom-scrollbar pr-1">
                    {filteredMenuEntries.map(entry =>
                        isSectionHeader(entry) ? (
                            <div
                                key={entry.id}
                                className={`flex items-center justify-between px-3 ${entry.accent === 'gestion' ? 'mt-4 pt-3 border-t border-white/10' : 'mt-1'} mb-1`}
                            >
                                <span className={`text-[10px] font-black uppercase tracking-[0.18em] ${entry.accent === 'service' ? 'text-emerald-400' : 'text-slate-500'}`}>
                                    {entry.label}
                                </span>
                                {entry.badge && (
                                    <span className="rounded-full bg-emerald-500/15 border border-emerald-500/30 px-2 py-0.5 text-[10px] font-bold text-emerald-300">
                                        {entry.badge}
                                    </span>
                                )}
                            </div>
                        ) : isGroup(entry) ? renderGroup(entry) : renderItem(entry)
                    )}
                </nav>

                {/* Messages button */}
                <div className="mt-3 pt-3 border-t border-white/10">
                    <button
                        onClick={() => {
                            onOpenChat();
                            onMobileClose();
                        }}
                        className="w-full flex items-center gap-3 p-3 rounded-xl text-slate-400 hover:bg-white/5 hover:text-white transition-all group"
                    >
                        <div className="relative shrink-0">
                            <MessageCircle size={16} className="group-hover:text-primary transition-colors" />
                            {unreadMessages > 0 && (
                                <span className="absolute -top-1.5 -right-1.5 bg-rose-500 text-white text-[8px] font-black rounded-full w-3.5 h-3.5 flex items-center justify-center">
                                    {unreadMessages > 9 ? '9+' : unreadMessages}
                                </span>
                            )}
                        </div>
                        <span className="font-medium text-sm flex-1 text-left">{t('sidebar.messages')}</span>
                        {unreadMessages > 0 && (
                            <span className="bg-rose-500/20 text-rose-400 text-[9px] font-black px-2 py-0.5 rounded-full">
                                {unreadMessages}
                            </span>
                        )}
                    </button>
                </div>

                {/* Notifications button */}
                    <button
                        onClick={() => {
                            onOpenNotifications();
                            onMobileClose();
                        }}
                        className="w-full flex items-center gap-3 p-3 rounded-xl text-slate-400 hover:bg-white/5 hover:text-white transition-all group"
                    >
                        <div className="relative shrink-0">
                            <Bell size={16} className="group-hover:text-primary transition-colors" />
                            {unreadNotifications > 0 && (
                                <span className="absolute -top-1.5 -right-1.5 bg-rose-500 text-white text-[8px] font-black rounded-full w-3.5 h-3.5 flex items-center justify-center">
                                    {unreadNotifications > 9 ? '9+' : unreadNotifications}
                                </span>
                            )}
                        </div>
                        <span className="font-medium text-sm flex-1 text-left">{t('sidebar.notifications')}</span>
                        {unreadNotifications > 0 && (
                            <span className="bg-rose-500/20 text-rose-400 text-[9px] font-black px-2 py-0.5 rounded-full">
                                {unreadNotifications}
                            </span>
                        )}
                    </button>

                    {/* Stockman Academy link (uniquement quand activé dans l'admin ou en aperçu admin) */}
                    {academyAvailable && (
                        <a
                            href="/academy"
                            onClick={() => onMobileClose()}
                            className="w-full flex items-center gap-3 p-3 rounded-xl text-emerald-400 hover:bg-emerald-500/10 hover:text-emerald-300 transition-all group"
                        >
                            <GraduationCap size={16} className="shrink-0" />
                            <span className="font-medium text-sm flex-1 text-left">Stockman Academy</span>
                        </a>
                    )}

                    {/* Support button */}
                    <button
                        onClick={() => {
                            onOpenSupport();
                            onMobileClose();
                        }}
                        className="w-full flex items-center gap-3 p-3 rounded-xl text-slate-400 hover:bg-white/5 hover:text-white transition-all group"
                    >
                        <HelpCircle size={16} className="group-hover:text-primary transition-colors" />
                        <span className="font-medium text-sm flex-1 text-left">{t('sidebar.support')}</span>
                    </button>

                {/* Quick PIN operator switch (équipe incluse dès Starter) */}
                {(user?.role === 'staff' || Boolean(features?.has_staff_operators)) && (
                    <button
                        type="button"
                        onClick={() => setShowPinSwitch(true)}
                        className="flex items-center gap-3 p-3 rounded-xl text-sky-400 hover:bg-sky-500/10 hover:text-sky-300 transition-all mt-1"
                    >
                        <KeyRound size={16} />
                        <span className="font-medium text-sm">{trWeb('web_text.changer_d_operateur_pin_f52d9b', 'Changer d’opérateur (PIN)')}</span>
                    </button>
                )}

                {/* Logout */}
                <button
                    onClick={onLogout}
                    className="flex items-center gap-3 p-3 rounded-xl text-slate-400 hover:bg-red-500/10 hover:text-red-400 transition-all mt-1"
                >
                    <LogOut size={16} />
                    <span className="font-medium text-sm">{t('settings.logout')}</span>
                </button>
            </aside>
            <StaffPinSwitchModal
                isOpen={showPinSwitch}
                currentUser={user}
                onClose={() => setShowPinSwitch(false)}
            />
        </>
    );
}
