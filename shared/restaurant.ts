/**
 * Logique métier partagée Restaurant & Fast-food (Mobile + Web).
 * Aucune dépendance plateforme : importable par Expo/Metro et Next.js.
 */

export type PaymentTiming = 'after_meal' | 'before_prep' | 'both';
export type PackagingFeeMode = 'per_order' | 'per_item';
export type StockoutBehavior = 'warn' | 'block';
export type TableStatusAfterPay = 'free' | 'cleaning';

export type RestaurantServiceSettings = {
  restaurant_service_mode: RestaurantServiceMode;
  default_order_type: ServiceType;
  payment_timing: PaymentTiming;
  kitchen_warning_minutes: number;
  kitchen_urgency_minutes: number;
  kitchen_sound_alert: boolean;
  kitchen_stations: string[];
  enable_call_number: boolean;
  packaging_fee_amount: number;
  packaging_fee_mode: PackagingFeeMode;
  default_service_charge_percent: number;
  enable_tips: boolean;
  stockout_behavior: StockoutBehavior;
  table_status_after_pay: TableStatusAfterPay;
  require_covers: boolean;
  require_delivery_customer: boolean;
  require_manager_pin_for_void: boolean;
  require_manager_pin_for_discount: boolean;
  blind_cash_close: boolean;
};

export const DEFAULT_KITCHEN_STATIONS = ['Plats', 'Entrées', 'Grillade', 'Desserts', 'Boissons'];

const LEGACY_STATION_KEYWORDS: Record<string, string[]> = {
  entrees: ['entree', 'entrée', 'starter', 'salade', 'froid'],
  plats: ['plat', 'chaud', 'cuisine', 'main', 'principal', 'viande', 'poisson', 'pasta', 'riz'],
  grillade: ['grill', 'grillade', 'four', 'pizza', 'brochette', 'dibi', 'braise'],
  desserts: ['dessert', 'patisserie', 'pâtisserie', 'glace', 'sucre', 'sucré', 'gateau'],
  boissons: ['boisson', 'bar', 'drink', 'jus', 'eau', 'cafe', 'café', 'cocktail', 'biere', 'vin'],
};

function stripAccents(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
}

export function normalizeKitchenStation(
  rawStation?: string | null,
  configuredStations?: string[] | null,
): string {
  const stations = configuredStations && configuredStations.length > 0 ? configuredStations : DEFAULT_KITCHEN_STATIONS;
  const raw = stripAccents(rawStation || '');
  if (!raw) return stations[0] || 'Plats';

  const exact = stations.find((st) => stripAccents(st) === raw);
  if (exact) return exact;

  const partial = stations.find((st) => {
    const s = stripAccents(st);
    return s.includes(raw) || raw.includes(s);
  });
  if (partial) return partial;

  for (const [, keywords] of Object.entries(LEGACY_STATION_KEYWORDS)) {
    if (keywords.some((kw) => raw.includes(stripAccents(kw)))) {
      const matched = stations.find((st) => {
        const s = stripAccents(st);
        return keywords.some((kw) => s.includes(stripAccents(kw)));
      });
      if (matched) return matched;
    }
  }
  return stations[0] || 'Plats';
}

export function matchesKitchenStation(
  itemStation: string | undefined | null,
  itemName: string | undefined | null,
  filterStation: string,
  configuredStations?: string[] | null,
): boolean {
  const target = stripAccents(filterStation || '');
  if (!target || target === 'all' || target === 'tout') return true;
  const resolved = stripAccents(normalizeKitchenStation(itemStation, configuredStations));
  if (resolved === target || resolved.includes(target) || target.includes(resolved)) {
    return true;
  }
  const combined = stripAccents(`${itemStation || ''} ${itemName || ''}`);
  if (combined.includes(target)) return true;
  for (const [, keywords] of Object.entries(LEGACY_STATION_KEYWORDS)) {
    if (keywords.some((kw) => target.includes(stripAccents(kw)))) {
      if (keywords.some((kw) => combined.includes(stripAccents(kw)))) return true;
    }
  }
  return false;
}

export const RESTAURANT_SUBSCRIPTION_FEATURES: Record<'starter' | 'pro' | 'enterprise', {
  storesLabel: string;
  usersLabel: string;
  features: string[];
}> = {
  starter: {
    storesLabel: '1 établissement',
    usersLabel: 'Propriétaire + jusqu’à 3 opérateurs PIN',
    features: [
      'Application mobile restauration complète (1 établissement)',
      'Équipe incluse : jusqu’à 3 opérateurs prénom/rôle/PIN sans e-mail, bascule PIN',
      'Salle, tables, réservations et cuisine (KDS) sur mobile',
      'Carte, formules, suppléments, fiches techniques et rupture 86',
      'Encaissement espèces, Wave/Orange Money si configurés (Sénégal), reçu WhatsApp et clôture Z',
      'Accès web en consultation uniquement',
    ],
  },
  pro: {
    storesLabel: '2 établissements',
    usersLabel: 'Jusqu’à 5 employés + propriétaire',
    features: [
      'Tout Starter + 2 établissements',
      'Jusqu’à 5 comptes équipe (Serveur, Caissier, Cuisinier, Gérant)',
      'Code PIN rapide (Salle, Cuisine, Réservations, Caisse) et permissions à la carte',
      'Alertes ingrédients, clients & ardoises et suivi Food Cost %',
      'Accès web en consultation uniquement (mobile complet)',
    ],
  },
  enterprise: {
    storesLabel: 'Établissements illimités',
    usersLabel: 'Équipe illimitée',
    features: [
      'Établissements et équipe illimités',
      'Service & Gestion web complets en écriture (Caisse, KDS, Plan de salle)',
      'Partage d’addition, clôtures Z chaînées, comptabilité et rapports complets',
      'Fournisseurs d’ingrédients, commande en ligne et clients/ardoises',
      'Support prioritaire dédié',
    ],
  },
};

