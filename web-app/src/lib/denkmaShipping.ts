import { trWeb } from './webText';

// Livraison Denkma d'une commande en ligne, côté commerçant : destination choisie par le client,
// frais, état de l'expédition et suivi du colis. Copie identique dans web-app/src/lib/denkmaShipping.ts.

export type DenkmaOrderDelivery = {
  provider?: string;
  mode?: string;
  relay_name?: string | null;
  relay_address?: string | null;
  fee?: number | null;
  status?: string | null;
  denkma_status?: string | null;
  parcel_status?: string | null;
  tracking_code?: string | null;
  tracking_url?: string | null;
  error?: string | null;
  waiting_for?: string | null;
  // Code à 6 chiffres que le commerçant donne au livreur ; présent tant que le colis attend d'être enlevé.
  collection_code?: string | null;
  // Annulation demandée à Denkma : 'pending' tant que Denkma ne l'a pas confirmée, 'refused' si le colis est déjà parti.
  cancel_state?: 'pending' | 'done' | 'refused' | null;
  cancel_error?: string | null;
  // Le commerçant a autorisé l'expédition sans avoir confirmé le paiement.
  authorized_unpaid_at?: string | null;
  shipped_at?: string | null;
  delivered_at?: string | null;
};

type OrderLike = { status?: string; order_number?: string | null; customer_name?: string | null; customer_phone?: string | null; total_amount?: number | null; amount_due?: number | null; delivery_fee?: number | null; delivery?: DenkmaOrderDelivery | null };

// Traduction des textes affichés : français par défaut, branchée sur i18n par l'application.
type TextTranslator = (key: string, fallback: string, vars?: Record<string, string | number>) => string;
const fillText = (text: string, vars?: Record<string, string | number>) => text.replace(/\{\{(\w+)\}\}/g, (_match, name) => String(vars?.[name] ?? ''));
let translateText: TextTranslator = (_key, fallback, vars) => fillText(fallback, vars);
export function setDenkmaShippingTranslator(fn: TextTranslator): void {
  translateText = fn;
}
const tr = (key: string, fallback: string, vars?: Record<string, string | number>) => translateText(`denkma_shipping.${key}`, fallback, vars);

const ORDER_STATES: Record<string, string> = {
  draft: 'Informations à compléter chez Denkma',
  awaiting_destination: 'Position du client attendue',
  ready_for_quote: 'Prête à expédier',
  awaiting_funding: 'Transport à financer : rechargez votre compte Denkma Pro',
  funded: 'Transport réservé : cliquez sur « Prête » quand le colis est emballé',
  prepared: 'Colis prêt',
  dispatching: 'Enlèvement en cours',
  dispatched: 'Enlèvement demandé : un livreur va venir',
  cancelled: 'Livraison annulée',
};

const PARCEL_STATES: Record<string, string> = {
  created: 'En attente de collecte',
  dropped_at_origin_relay: 'Déposé au relais de départ',
  in_transit: 'En transit',
  at_destination_relay: 'Arrivé au point relais',
  available_at_relay: 'Disponible au point relais',
  out_for_delivery: 'En cours de livraison',
  delivered: 'Livré',
  delivery_failed: 'Livraison échouée',
  redirected_to_relay: 'Redirigé vers un point relais',
  cancelled: 'Annulé',
  suspended: 'Suspendu',
  expired: 'Expiré',
  disputed: 'En litige',
  incident_reported: 'Incident signalé',
  returned: 'Retourné',
};

const OPEN_ORDER_STATUSES = ['pending', 'confirmed', 'preparing', 'ready'];
const SHIPPED = ['dispatching', 'dispatched', 'cancelled'];

export function denkmaDelivery(order: OrderLike | null | undefined): DenkmaOrderDelivery | null {
  return order?.delivery && order.delivery.provider === 'denkma' ? order.delivery : null;
}

export function denkmaDestination(delivery: DenkmaOrderDelivery): string {
  if (delivery.mode !== 'home_to_relay') {
    return tr('home_delivery', 'À domicile : position confirmée par le client');
  }
  const relay = [delivery.relay_name, delivery.relay_address].filter(Boolean).join(' — ');
  return tr('relay_point', 'Point relais : {{name}}', { name: relay || tr('relay_chosen', 'choisi par le client') });
}

