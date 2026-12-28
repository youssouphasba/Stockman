import { trWeb } from './webText';

// Livraison Boxtal de la boutique en ligne : le commerçant connecte son propre compte Boxtal
// (ses clés API, son contrat, ses frais de transport). Stockman ne supporte aucun coût de
// livraison et ne détient jamais les fonds du transport. Ce fichier contient les règles pures
// partagées : état affiché, gestes possibles, validation des réglages et de l'adresse client.
// Copie identique dans web-app/src/lib/boxtalShipping.ts.

export type BoxtalMode = 'relay' | 'home';
export type BoxtalEnvironment = 'production' | 'sandbox';
export type BoxtalLabelType = 'PDF_A4' | 'PDF_10x15';

export type BoxtalSender = {
  first_name?: string | null;
  last_name?: string | null;
  company?: string | null;
  email?: string | null;
  phone?: string | null;
  street?: string | null;
  number?: string | null;
  postal_code?: string | null;
  city?: string | null;
  country?: string | null;
};

export type BoxtalParcel = {
  weight_kg?: number | null;
  length_cm?: number | null;
  width_cm?: number | null;
  height_cm?: number | null;
  content_category?: string | null;
};

export type BoxtalOfferCatalogItem = {
  code: string;
  label: string;
  carrier?: string | null;
  mode: BoxtalMode;
  network?: string | null;
  // Faux quand Stockman n'a pas activé cette offre dans l'admin : elle est
  // verrouillée chez le commerçant et absente de la vitrine.
  platform_enabled?: boolean;
  // Coût Boxtal HT de référence par tranche de poids (grille publique,
  // indicatif), affiché à côté de l'offre et comparé aux frais client.
  // Null ou absent : aucun tarif public, l'écran dit « tarif non public ».
  reference_rates?: BoxtalReferenceRate[] | null;
  // Vrai quand seules quelques bornes sont publiques (tranches
  // intermédiaires inconnues) : l'écran le signale, sans interpolation.
  reference_rates_partial?: boolean;
};

export type BoxtalReferenceRate = { max_weight_kg: number; price_ht: number };

export type BoxtalReferenceRatesMeta = {
  currency?: string;
  tax?: string;
  indicative?: boolean;
  route?: string;
  // Mois de la grille publique relevée, ex. « 2026-11 ».
  as_of?: string;
  // Mois de révision prévu, ex. « 2027-01 ».
  review_by?: string;
  sources?: string[];
  official_url?: string;
  official_grid_pdf_url?: string;
};

export type BoxtalGridRow = { max_weight_kg: number; price: number };
export type BoxtalGrids = { relay: BoxtalGridRow[]; home: BoxtalGridRow[] };

export type BoxtalStatus = {
  available: boolean;
  eligible: boolean;
  platform_enabled: boolean;
  // Pilote sandbox : boutique test du superadmin autorisée à se connecter en test
  // alors que l'interrupteur global Boxtal reste fermé (platform_enabled faux).
  sandbox_pilot?: boolean;
  connected: boolean;
  enabled: boolean;
  environment?: BoxtalEnvironment | null;
  key_hint?: string | null;
  reason_code?: string | null;
  sender?: BoxtalSender | null;
  parcel?: BoxtalParcel | null;
  offers_catalog?: BoxtalOfferCatalogItem[];
  reference_rates_meta?: BoxtalReferenceRatesMeta | null;
  offers?: string[];
  effective_offers?: string[];
  grids?: Partial<BoxtalGrids> | null;
  free_shipping_threshold?: number | null;
  label_type?: BoxtalLabelType | string | null;
  signup_url?: string | null;
  developer_url?: string | null;
  setup_complete: boolean;
  missing?: string[];
};

export type BoxtalSettingsPayload = {
  enabled: boolean;
  sender: Required<{ [K in keyof BoxtalSender]: string }>;
  parcel: { weight_kg: number | null; length_cm: number | null; width_cm: number | null; height_cm: number | null; content_category: string };
  offers: string[];
  grids: BoxtalGrids;
  free_shipping_threshold: number | null;
  label_type: BoxtalLabelType;
};

export type BoxtalContentCategory = { code: string; label: string };

export type BoxtalPublicOption = { offer_code: string; label: string; carrier?: string | null; mode: BoxtalMode; speed?: string | null; fee: number };
export type BoxtalPublicOptions = { available: boolean; options: BoxtalPublicOption[]; free_shipping_threshold?: number | null };
export type BoxtalParcelPoint = { code: string; name: string; street?: string | null; postal_code?: string | null; city?: string | null };