export const DEFAULT_RESTAURANT_SERVICE_SETTINGS: RestaurantServiceSettings = {
  restaurant_service_mode: 'table',
  default_order_type: 'dine_in',
  payment_timing: 'after_meal',
  kitchen_warning_minutes: 10,
  kitchen_urgency_minutes: 15,
  kitchen_sound_alert: true,
  kitchen_stations: [...DEFAULT_KITCHEN_STATIONS],
  enable_call_number: false,
  packaging_fee_amount: 0,
  packaging_fee_mode: 'per_order',
  default_service_charge_percent: 0,
  enable_tips: true,
  stockout_behavior: 'warn',
  table_status_after_pay: 'free',
  require_covers: false,
  require_delivery_customer: true,
  require_manager_pin_for_void: false,
  require_manager_pin_for_discount: false,
  blind_cash_close: false,
};

export function getDefaultRestaurantServiceSettings(
  sector?: string | null,
  serviceMode?: RestaurantServiceMode | string | null,
): RestaurantServiceSettings {
  const normalizedSector = (sector || '').trim().toLowerCase();
  const isFastFood = FAST_FOOD_ALIASES.has(normalizedSector);
  const isTraiteur = normalizedSector === 'traiteur';
  const isBakery = ['boulangerie', 'patisserie', 'pâtisserie', 'confiserie'].includes(normalizedSector);

  const resolvedMode: RestaurantServiceMode =
    serviceMode === 'table' || serviceMode === 'counter' || serviceMode === 'hybrid'
      ? serviceMode
      : isFastFood || isTraiteur || isBakery
        ? 'counter'
        : 'table';

  const urgency = isTraiteur ? 30 : isFastFood || resolvedMode === 'counter' ? 7 : 15;
  const warning = isTraiteur ? 15 : isFastFood || resolvedMode === 'counter' ? 5 : 10;

  return {
    ...DEFAULT_RESTAURANT_SERVICE_SETTINGS,
    restaurant_service_mode: resolvedMode,
    default_order_type: resolvedMode === 'counter' || isBakery ? 'takeaway' : isTraiteur ? 'delivery' : 'dine_in',
    payment_timing: resolvedMode === 'counter' || isFastFood || isBakery ? 'before_prep' : 'after_meal',
    kitchen_warning_minutes: warning,
    kitchen_urgency_minutes: urgency,
    kitchen_stations: [...DEFAULT_KITCHEN_STATIONS],
    enable_call_number: resolvedMode === 'counter' || isFastFood || isBakery,
    enable_tips: !isFastFood && !isBakery,
  };
}

export type RestaurantServiceMode = 'table' | 'counter' | 'hybrid';
export type ServiceType = 'dine_in' | 'takeaway' | 'delivery';
export type TableShape = 'square' | 'round' | 'rect';
export type TableStatus = 'free' | 'occupied' | 'bill_requested' | 'reserved' | 'cleaning';

export type ProductModifierOption = {
  id: string;
  name: string;
  price_delta: number;
  linked_product_id?: string | null;
  linked_quantity?: number | null;
};

export type ProductModifierGroup = {
  id: string;
  name: string;
  required?: boolean;
  multi_select?: boolean;
  options: ProductModifierOption[];
};

export type ProductComboComponent = {
  id: string;
  label: string;
  required?: boolean;
  product_ids: string[];
};

export type SelectedModifierChoice = {
  group_id?: string;
  group_name: string;
  option_id?: string;
  option_name: string;
  price_delta: number;
  linked_product_id?: string | null;
  linked_quantity?: number | null;
};

export type SelectedComboChoice = {
  component_id?: string;
  label: string;
  product_id: string;
  product_name: string;
};

export type StaffPermissionLevel = 'none' | 'read' | 'write';

export type StaffRolePresetKey = 'waiter' | 'cashier' | 'kitchen' | 'stock_manager' | 'manager';

export type StaffRolePreset = {
  key: StaffRolePresetKey;
  label: string;
  description: string;
  permissions: {
    dashboard: StaffPermissionLevel;
    pos: StaffPermissionLevel;
    kitchen: StaffPermissionLevel;
    stock: StaffPermissionLevel;
    accounting: StaffPermissionLevel;
    crm: StaffPermissionLevel;
    suppliers: StaffPermissionLevel;
    staff: StaffPermissionLevel;
  };
};