// Lien wa.me prêt pour le commerçant : il prévient son client depuis son
// propre WhatsApp, sans modèle Meta. Sert tant que l'envoi automatique
// WhatsApp Stockman n'est pas ouvert ou que le client n'y a pas consenti.
export function denkmaCustomerWhatsappUrl(order: OrderLike | null | undefined): string | null {
  const delivery = denkmaDelivery(order);
  if (!delivery || !order?.customer_phone) return null;
  let digits = String(order.customer_phone).replace(/\D/g, '');
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (digits.length === 9 && (digits.startsWith('7') || digits.startsWith('3'))) digits = `221${digits}`;
  if (digits.length < 10 || digits.length > 15) return null;
  const lines = [
    `Bonjour ${order.customer_name || ''},`.replace(' ,', ','),
    trWeb('web_text.votre_commande_1c59b6', 'Votre commande {{v0}} : {{v1}}.', { v0: (order.order_number || ''), v1: (denkmaState(delivery).label) }),
  ];
  if (delivery.tracking_code) lines.push(`Code de suivi Denkma : ${delivery.tracking_code}`);
  if (delivery.tracking_url) lines.push(`Suivre votre colis sans application : ${delivery.tracking_url}`);
  if (delivery.mode === 'home_to_relay' && (delivery.relay_name || delivery.relay_address)) {
    lines.push(`Point relais : ${[delivery.relay_name, delivery.relay_address].filter(Boolean).join(' — ')}`);
  }
  lines.push("Vous pouvez aussi télécharger l'application Denkma pour suivre vos colis : https://play.google.com/store/apps/details?id=com.denkma.app ou https://apps.apple.com/fr/app/denkma/id6760837156");
  return `https://wa.me/${digits}?text=${encodeURIComponent(lines.join('\n'))}`;
}

export function denkmaState(delivery: DenkmaOrderDelivery): { label: string; tone: 'neutral' | 'progress' | 'warning' | 'success' } {
  // Une annulation n'est annoncée qu'une fois confirmée par Denkma.
  if (delivery.cancel_state === 'pending') return { label: tr('cancel_pending', 'Annulation de la livraison en cours chez Denkma'), tone: 'warning' };
  if (delivery.cancel_state === 'refused') return { label: delivery.cancel_error || tr('cancel_refused', "Denkma n'a pas pu annuler cette livraison"), tone: 'warning' };
  if (delivery.parcel_status) {
    const label = PARCEL_STATES[delivery.parcel_status] ? tr(`parcel_${delivery.parcel_status}`, PARCEL_STATES[delivery.parcel_status]) : delivery.parcel_status;
    const tone = delivery.parcel_status === 'delivered' ? 'success' : ['delivery_failed', 'cancelled', 'returned', 'disputed', 'incident_reported', 'expired', 'suspended'].includes(delivery.parcel_status) ? 'warning' : 'progress';
    return { label, tone };
  }
  if (delivery.waiting_for === 'photo') return { label: tr('waiting_photo', "Transport réservé : ajoutez la photo du colis pour lancer l'enlèvement"), tone: 'warning' };
  if (delivery.status === 'sync_failed') return { label: tr('sync_failed', "À reprendre au moment de l'expédition"), tone: 'warning' };
  const orderState = delivery.denkma_status || '';
  const label = ORDER_STATES[orderState] ? tr(`order_${orderState}`, ORDER_STATES[orderState]) : tr('order_ready_for_quote', 'Prête à expédier');
  const tone = delivery.denkma_status === 'awaiting_funding' || delivery.denkma_status === 'cancelled' ? 'warning' : delivery.denkma_status && SHIPPED.includes(delivery.denkma_status) ? 'progress' : 'neutral';
  return { label, tone };
}

// Code à donner au livreur, lisible à voix haute : « 123 456 ».
export function collectionCode(delivery: DenkmaOrderDelivery | null | undefined): string | null {
  const code = (delivery?.collection_code || '').trim();
  if (!code) return null;
  return code.length === 6 ? `${code.slice(0, 3)} ${code.slice(3)}` : code;
}

export function canShipWithDenkma(order: OrderLike | null | undefined): boolean {
  const delivery = denkmaDelivery(order);
  if (!delivery || !OPEN_ORDER_STATUSES.includes(order?.status || '')) return false;
  return !delivery.parcel_status && !SHIPPED.includes(delivery.denkma_status || '');
}

export function amountDue(order: OrderLike | null | undefined): number {
  if (typeof order?.amount_due === 'number') return order.amount_due;
  return (order?.total_amount || 0) + (order?.delivery_fee || denkmaDelivery(order)?.fee || 0);
}