export type BoxtalCustomerAddress = {
  first_name: string;
  last_name: string;
  street: string;
  number: string;
  postal_code: string;
  city: string;
  country: string;
  phone: string;
  email: string;
};

// Choix de livraison envoyé avec la commande publique.
export type BoxtalDeliveryChoice = {
  provider: 'boxtal';
  offer_code: string;
  mode: BoxtalMode;
  address: BoxtalCustomerAddress;
  parcel_point: { code: string; name: string; street: string; postal_code: string; city: string } | null;
};

export type BoxtalParcelDimensions = { weight_kg: number; length_cm: number; width_cm: number; height_cm: number };

export type BoxtalReturn = {
  boxtal_order_id?: string | null;
  label_url?: string | null;
  tracking_code?: string | null;
  tracking_url?: string | null;
  status?: string | null;
  error?: string | null;
};

export type BoxtalOrderDelivery = {
  provider?: string;
  mode?: BoxtalMode | string | null;
  offer_code?: string | null;
  offer_label?: string | null;
  fee?: number | null;
  address?: Partial<BoxtalCustomerAddress> | null;
  parcel_point?: BoxtalParcelPoint | null;
  status?: string | null;
  boxtal_order_id?: string | null;
  tracking_code?: string | null;
  tracking_url?: string | null;
  label_url?: string | null;
  parcel?: BoxtalParcel | null;
  events?: Array<{ status?: string | null; label?: string | null; message?: string | null; at?: string | null; date?: string | null }> | null;
  cancel_state?: string | null;
  return?: BoxtalReturn | null;
  error?: string | null;
};

type OrderLike = { status?: string; total_amount?: number | null; amount_due?: number | null; delivery_fee?: number | null; delivery?: BoxtalOrderDelivery | null };

// Traduction des textes affichés : français par défaut, branchée sur i18n par l'application.
type TextTranslator = (key: string, fallback: string, vars?: Record<string, string | number>) => string;
const fillText = (text: string, vars?: Record<string, string | number>) => text.replace(/\{\{(\w+)\}\}/g, (_match, name) => String(vars?.[name] ?? ''));
let translateText: TextTranslator = (_key, fallback, vars) => fillText(fallback, vars);
export function setBoxtalShippingTranslator(fn: TextTranslator): void {
  translateText = fn;
}
const tr = (key: string, fallback: string, vars?: Record<string, string | number>) => translateText(`boxtal_shipping.${key}`, fallback, vars);

// --- État de la connexion, traduit en ce que l'écran de réglages doit montrer ---

export type BoxtalSettingsView = {
  visible: boolean;
  stateKey: 'loading' | 'not_eligible' | 'platform_disabled' | 'not_connected' | 'setup_incomplete' | 'disabled' | 'active';
  tone: 'neutral' | 'progress' | 'warning' | 'success';
  canConnect: boolean;
  canDisconnect: boolean;
  // Connecté, réglages complets et livraison proposée aux clients.
  ready: boolean;
};

export function boxtalSettingsView(status: BoxtalStatus | null | undefined): BoxtalSettingsView {
  if (!status) {
    return { visible: true, stateKey: 'loading', tone: 'neutral', canConnect: false, canDisconnect: false, ready: false };
  }
  const eligible = status.eligible !== false;
  // Comme Denkma : la carte n'est pas proposée aux commerces non éligibles, sauf si un compte
  // est déjà connecté (le commerçant doit pouvoir voir et déconnecter son compte).
  const visible = eligible || status.connected;
  if (!visible) {
    return { visible, stateKey: 'not_eligible', tone: 'neutral', canConnect: false, canDisconnect: false, ready: false };
  }
  // Pilote sandbox : malgré l'interrupteur global fermé, la boutique test peut se
  // connecter (environnement sandbox forcé par l'écran de réglages).
  if (!status.connected && status.platform_enabled === false && !status.sandbox_pilot) {
    return { visible, stateKey: 'platform_disabled', tone: 'neutral', canConnect: false, canDisconnect: false, ready: false };
  }
  if (!status.connected) {
    return { visible, stateKey: 'not_connected', tone: 'neutral', canConnect: true, canDisconnect: false, ready: false };
  }
  const ready = Boolean(status.enabled && status.setup_complete);
  if (!status.setup_complete) {
    return { visible, stateKey: 'setup_incomplete', tone: 'warning', canConnect: false, canDisconnect: true, ready };
  }
  if (!status.enabled) {
    return { visible, stateKey: 'disabled', tone: 'progress', canConnect: false, canDisconnect: true, ready };
  }
  return { visible, stateKey: 'active', tone: 'success', canConnect: false, canDisconnect: true, ready };
}