export type FoodProfileKey = 'restaurant' | 'fast_food' | 'boulangerie' | 'traiteur';

export const RESTAURANT_SECTOR_KEYS = new Set([
  'restaurant',
  'fast_food',
  'traiteur',
]);

export const FOOD_HOSPITALITY_SECTOR_KEYS = new Set<FoodProfileKey>([
  'restaurant',
  'fast_food',
  'boulangerie',
  'traiteur',
]);

export const FOOD_PROFILE_DESCRIPTIONS: Record<FoodProfileKey, string> = {
  restaurant: 'Salle, plan de tables, réservations, cuisine (15 min), addition partagée et fiches techniques',
  fast_food: 'Comptoir rapide, ticket #01, formules/sauces, cuisine 7 min, alertes stock et E-com',
  boulangerie: 'Fournées & production, stock matières et péremptions, vente comptoir rapide et clients/crédits',
  traiteur: 'Commandes & livraisons, clients/factures, fiches techniques, stock, alertes et atelier (30 min)',
};

export const FAST_FOOD_ALIASES = new Set([
  'fast_food',
  'fast-food',
  'fast food',
  'fastfood',
  'food_truck',
  'food truck',
  'foodtruck',
  'snack',
  'dibiterie',
  'sandwicherie',
  'pizzeria',
  'burger',
  'tacos',
]);

export const RESTAURANT_ALIASES = new Set([
  'restaurant',
  'resto',
  'maquis',
  'gargote',
  'cafe',
  'café',
  'bar',
  'brasserie',
  'cantine',
  'grillade',
  'rotisserie',
  'rôtisserie',
]);

export const TABLE_ZONES = ['Salle', 'Terrasse', 'VIP', 'Bar', 'Comptoir'] as const;

export const TABLE_SHAPES: Array<{ key: TableShape; label: string }> = [
  { key: 'square', label: 'Carrée' },
  { key: 'round', label: 'Ronde' },
  { key: 'rect', label: 'Rectangulaire' },
];

export const TABLE_STATUS_LABELS: Record<TableStatus, string> = {
  free: 'Libre',
  occupied: 'Occupée',
  bill_requested: 'Addition demandée',
  reserved: 'Réservée',
  cleaning: 'Nettoyage',
};

export const COMMERCE_STAFF_ROLE_PRESETS: StaffRolePreset[] = [
  {
    key: 'cashier',
    label: 'Caissier / Vendeur',
    description: 'Encaissement en caisse, ventes et gestion des clients',
    permissions: {
      dashboard: 'read',
      pos: 'write',
      kitchen: 'none',
      stock: 'none',
      accounting: 'read',
      crm: 'write',
      suppliers: 'none',
      staff: 'none',
    },
  },
  {
    key: 'stock_manager',
    label: 'Gestionnaire de stock',
    description: 'Produits, inventaire, mouvements de stock et fournisseurs',
    permissions: {
      dashboard: 'read',
      pos: 'none',
      kitchen: 'none',
      stock: 'write',
      accounting: 'none',
      crm: 'none',
      suppliers: 'write',
      staff: 'none',
    },
  },
  {
    key: 'manager',
    label: 'Gérant',
    description: 'Accès complet au magasin (caisse, stock, compta, équipe)',
    permissions: {
      dashboard: 'write',
      pos: 'write',
      kitchen: 'none',
      stock: 'write',
      accounting: 'write',
      crm: 'write',
      suppliers: 'write',
      staff: 'write',
    },
  },
];

export function staffRolePresetsForBusiness(isRestaurant: boolean): StaffRolePreset[] {
  return isRestaurant ? STAFF_ROLE_PRESETS : COMMERCE_STAFF_ROLE_PRESETS;
}

export function staffRoleLabel(key?: string | null, isRestaurant = false): string {
  if (!key) return 'Équipe';
  const primary = staffRolePresetsForBusiness(isRestaurant).find((p) => p.key === key);
  if (primary) return primary.label;
  const fallback = [...COMMERCE_STAFF_ROLE_PRESETS, ...STAFF_ROLE_PRESETS].find((p) => p.key === key);
  return fallback ? fallback.label : 'Équipe';
}