// --- Brouillon des réglages (chaînes saisies, converties seulement à l'enregistrement) ---

export type BoxtalGridDraftRow = { max_weight_kg: string; price: string };
export type BoxtalSettingsDraft = {
  enabled: boolean;
  sender: Record<keyof BoxtalSender, string>;
  parcel: { weight_kg: string; length_cm: string; width_cm: string; height_cm: string; content_category: string };
  offers: string[];
  grids: { relay: BoxtalGridDraftRow[]; home: BoxtalGridDraftRow[] };
  free_shipping_threshold: string;
  label_type: BoxtalLabelType;
};

export function parseDecimal(value: string): number | null {
  const normalized = String(value ?? '').trim().replace(/\s/g, '').replace(',', '.');
  if (!normalized) return null;
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : null;
}

export function decimalInput(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '';
  return String(value).replace('.', ',');
}

const senderDraft = (sender?: BoxtalSender | null): BoxtalSettingsDraft['sender'] => ({
  first_name: sender?.first_name || '',
  last_name: sender?.last_name || '',
  company: sender?.company || '',
  email: sender?.email || '',
  phone: sender?.phone || '',
  street: sender?.street || '',
  number: sender?.number || '',
  postal_code: sender?.postal_code || '',
  city: sender?.city || '',
  country: sender?.country || 'FR',
});

const gridDraft = (rows?: BoxtalGridRow[] | null): BoxtalGridDraftRow[] =>
  (rows || []).map((row) => ({ max_weight_kg: decimalInput(row.max_weight_kg), price: decimalInput(row.price) }));