export const STAFF_ROLE_PRESETS: StaffRolePreset[] = [
  {
    key: 'waiter',
    label: 'Serveur',
    description: 'Prise de commande, tables, suivi cuisine et réservations',
    permissions: {
      dashboard: 'none',
      pos: 'write',
      kitchen: 'read',
      stock: 'none',
      accounting: 'none',
      crm: 'read',
      suppliers: 'none',
      staff: 'none',
    },
  },
  {
    key: 'cashier',
    label: 'Caissier',
    description: 'Encaissement, addition partagée, clients et remises',
    permissions: {
      dashboard: 'read',
      pos: 'write',
      kitchen: 'read',
      stock: 'none',
      accounting: 'read',
      crm: 'write',
      suppliers: 'none',
      staff: 'none',
    },
  },
  {
    key: 'kitchen',
    label: 'Cuisinier',
    description: 'Écran cuisine (KDS), préparation et suivi du stock',
    permissions: {
      dashboard: 'none',
      pos: 'none',
      kitchen: 'write',
      stock: 'read',
      accounting: 'none',
      crm: 'none',
      suppliers: 'none',
      staff: 'none',
    },
  },
  {
    key: 'manager',
    label: 'Gérant',
    description: 'Accès complet au point de vente, cuisine, stock et comptabilité',
    permissions: {
      dashboard: 'write',
      pos: 'write',
      kitchen: 'write',
      stock: 'write',
      accounting: 'write',
      crm: 'write',
      suppliers: 'write',
      staff: 'write',
    },
  },
];

export function isRestaurantSector(sector?: string | null): boolean {
  const normalized = (sector || '').trim().toLowerCase();
  if (!normalized) return false;
  if (RESTAURANT_SECTOR_KEYS.has(normalized) || FAST_FOOD_ALIASES.has(normalized) || RESTAURANT_ALIASES.has(normalized)) {
    return true;
  }
  return normalized.includes('restaurant') || normalized.includes('resto') || normalized.includes('traiteur');
}

export function getDefaultServiceMode(sector?: string | null): RestaurantServiceMode {
  const normalized = (sector || '').trim().toLowerCase();
  if (FAST_FOOD_ALIASES.has(normalized) || normalized === 'traiteur') return 'counter';
  return 'table';
}

export function getKitchenUrgencyMinutes(
  serviceMode?: RestaurantServiceMode | string | null,
  customMinutes?: number | null,
  sector?: string | null,
): number {
  if (typeof customMinutes === 'number' && customMinutes > 0) {
    return customMinutes;
  }
  const normalizedSector = (sector || '').trim().toLowerCase();
  if (normalizedSector === 'traiteur') return 30;
  return serviceMode === 'counter' || FAST_FOOD_ALIASES.has(normalizedSector) ? 7 : 15;
}

export function computeCustomizedUnitPrice(
  basePrice: number,
  selectedModifiers: SelectedModifierChoice[],
): number {
  const base = Number(basePrice || 0);
  const delta = selectedModifiers.reduce((sum, m) => sum + Number(m.price_delta || 0), 0);
  return Math.max(0, Math.round((base + delta) * 100) / 100);
}

export function hasMissingRequiredCustomizations(
  modifierGroups: ProductModifierGroup[],
  comboComponents: ProductComboComponent[],
  selectedOptionsByGroup: Record<string, string[]>,
  selectedComboByComponent: Record<string, string>,
): boolean {
  for (const group of modifierGroups) {
    if (group.required && (group.options || []).length > 0 && (selectedOptionsByGroup[group.id] || []).length === 0) {
      return true;
    }
  }
  for (const comp of comboComponents) {
    if (comp.required && (comp.product_ids || []).length > 0 && !selectedComboByComponent[comp.id]) {
      return true;
    }
  }
  return false;
}

export function buildCustomizationSummaryNote(
  selectedModifiers: SelectedModifierChoice[],
  comboChoices: SelectedComboChoice[],
  freeNote?: string,
): string | undefined {
  const parts: string[] = [];
  if (comboChoices.length > 0) {
    parts.push(comboChoices.map((c) => c.product_name).filter(Boolean).join(' + '));
  }
  if (selectedModifiers.length > 0) {
    parts.push(selectedModifiers.map((m) => m.option_name).filter(Boolean).join(', '));
  }
  const trimmed = (freeNote || '').trim();
  if (trimmed) {
    parts.push(trimmed);
  }
  return parts.length > 0 ? parts.join(' · ') : undefined;
}

export function computeEqualSplitShares(total: number, guestCount: number): number[] {
  const count = Math.max(1, Math.min(20, Math.floor(guestCount || 1)));
  const safeTotal = Math.max(0, Math.round(total * 100) / 100);
  const baseShare = Math.floor((safeTotal / count) * 100) / 100;
  const shares = Array.from({ length: count }, () => baseShare);
  const remainder = Math.round((safeTotal - baseShare * count) * 100) / 100;
  shares[0] = Math.round((shares[0] + remainder) * 100) / 100;
  return shares;
}

export type SplitItemInput = {
  total: number;
};

export function computeByItemsSplitTotals(
  items: SplitItemInput[],
  assignments: Record<number, number>,
  guestCount: number,
): number[] {
  const count = Math.max(1, Math.floor(guestCount || 1));
  const totals = Array.from({ length: count }, () => 0);
  items.forEach((item, idx) => {
    const guestIdx = assignments[idx] ?? 0;
    const clampedIdx = Math.max(0, Math.min(count - 1, guestIdx));
    totals[clampedIdx] = Math.round((totals[clampedIdx] + Number(item.total || 0)) * 100) / 100;
  });
  return totals;
}


export const RESTAURANT_EXPENSE_CATEGORIES = [
  { key: 'ingredients', label: 'Marché & Ingrédients', example: 'Légumes, viande, poisson, épices' },
  { key: 'gas', label: 'Gaz & Combustible', example: 'Bouteilles de gaz, charbon' },
  { key: 'electricity', label: 'Électricité', example: 'Facture Senelec / électricité' },
  { key: 'water', label: 'Eau', example: 'Facture eau' },
  { key: 'rent', label: 'Loyer', example: 'Loyer du local restaurant' },
  { key: 'salaries', label: 'Salaires & Extras', example: 'Équipe, serveurs, journaliers' },
  { key: 'delivery_commissions', label: 'Commissions livraison', example: 'Frais livreurs ou plateformes' },
  { key: 'payment_fees', label: 'Frais Wave / Orange Money', example: 'Commissions paiements mobiles' },
  { key: 'waste', label: 'Pertes & Casse alimentaire', example: 'Produits périmés, plats ratés' },
  { key: 'maintenance', label: 'Entretien & Matériel', example: 'Nettoyage, réparations cuisine' },
  { key: 'transport', label: 'Transport & Courses', example: 'Courses marché, carburant' },
  { key: 'other', label: 'Autres charges', example: 'Divers établissement' },
] as const;

export type RestaurantCashSessionSummary = {
  sales_count: number;
  total_revenue: number;
  total_covers: number;
  avg_ticket: number;
  avg_per_cover: number;
  food_cost_amount: number;
  food_cost_percent: number;
  tips_total: number;
  discounts_total: number;
  voided_count: number;
  voided_amount: number;
  expected_cash: number;
  payment_breakdown: Record<string, number>;
  channel_breakdown: Record<string, { count: number; revenue: number }>;
};

export type RestaurantZReport = {
  z_id: string;
  z_number: string;
  session_id: string;
  service_label: string;
  opened_at: string;
  closed_at: string;
  opened_by_name?: string;
  closed_by_name?: string;
  opening_cash: number;
  expected_cash: number;
  counted_cash: number;
  cash_variance: number;
  notes?: string;
  summary: RestaurantCashSessionSummary;
};

/**
 * Règlement partiel et mobile money (règle absolue) : Wave et Orange Money
 * n'apparaissent qu'au Sénégal et si le propriétaire les a configurés.
 * Le serveur (/restaurant/payment-options) décide ; les écrans ne font
 * qu'afficher ce qu'il autorise. Hors Sénégal ou non configuré : aucun
 * bouton mobile money, nulle part.
 */
export type RestaurantPaymentMethod = 'cash' | 'card' | 'wave' | 'orange_money' | 'credit';

export type RestaurantPaymentOptions = {
  mobile_money_available: boolean;
  wave: {
    available: boolean;
    phone?: string | null;
    link?: string | null;
    /** QR dynamique Wave (clé API Wave Business connectée) : montant pré-rempli. */
    qr_available?: boolean;
  };
  orange_money: {
    available: boolean;
    phone?: string | null;
    merchant_code?: string | null;
    qr_available: boolean;
  };
};

export const NO_MOBILE_MONEY_OPTIONS: RestaurantPaymentOptions = {
  mobile_money_available: false,
  wave: { available: false, phone: null, link: null, qr_available: false },
  orange_money: { available: false, phone: null, merchant_code: null, qr_available: false },
};

export type SplitMethodChoice = { key: RestaurantPaymentMethod; label: string };

/** Moyens proposés dans le partage : espèces, carte, ardoise, plus Wave /
 * Orange Money nommés uniquement s'ils sont configurés au Sénégal. */
export function splitMethodChoices(
  options?: RestaurantPaymentOptions | null,
): SplitMethodChoice[] {
  const choices: SplitMethodChoice[] = [
    { key: 'cash', label: 'Espèces' },
    { key: 'card', label: 'Carte' },
  ];
  if (options?.wave?.available || options?.wave?.qr_available) choices.push({ key: 'wave', label: 'Wave' });
  if (options?.orange_money?.available) choices.push({ key: 'orange_money', label: 'Orange Money' });
  choices.push({ key: 'credit', label: 'Ardoise' });
  return choices;
}

export function hasMobileMoneyButton(options?: RestaurantPaymentOptions | null): boolean {
  return Boolean(options?.wave?.available || options?.wave?.qr_available || options?.orange_money?.available);
}

export type PartialPaymentEntry = {
  method: RestaurantPaymentMethod;
  amount: number;
  client_payment_id?: string;
  reference?: string;
  guest_index?: number;
};

export function paidAmount(partialPayments?: Array<{ amount?: number }> | null): number {
  return Math.round((partialPayments || []).reduce((sum, p) => sum + Number(p.amount || 0), 0) * 100) / 100;
}

/** Reste dû affiché ; le serveur recalcule et fait foi à l'encaissement. */
export function remainingDue(
  total: number,
  partialPayments?: Array<{ amount?: number }> | null,
): number {
  return Math.max(0, Math.round((Number(total || 0) - paidAmount(partialPayments)) * 100) / 100);
}