export function boxtalDraftFromStatus(status: BoxtalStatus | null | undefined): BoxtalSettingsDraft {
  return {
    enabled: Boolean(status?.enabled),
    sender: senderDraft(status?.sender),
    parcel: {
      weight_kg: decimalInput(status?.parcel?.weight_kg),
      length_cm: decimalInput(status?.parcel?.length_cm),
      width_cm: decimalInput(status?.parcel?.width_cm),
      height_cm: decimalInput(status?.parcel?.height_cm),
      content_category: status?.parcel?.content_category || '',
    },
    offers: [...(status?.offers || [])],
    grids: { relay: gridDraft(status?.grids?.relay), home: gridDraft(status?.grids?.home) },
    free_shipping_threshold: decimalInput(status?.free_shipping_threshold),
    label_type: status?.label_type === 'PDF_10x15' ? 'PDF_10x15' : 'PDF_A4',
  };
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Codes des éléments manquants ou invalides, dans l'ordre d'affichage du formulaire.
export function validateBoxtalSettings(draft: BoxtalSettingsDraft, catalog: BoxtalOfferCatalogItem[] = []): string[] {
  const missing: string[] = [];
  const sender = draft.sender;
  if (!sender.first_name.trim()) missing.push('sender_first_name');
  if (!sender.last_name.trim()) missing.push('sender_last_name');
  if (!EMAIL_PATTERN.test(sender.email.trim())) missing.push('sender_email');
  if (!sender.phone.trim()) missing.push('sender_phone');
  if (!sender.street.trim()) missing.push('sender_street');
  if (!sender.number.trim()) missing.push('sender_number');
  if (!sender.postal_code.trim()) missing.push('sender_postal_code');
  if (!sender.city.trim()) missing.push('sender_city');
  if (!sender.country.trim()) missing.push('sender_country');
  const weight = parseDecimal(draft.parcel.weight_kg);
  if (weight === null || weight <= 0) missing.push('parcel_weight');
  for (const field of ['length_cm', 'width_cm', 'height_cm'] as const) {
    const value = parseDecimal(draft.parcel[field]);
    if (value === null || value <= 0) missing.push(`parcel_${field}`);
  }
  if (!draft.parcel.content_category.trim()) missing.push('content_category');
  const effectiveOffers = catalog.length > 0
    ? draft.offers.filter((code) => catalog.some((offer) => offer.code === code && offer.platform_enabled !== false))
    : draft.offers;
  if (effectiveOffers.length === 0) missing.push('offers');
  const modesWithOffer = new Set<BoxtalMode>();
  for (const code of effectiveOffers) {
    const item = catalog.find((offer) => offer.code === code);
    if (item) modesWithOffer.add(item.mode);
  }
  // Sans catalogue chargé, une grille remplie par mode reste exigée pour chaque mode présent.
  for (const mode of ['relay', 'home'] as BoxtalMode[]) {
    const rows = draft.grids[mode];
    const required = catalog.length > 0 ? modesWithOffer.has(mode) : rows.length > 0;
    if (required && rows.length === 0) {
      missing.push(`grid_${mode}`);
      continue;
    }
    let previous = 0;
    for (const row of rows) {
      const maxWeight = parseDecimal(row.max_weight_kg);
      const price = parseDecimal(row.price);
      if (maxWeight === null || maxWeight <= previous || price === null || price < 0) {
        missing.push(`grid_${mode}`);
        break;
      }
      previous = maxWeight;
    }
  }
  if (draft.free_shipping_threshold.trim()) {
    const threshold = parseDecimal(draft.free_shipping_threshold);
    if (threshold === null || threshold < 0) missing.push('free_shipping_threshold');
  }
  return missing;
}

export function boxtalSettingsPayload(draft: BoxtalSettingsDraft): BoxtalSettingsPayload {
  const rows = (list: BoxtalGridDraftRow[]): BoxtalGridRow[] => list
    .map((row) => ({ max_weight_kg: parseDecimal(row.max_weight_kg) || 0, price: parseDecimal(row.price) || 0 }))
    .sort((a, b) => a.max_weight_kg - b.max_weight_kg);
  const sender = draft.sender;
  return {
    enabled: draft.enabled,
    sender: {
      first_name: sender.first_name.trim(),
      last_name: sender.last_name.trim(),
      company: sender.company.trim(),
      email: sender.email.trim(),
      phone: sender.phone.trim(),
      street: sender.street.trim(),
      number: sender.number.trim(),
      postal_code: sender.postal_code.trim(),
      city: sender.city.trim(),
      country: sender.country.trim().toUpperCase(),
    },
    parcel: {
      weight_kg: parseDecimal(draft.parcel.weight_kg),
      length_cm: parseDecimal(draft.parcel.length_cm),
      width_cm: parseDecimal(draft.parcel.width_cm),
      height_cm: parseDecimal(draft.parcel.height_cm),
      content_category: draft.parcel.content_category.trim(),
    },
    offers: [...draft.offers],
    grids: { relay: rows(draft.grids.relay), home: rows(draft.grids.home) },
    free_shipping_threshold: draft.free_shipping_threshold.trim() ? parseDecimal(draft.free_shipping_threshold) : null,
    label_type: draft.label_type,
  };
}

export function toggleBoxtalOffer(offers: string[], code: string): string[] {
  return offers.includes(code) ? offers.filter((item) => item !== code) : [...offers, code];
}

// --- Présentation des réglages : listes courtes, recherchables, repliées ---
// L'écran ne doit jamais dérouler les 81 catégories ni les 32 offres d'un
// bloc : recherche insensible aux accents, choix en tête, offres verrouillées
// regroupées à part.

export function boxtalSearchText(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
}

export function filterBoxtalCategories(
  categories: BoxtalContentCategory[],
  query: string,
  selectedCode: string,
  limit = 8,
): { visible: BoxtalContentCategory[]; hiddenCount: number } {
  const needle = boxtalSearchText(query);
  const matches = categories.filter((category) => !needle || boxtalSearchText(category.label).includes(needle));
  const sorted = [...matches].sort((a, b) => {
    if (a.code === selectedCode) return -1;
    if (b.code === selectedCode) return 1;
    return a.label.localeCompare(b.label);
  });
  return { visible: sorted.slice(0, limit), hiddenCount: Math.max(0, sorted.length - limit) };
}

export type BoxtalOfferGroup = {
  mode: BoxtalMode;
  available: BoxtalOfferCatalogItem[];
  locked: BoxtalOfferCatalogItem[];
  selectedCount: number;
};

export function groupBoxtalOffersForSettings(
  catalog: BoxtalOfferCatalogItem[],
  selected: string[],
): BoxtalOfferGroup[] {
  return (['relay', 'home'] as BoxtalMode[]).map((mode) => {
    const offers = catalog.filter((offer) => offer.mode === mode);
    const bySelectionThenLabel = (a: BoxtalOfferCatalogItem, b: BoxtalOfferCatalogItem) => {
      const aSelected = selected.includes(a.code);
      const bSelected = selected.includes(b.code);
      if (aSelected !== bSelected) return aSelected ? -1 : 1;
      return a.label.localeCompare(b.label);
    };
    return {
      mode,
      available: offers.filter((offer) => offer.platform_enabled !== false).sort(bySelectionThenLabel),
      locked: offers.filter((offer) => offer.platform_enabled === false).sort(bySelectionThenLabel),
      selectedCount: offers.filter((offer) => offer.platform_enabled !== false && selected.includes(offer.code)).length,
    };
  });
}

// --- Tarifs Boxtal de référence et écart avec les frais client ---
// Le commerçant fixe ses frais par mode et par tranche de poids ; au checkout,
// les mêmes frais s'appliquent à toutes les offres du mode, alors que le coût
// réel de l'étiquette dépend de l'offre choisie par le client. Ces règles
// pures comparent donc chaque ligne de grille au coût HT de référence de
// l'offre sélectionnée la plus chère du mode, au poids maximal de la ligne.
// Avertissement seulement : rien ici ne bloque l'enregistrement (le franco,
// volontaire, n'est jamais signalé).

export type BoxtalGridWarning = {
  mode: BoxtalMode;
  max_weight_kg: number;
  customer_price: number;
  offer_code: string;
  offer_label: string;
  reference_price_ht: number;
  // Différence estimée restant à la charge du commerçant, par colis.
  difference: number;
  partial: boolean;
};

export type BoxtalGridBeyondNote = {
  mode: BoxtalMode;
  max_weight_kg: number;
  offer_code: string;
  offer_label: string;
  // Dernière tranche publique connue pour cette offre.
  last_public_kg: number;
};

const roundCents = (value: number) => Math.round(value * 100) / 100;

// Tranche de référence couvrant le poids (première borne supérieure ou égale,
// même sémantique que la grille commerçant). Null si l'offre n'a pas de tarif
// public ou si le poids dépasse la dernière tranche publique : aucun prix
// n'est inventé au-delà.
export function boxtalReferenceRateAt(
  offer: BoxtalOfferCatalogItem,
  weightKg: number,
): (BoxtalReferenceRate & { partial: boolean }) | null {
  const rates = offer.reference_rates || [];
  for (const rate of rates) {
    if (weightKg <= rate.max_weight_kg) return { ...rate, partial: Boolean(offer.reference_rates_partial) };
  }
  return null;
}

// Colonnes du tableau grille consultable : tranches de poids standard,
// lisibles d'un coup d'œil. La cellule donne le coût HT de référence pour
// un colis de ce poids maximal, ou null (« — » à l'écran) quand le tarif
// n'est pas public à ce poids : aucun chiffre inventé. Pour un tarif
// public partiel, seules les bornes exactement connues sont affichées,
// sans interpolation entre tranches inconnues.
export const BOXTAL_RATE_GRID_COLUMNS_KG = [0.25, 0.5, 1, 2, 5, 10, 20] as const;

export function boxtalRateGridCell(offer: BoxtalOfferCatalogItem, weightKg: number): number | null {
  const rates = offer.reference_rates || [];
  if (rates.length === 0) return null;
  if (offer.reference_rates_partial) {
    const exact = rates.find((rate) => rate.max_weight_kg === weightKg);
    return exact ? exact.price_ht : null;
  }
  const rate = boxtalReferenceRateAt(offer, weightKg);
  return rate ? rate.price_ht : null;
}

const selectedEnabledOffers = (draft: BoxtalSettingsDraft, catalog: BoxtalOfferCatalogItem[], mode: BoxtalMode) =>
  catalog.filter((offer) => offer.mode === mode && offer.platform_enabled !== false && draft.offers.includes(offer.code));

const parsedGridRows = (draft: BoxtalSettingsDraft, mode: BoxtalMode) =>
  draft.grids[mode]
    .map((row) => ({ max_weight_kg: parseDecimal(row.max_weight_kg), price: parseDecimal(row.price) }))
    .filter((row): row is { max_weight_kg: number; price: number } =>
      row.max_weight_kg !== null && row.max_weight_kg > 0 && row.price !== null && row.price >= 0);

// Une alerte par ligne de grille dont les frais client sont inférieurs au coût
// HT estimé de l'offre sélectionnée la plus chère du mode. Égalité : pas
// d'alerte. Offre verrouillée par Stockman ou non sélectionnée : ignorée.
export function boxtalGridWarnings(draft: BoxtalSettingsDraft, catalog: BoxtalOfferCatalogItem[] = []): BoxtalGridWarning[] {
  const warnings: BoxtalGridWarning[] = [];
  for (const mode of ['relay', 'home'] as BoxtalMode[]) {
    const offers = selectedEnabledOffers(draft, catalog, mode);
    for (const row of parsedGridRows(draft, mode)) {
      let worst: BoxtalGridWarning | null = null;
      for (const offer of offers) {
        const rate = boxtalReferenceRateAt(offer, row.max_weight_kg);
        if (!rate || row.price >= rate.price_ht - 0.005) continue;
        const warning: BoxtalGridWarning = {
          mode,
          max_weight_kg: row.max_weight_kg,
          customer_price: row.price,
          offer_code: offer.code,
          offer_label: offer.label,
          reference_price_ht: rate.price_ht,
          difference: roundCents(rate.price_ht - row.price),
          partial: rate.partial,
        };
        if (!worst || warning.reference_price_ht > worst.reference_price_ht) worst = warning;
      }
      if (worst) warnings.push(worst);
    }
  }
  return warnings;
}

// Lignes de grille au-delà de la dernière tranche publique d'une offre
// sélectionnée : pas d'écart chiffré, seulement la mention « tarif non
// public au-delà de X kg ».
export function boxtalGridBeyondNotes(draft: BoxtalSettingsDraft, catalog: BoxtalOfferCatalogItem[] = []): BoxtalGridBeyondNote[] {
  const notes: BoxtalGridBeyondNote[] = [];
  for (const mode of ['relay', 'home'] as BoxtalMode[]) {
    const offers = selectedEnabledOffers(draft, catalog, mode).filter((offer) => (offer.reference_rates || []).length > 0);
    for (const row of parsedGridRows(draft, mode)) {
      for (const offer of offers) {
        const rates = offer.reference_rates || [];
        const last = rates[rates.length - 1];
        if (last && row.max_weight_kg > last.max_weight_kg) {
          notes.push({
            mode,
            max_weight_kg: row.max_weight_kg,
            offer_code: offer.code,
            offer_label: offer.label,
            last_public_kg: last.max_weight_kg,
          });
        }
      }
    }
  }
  return notes;
}

// Montants et poids affichés dans les réglages : virgule décimale en français,
// point sinon. Le symbole € suit le montant, comme dans les grilles saisies.
export function boxtalFormatEuro(amount: number, language?: string | null): string {
  const text = amount.toFixed(2);
  return `${language && !language.toLowerCase().startsWith('fr') ? text : text.replace('.', ',')} €`;
}

export function boxtalFormatKg(weightKg: number, language?: string | null): string {
  const text = String(weightKg);
  return language && !language.toLowerCase().startsWith('fr') ? text : text.replace('.', ',');
}

// --- Vitrine : frais, franco et adresse du client ---

// --- Vitrine : regroupement des options par mode ---
// Si le commerçant sélectionne beaucoup de transporteurs, le client ne doit
// pas voir une longue liste brute : les options sont regroupées par mode
// (point relais, domicile), triées par prix croissant puis par rapidité
// qualitative (express, standard, économique), et seules les premières de
// chaque mode s'affichent, le reste étant dépliable. Aucun délai chiffré
// n'est promis : le classement vient du service choisi par le commerçant.

export type BoxtalSpeed = 'express' | 'standard' | 'economy';

export const BOXTAL_STOREFRONT_VISIBLE_PER_MODE = 3;

const BOXTAL_SPEED_RANK: Record<string, number> = { express: 0, standard: 1, economy: 2 };

export function boxtalSpeedLabel(speed?: string | null): string | null {
  if (speed === 'express') return 'Express';
  if (speed === 'standard') return 'Standard';
  if (speed === 'economy') return trWeb('web_text.economique_47deb5', 'Économique');
  return null;
}

export function sortBoxtalPublicOptions(
  options: BoxtalPublicOption[],
  itemsTotal: number,
  freeShippingThreshold?: number | null,
): BoxtalPublicOption[] {
  return [...options].sort((a, b) => {
    const feeDiff = boxtalDeliveryFee(a.fee, itemsTotal, freeShippingThreshold)
      - boxtalDeliveryFee(b.fee, itemsTotal, freeShippingThreshold);
    if (feeDiff !== 0) return feeDiff;
    const speedDiff = (BOXTAL_SPEED_RANK[a.speed || ''] ?? 1) - (BOXTAL_SPEED_RANK[b.speed || ''] ?? 1);
    if (speedDiff !== 0) return speedDiff;
    return a.label.localeCompare(b.label, 'fr');
  });
}

export type BoxtalPublicOptionGroup = {
  mode: BoxtalMode;
  options: BoxtalPublicOption[];
  // Frais client le plus bas du mode, franco du commerçant compris.
  bestFee: number;
};

// Groupes non vides seulement, le mode le moins cher d'abord (point relais
// avant domicile à prix égal, comme le client le lit habituellement).
export function groupBoxtalPublicOptions(
  options: BoxtalPublicOption[],
  itemsTotal: number,
  freeShippingThreshold?: number | null,
): BoxtalPublicOptionGroup[] {
  const groups: BoxtalPublicOptionGroup[] = [];
  for (const mode of ['relay', 'home'] as BoxtalMode[]) {
    const sorted = sortBoxtalPublicOptions(options.filter((option) => option.mode === mode), itemsTotal, freeShippingThreshold);
    if (sorted.length > 0) {
      groups.push({ mode, options: sorted, bestFee: boxtalDeliveryFee(sorted[0].fee, itemsTotal, freeShippingThreshold) });
    }
  }
  return groups.sort((a, b) => a.bestFee - b.bestFee || (a.mode === 'relay' ? -1 : 1));
}

// Livraison offerte dès que le total des articles atteint le seuil du commerçant.
export function boxtalDeliveryFee(fee: number, itemsTotal: number, freeShippingThreshold?: number | null): number {
  if (freeShippingThreshold !== null && freeShippingThreshold !== undefined && itemsTotal >= freeShippingThreshold) return 0;
  return fee || 0;
}

export function validateBoxtalAddress(address: BoxtalCustomerAddress): string[] {
  const missing: string[] = [];
  if (!address.first_name.trim()) missing.push('first_name');
  if (!address.last_name.trim()) missing.push('last_name');
  if (!address.street.trim()) missing.push('street');
  if (!address.number.trim()) missing.push('number');
  if (!address.postal_code.trim()) missing.push('postal_code');
  if (!address.city.trim()) missing.push('city');
  if (!address.country.trim()) missing.push('country');
  if (!address.phone.trim()) missing.push('phone');
  if (!EMAIL_PATTERN.test(address.email.trim())) missing.push('email');
  return missing;
}

export function boxtalChoicePayload(
  option: BoxtalPublicOption,
  address: BoxtalCustomerAddress,
  parcelPoint: BoxtalParcelPoint | null,
): BoxtalDeliveryChoice {
  return {
    provider: 'boxtal',
    offer_code: option.offer_code,
    mode: option.mode,
    address: {
      first_name: address.first_name.trim(),
      last_name: address.last_name.trim(),
      street: address.street.trim(),
      number: address.number.trim(),
      postal_code: address.postal_code.trim(),
      city: address.city.trim(),
      country: address.country.trim().toUpperCase(),
      phone: address.phone.trim(),
      email: address.email.trim(),
    },
    parcel_point: option.mode === 'relay' && parcelPoint
      ? {
          code: parcelPoint.code,
          name: parcelPoint.name,
          street: parcelPoint.street || '',
          postal_code: parcelPoint.postal_code || '',
          city: parcelPoint.city || '',
        }
      : null,
  };
}

// --- Commande du commerçant : destination, état et gestes possibles ---

const DELIVERY_STATES: Record<string, string> = {
  pending: 'À expédier : créez l’étiquette Boxtal',
  creating_label: 'Création de l’étiquette Boxtal en cours',
  label_uncertain: 'Étiquette Boxtal incertaine : vérifiez votre compte Boxtal, ne recréez pas d’étiquette',
  label_created: 'Étiquette créée : déposez le colis',
  in_transit: 'En transit',
  available_pickup: 'Disponible au point relais',
  delivered: 'Livré',
  cancelled: 'Expédition annulée',
  exception: 'Incident de livraison : vérifiez le suivi',
  returned: 'Colis retourné',
};

const OPEN_ORDER_STATUSES = ['pending', 'confirmed', 'preparing', 'ready'];

export function boxtalDelivery(order: OrderLike | null | undefined): BoxtalOrderDelivery | null {
  return order?.delivery && order.delivery.provider === 'boxtal' ? order.delivery : null;
}

export function boxtalAddressLine(address?: Partial<BoxtalCustomerAddress> | null): string {
  if (!address) return '';
  const street = [address.number, address.street].filter(Boolean).join(' ');
  const city = [address.postal_code, address.city].filter(Boolean).join(' ');
  return [street, city, address.country].filter(Boolean).join(', ');
}

export function boxtalDestination(delivery: BoxtalOrderDelivery): string {
  if (delivery.mode === 'relay' || delivery.parcel_point) {
    const point = delivery.parcel_point;
    const name = point?.name || tr('relay_chosen', 'choisi par le client');
    const place = [point?.street, [point?.postal_code, point?.city].filter(Boolean).join(' ')].filter(Boolean).join(', ');
    return place
      ? tr('relay_point_address', 'Point relais : {{name}} ({{address}})', { name, address: place })
      : tr('relay_point', 'Point relais : {{name}}', { name });
  }
  const line = boxtalAddressLine(delivery.address);
  return line
    ? tr('home_address', 'À domicile : {{address}}', { address: line })
    : tr('home_delivery', 'À domicile');
}

export function boxtalState(delivery: BoxtalOrderDelivery): { label: string; tone: 'neutral' | 'progress' | 'warning' | 'success' } {
  if (delivery.cancel_state === 'pending') return { label: tr('cancel_pending', 'Annulation de l’expédition en cours chez Boxtal'), tone: 'warning' };
  if (delivery.cancel_state === 'refused') return { label: delivery.error || tr('cancel_refused', 'Boxtal n’a pas pu annuler cette expédition'), tone: 'warning' };
  const status = delivery.status || 'pending';
  const label = DELIVERY_STATES[status] ? tr(`state_${status}`, DELIVERY_STATES[status]) : status;
  const tone = status === 'delivered'
    ? 'success'
    : ['cancelled', 'exception', 'returned', 'label_uncertain'].includes(status)
      ? 'warning'
      : status === 'pending'
        ? 'neutral'
        : 'progress';
  return { label, tone };
}

// Une étiquette peut déjà exister chez Boxtal sans numéro connu : création
// en cours, état incertain, ou ancien message sans numéro. Aucun bouton de
// création ne doit alors être proposé, pour ne pas acheter deux étiquettes.
function boxtalLabelCreationBlocked(info?: { boxtal_order_id?: string | null; status?: string | null; error?: string | null } | null): boolean {
  if (!info || info.boxtal_order_id) return false;
  return info.status === 'creating_label'
    || info.status === 'label_uncertain'
    || Boolean(info.error?.includes("n'a pas renvoyé le numéro"));
}

export function canShipWithBoxtal(order: OrderLike | null | undefined): boolean {
  const delivery = boxtalDelivery(order);
  if (!delivery || !OPEN_ORDER_STATUSES.includes(order?.status || '')) return false;
  if (boxtalLabelCreationBlocked(delivery)) return false;
  // Expédition annulée : l'ancienne étiquette ne sert plus, une nouvelle peut être créée.
  return !delivery.status || delivery.status === 'pending' || delivery.status === 'cancelled';
}

// L'annulation n'est proposée que tant que le colis n'est pas parti.
export function canCancelBoxtal(order: OrderLike | null | undefined): boolean {
  const delivery = boxtalDelivery(order);
  return Boolean(delivery && delivery.status === 'label_created' && delivery.cancel_state !== 'pending');
}

export function canCreateBoxtalReturn(order: OrderLike | null | undefined): boolean {
  const delivery = boxtalDelivery(order);
  if (!delivery || delivery.return?.label_url || boxtalLabelCreationBlocked(delivery.return)) return false;
  return ['label_created', 'in_transit', 'available_pickup', 'delivered'].includes(delivery.status || '');
}

export function boxtalAmountDue(order: OrderLike | null | undefined): number {
  if (typeof order?.amount_due === 'number') return order.amount_due;
  return (order?.total_amount || 0) + (order?.delivery_fee || boxtalDelivery(order)?.fee || 0);
}

// Message de confirmation d'une commande Boxtal : la livraison est déjà choisie et
// l'adresse complète, la boutique n'a pas à « recontacter pour confirmer ». Seul le
// paiement restant est nommé : à la livraison, ou déjà réglé en ligne.
export function boxtalOrderSuccessMessage(
  orderNumber: string,
  paymentMethod: string | null | undefined,
  amountDueLabel?: string | null,
): string {
  const amount = amountDueLabel ? ` : ${amountDueLabel}` : '';
  const payment = paymentMethod === 'on_delivery'
    ? ` Paiement à la livraison${amount}.`
    : paymentMethod && paymentMethod !== 'other'
      ? ` Paiement en ligne${amount}.`
      : amountDueLabel
        ? ` Montant à régler, livraison comprise${amount}.`
        : '';
  return trWeb('web_text.commande_envoyee_la_boutique_preparera_votre_ff1652', 'Commande envoyée : {{v0}}.{{v1}} La boutique préparera votre colis ; vous recevrez le suivi Boxtal dès l\'expédition.', { v0: (orderNumber), v1: (payment) });
}