/** Parts initialisées au nombre de couverts (au moins 2 pour partager). */
export function initialGuestCount(covers?: number | null): number {
  const count = Math.floor(Number(covers || 0));
  return Math.max(2, Math.min(12, count >= 2 ? count : 2));
}

/** Billets FCFA proposés à la caisse espèces : pas de 20 000. */
export const FCFA_CASH_BILLS = [500, 1000, 2000, 5000, 10000] as const;

/** Numéro pour un lien wa.me : chiffres uniquement, jamais de « + ». */
export function whatsappDigits(phone?: string | null): string {
  const digits = String(phone || '').replace(/\D/g, '');
  return digits.startsWith('00') ? digits.slice(2) : digits;
}

// ---------------------------------------------------------------------------
// Bloc B — Carte / 86 / Salle : règles pures partagées mobile + web.
// ---------------------------------------------------------------------------

export type DishAvailabilityInput = {
  is_menu_item?: boolean | null;
  is_sold_out?: boolean | null;
  production_mode?: string | null;
  quantity?: number | null;
};

/** Un plat « à la commande » (on_demand / made_to_order) est vendable sans
 *  recette liée et sans stock fini : seule la rupture 86 le bloque. */
export function isDishSellableWithoutRecipe(dish: DishAvailabilityInput): boolean {
  if (dish.is_menu_item === false) return false; // ingrédient : jamais en caisse
  if (dish.is_sold_out) return false;
  const mode = String(dish.production_mode || 'on_demand').toLowerCase();
  if (mode === 'on_demand' || mode === 'made_to_order' || mode === 'hybrid') return true;
  return Number(dish.quantity || 0) > 0;
}

/** Liste des plats épuisés (86) à afficher dans Carte, Caisse et Cuisine. */
export function soldOutDishes<T extends DishAvailabilityInput & { name?: string }>(products: T[]): T[] {
  return (products || []).filter((p) => p.is_menu_item !== false && Boolean(p.is_sold_out));
}

export type TableReleaseInput = {
  status?: string | null;
  current_sale_id?: string | null;
  current_amount?: number | null;
};

/** Libérer / Nettoyer sont interdits tant qu'une commande non payée est ouverte. */
export function canReleaseTable(table: TableReleaseInput): boolean {
  if (table.current_sale_id) return false;
  if (Number(table.current_amount || 0) > 0 && table.status !== 'free' && table.status !== 'cleaning') return false;
  return true;
}

export type BillLine = {
  name: string;
  quantity: number;
  unitPrice: number;
  modifiers: { label: string; amount: number }[];
  lineTotal: number;
  voided: boolean;
};

export type BillBreakdown = {
  lines: BillLine[];
  subtotal: number;
  modifiersTotal: number;
  discount: number;
  serviceCharge: number;
  tip: number;
  packagingFee: number;
  total: number;
  covers: number | null;
};

function num(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

/** Addition réelle d'une commande ouverte : lignes, suppléments, remises, frais.
 *  Le total serveur (total_amount) fait foi quand il est présent. */
export function computeBillBreakdown(order: any): BillBreakdown {
  const items: any[] = Array.isArray(order?.items) ? order.items : [];
  let subtotal = 0;
  let modifiersTotal = 0;
  const lines: BillLine[] = items.map((item) => {
    const quantity = num(item?.quantity) || 1;
    const unitPrice = num(item?.selling_price ?? item?.price ?? item?.unit_price);
    const modifiers = (Array.isArray(item?.selected_modifiers) ? item.selected_modifiers : []).map((m: any) => ({
      label: String(m?.option_name || m?.name || m?.label || 'Supplément'),
      amount: num(m?.price_delta ?? m?.price ?? m?.extra_price ?? m?.amount) * quantity,
    }));
    const combo = (Array.isArray(item?.combo_choices) ? item.combo_choices : []).map((c: any) => ({
      label: String(c?.product_name || c?.label || 'Formule'),
      amount: num(c?.price_delta ?? c?.price ?? c?.amount) * quantity,
    }));
    const allModifiers = [...modifiers, ...combo];
    const modifiersAmount = allModifiers.reduce((sum, m) => sum + m.amount, 0);
    const voided = Boolean(item?.voided);
    const declaredTotal = item?.total != null ? num(item.total) : null;
    const lineTotal = voided ? 0 : declaredTotal != null && declaredTotal > 0
      ? declaredTotal
      : unitPrice * quantity + modifiersAmount;
    if (!voided) {
      subtotal += unitPrice * quantity;
      modifiersTotal += modifiersAmount;
    }
    return {
      name: String(item?.product_name || item?.name || 'Article'),
      quantity,
      unitPrice,
      modifiers: allModifiers,
      lineTotal,
      voided,
    };
  });
  const discount = num(order?.discount_amount ?? order?.discount);
  const serviceCharge = num(order?.service_charge_amount ?? order?.service_charge);
  const tip = num(order?.tip_amount ?? order?.tip);
  const packagingFee = num(order?.packaging_fee);
  const computed = Math.max(0, subtotal + modifiersTotal - discount) + serviceCharge + tip + packagingFee;
  const declared = order?.total_amount != null ? num(order.total_amount) : null;
  return {
    lines,
    subtotal,
    modifiersTotal,
    discount,
    serviceCharge,
    tip,
    packagingFee,
    total: declared != null && declared > 0 ? declared : computed,
    covers: order?.covers != null ? num(order.covers) : null,
  };
}

/** Limites d'équipe par plan (miroir STAFF_LIMITS_BY_PLAN côté serveur). */
export const STAFF_LIMITS_BY_PLAN: Record<'starter' | 'pro' | 'enterprise', number> = {
  starter: 3,
  pro: 5,
  enterprise: 9999,
};

export type MobileMoneyConfig = {
  /** Compte au Sénégal en XOF (décidé côté serveur). */
  available?: boolean | null;
  wave?: boolean | null;
  wave_qr?: boolean | null;
  orange_money?: boolean | null;
  orange_qr?: boolean | null;
};

/**
 * Règle absolue Mobile Money : Wave/Orange Money uniquement au Sénégal (XOF)
 * ET avec le compte du propriétaire configuré. Sinon aucun bouton, nulle part.
 * `serverConfig` vient du serveur (features/status) ; les champs pays/devise
 * servent de garde supplémentaire quand ils sont connus.
 */
const MOBILE_MONEY_COUNTRIES = new Set([
  'SN', 'CI', 'ML', 'BF', 'BJ', 'TG', 'GN', 'NE', 'MR', 'GH', 'NG',
  'CM', 'GA', 'CG', 'CD', 'TD', 'CF', 'GQ', 'MG', 'KE', 'TZ', 'UG',
  'RW', 'BI', 'MW', 'ZM', 'MZ', 'SL', 'LR', 'GM', 'CV', 'ST', 'DJ',
  'KM', 'ET',
]);
const MOBILE_MONEY_CURRENCIES = new Set([
  'XOF', 'XAF', 'GNF', 'CDF', 'MGA', 'KES', 'GHS', 'NGN', 'TZS', 'UGX',
  'RWF', 'BIF', 'MWK', 'ZMW', 'MZN', 'SLL', 'LRD', 'GMD', 'CVE', 'STN',
  'DJF', 'KMF', 'SOS', 'SDG', 'ETB',
]);

/** Indique si le compte se trouve dans une zone où le suivi Mobile Money s'applique en caisse. */
export function isMobileMoneyRegion(countryCode?: string | null, currency?: string | null): boolean {
  const country = String(countryCode || '').trim().toUpperCase();
  const curr = String(currency || '').trim().toUpperCase();
  if (country && MOBILE_MONEY_COUNTRIES.has(country)) return true;
  if (curr && MOBILE_MONEY_CURRENCIES.has(curr)) return true;
  return false;
}

export function mobileMoneyButtons(input: {
  countryCode?: string | null;
  currency?: string | null;
  serverConfig?: MobileMoneyConfig | null;
  waveConfigured?: boolean | null;
  waveQrConfigured?: boolean | null;
  orangeMoneyConfigured?: boolean | null;
  orangeQrConfigured?: boolean | null;
}): { wave: boolean; waveQr: boolean; orangeMoney: boolean; orangeQr: boolean; any: boolean } {
  const countryOk = !input.countryCode || input.countryCode.toUpperCase() === 'SN';
  const currencyOk = !input.currency || input.currency.toUpperCase() === 'XOF';
  const server = input.serverConfig || null;
  const offered = countryOk && currencyOk && (server ? server.available !== false : true);
  const wave = Boolean(offered && (input.waveConfigured ?? server?.wave));
  const waveQr = Boolean(offered && (input.waveQrConfigured ?? server?.wave_qr));
  const orangeMoney = Boolean(offered && (input.orangeMoneyConfigured ?? server?.orange_money));
  const orangeQr = Boolean(offered && (input.orangeQrConfigured ?? server?.orange_qr));
  return { wave, waveQr, orangeMoney, orangeQr, any: wave || waveQr || orangeMoney || orangeQr };
}

/** Le web Starter/Pro est en consultation ; le serveur reste l'autorité (403). */
export function isWebConsultationOnly(plan?: string | null, role?: string | null): boolean {
  if (role === 'superadmin' || role === 'admin') return false;
  const normalized = String(plan || 'starter').toLowerCase();
  return normalized !== 'enterprise';
}

/** Effet client du réglage « quand encaisse-t-on » (le serveur applique la même règle). */
export function paymentTimingBlocksKitchenSend(
  settings: Pick<RestaurantServiceSettings, 'payment_timing'> | null | undefined,
  isOpenUnpaidOrder: boolean,
): boolean {
  return settings?.payment_timing === 'before_prep' && isOpenUnpaidOrder;
}

/** Effet client du réglage rupture : warn avertit sans bloquer, block bloque. */
export function stockoutDecision(
  settings: Pick<RestaurantServiceSettings, 'stockout_behavior'> | null | undefined,
  availableQty: number,
  requestedQty: number,
): 'ok' | 'warn' | 'block' {
  if (availableQty >= requestedQty) return 'ok';
  return settings?.stockout_behavior === 'block' ? 'block' : 'warn';
}

// ---------------------------------------------------------------------------
// Libellés localisés (lot 5) : les constantes ci-dessus gardent leurs valeurs
// françaises historiques, car certaines sont stockées (postes cuisine, zones,
// catégories de charges) ou comparées. L'affichage passe par ces accesseurs,
// traduits via l'espace shared.restaurant.* des dictionnaires mobile et web.
// Le traducteur est enregistré par chaque application (même motif que
// orderPayment) pour garder ce fichier sans dépendance à i18next.
// ---------------------------------------------------------------------------

export type SharedRestaurantTranslator = (
  key: string,
  fallback: string,
  vars?: Record<string, string | number>,
) => string;

let sharedRestaurantTranslator: SharedRestaurantTranslator | null = null;

export function setSharedRestaurantTranslator(translator: SharedRestaurantTranslator | null): void {
  sharedRestaurantTranslator = translator;
}

function sharedText(key: string, fallback: string, vars?: Record<string, string | number>): string {
  return sharedRestaurantTranslator
    ? sharedRestaurantTranslator(`shared.restaurant.${key}`, fallback, vars)
    : fallback;
}

export function localizedKitchenStations(): string[] {
  const keys = ['dishes', 'starters', 'grill', 'desserts', 'drinks'];
  return DEFAULT_KITCHEN_STATIONS.map((label, index) => sharedText(`kitchen_stations.${keys[index]}`, label));
}

export function localizedTableZones(): string[] {
  const keys = ['dining_room', 'terrace', 'vip', 'bar', 'counter'];
  return TABLE_ZONES.map((label, index) => sharedText(`table_zones.${keys[index]}`, label));
}

export function localizedTableShapes(): Array<{ key: TableShape; label: string }> {
  return TABLE_SHAPES.map((shape) => ({
    key: shape.key,
    label: sharedText(`table_shapes.${shape.key}`, shape.label),
  }));
}

export function localizedTableStatusLabels(): Record<TableStatus, string> {
  return {
    free: sharedText('table_status.free', TABLE_STATUS_LABELS.free),
    occupied: sharedText('table_status.occupied', TABLE_STATUS_LABELS.occupied),
    bill_requested: sharedText('table_status.bill_requested', TABLE_STATUS_LABELS.bill_requested),
    reserved: sharedText('table_status.reserved', TABLE_STATUS_LABELS.reserved),
    cleaning: sharedText('table_status.cleaning', TABLE_STATUS_LABELS.cleaning),
  };
}

export function localizedFoodProfileDescriptions(): Record<FoodProfileKey, string> {
  return {
    restaurant: sharedText('food_profiles.restaurant', FOOD_PROFILE_DESCRIPTIONS.restaurant),
    fast_food: sharedText('food_profiles.fast_food', FOOD_PROFILE_DESCRIPTIONS.fast_food),
    boulangerie: sharedText('food_profiles.boulangerie', FOOD_PROFILE_DESCRIPTIONS.boulangerie),
    traiteur: sharedText('food_profiles.traiteur', FOOD_PROFILE_DESCRIPTIONS.traiteur),
  };
}

export function localizedStaffRolePresets(): StaffRolePreset[] {
  return STAFF_ROLE_PRESETS.map((preset) => ({
    ...preset,
    label: sharedText(`staff_roles.${preset.key}.label`, preset.label),
    description: sharedText(`staff_roles.${preset.key}.description`, preset.description),
  }));
}

export function localizedRestaurantExpenseCategories(): Array<{ key: string; label: string; example: string }> {
  return RESTAURANT_EXPENSE_CATEGORIES.map((category) => ({
    key: category.key,
    label: sharedText(`expense_categories.${category.key}.label`, category.label),
    example: sharedText(`expense_categories.${category.key}.example`, category.example),
  }));
}

export function localizedSplitMethodChoices(
  options?: RestaurantPaymentOptions | null,
): SplitMethodChoice[] {
  return splitMethodChoices(options).map((choice) => ({
    key: choice.key,
    label: sharedText(`payment_methods.${choice.key}`, choice.label),
  }));
}

export function localizedRestaurantSubscriptionFeatures(): typeof RESTAURANT_SUBSCRIPTION_FEATURES {
  const localize = (plan: 'starter' | 'pro' | 'enterprise') => {
    const source = RESTAURANT_SUBSCRIPTION_FEATURES[plan];
    return {
      storesLabel: sharedText(`subscription.${plan}.stores_label`, source.storesLabel),
      usersLabel: sharedText(`subscription.${plan}.users_label`, source.usersLabel),
      features: source.features.map((feature, index) =>
        sharedText(`subscription.${plan}.features.${index}`, feature)),
    };
  };
  return {
    starter: localize('starter'),
    pro: localize('pro'),
    enterprise: localize('enterprise'),
  };
}
