import { trWeb } from './webText';

// Paiement d'une commande en ligne, côté commerçant : le client paie le commerçant directement
// (en ligne via Stripe Connect, Wave, Orange Money ou à la livraison) et Stockman suit seulement l'état.
// Ce fichier dit aussi quelle est la prochaine étape d'une commande, pour que l'écran ne mette en
// avant qu'un seul geste. La copie web-app/src/lib/orderPayment.ts doit rester alignée sur ces règles.

export type OrderPayment = {
  method?: string | null;
  // Moyen précis utilisé chez Stripe (card, revolut_pay, sepa_debit…), quand il est connu.
  method_type?: string | null;
  status?: string | null;
  declared_at?: string | null;
  paid_at?: string | null;
  // Paiement en ligne Stripe : montants en centimes, état du remboursement et du litige.
  refund_status?: 'none' | 'partial' | 'full' | string | null;
  refunded_amount_minor?: number | null;
  amount_minor?: number | null;
  dispute_status?: string | null;
};

type OrderLike = {
  status?: string;
  stock_reserved_at?: string | null;
  stock_reservation_expires_at?: string | null;
  cancellation_reason?: string | null;
  payment?: OrderPayment | null;
  delivery?: { provider?: string; denkma_status?: string | null; parcel_status?: string | null; collection_code?: string | null; shipped_at?: string | null; authorized_unpaid_at?: string | null } | null;
};

export type Tone = 'neutral' | 'progress' | 'warning' | 'success' | 'danger';

// Traduction des libellés : le français sert de texte par défaut. L'application branche sa propre fonction
// de traduction au démarrage (setOrderPaymentTranslator) ; sans elle, les textes restent en français.
type Translator = (key: string, fallback: string, vars?: Record<string, string>) => string;
const fill = (text: string, vars?: Record<string, string>) => text.replace(/\{\{(\w+)\}\}/g, (_m, name) => vars?.[name] ?? '');
let translate: Translator = (_key, fallback, vars) => fill(fallback, vars);
export function setOrderPaymentTranslator(fn: Translator): void {
  translate = fn;
}
const tr = (key: string, fallback: string, vars?: Record<string, string>) => translate(`order_payment.${key}`, fallback, vars);
export type NextStep = { action: 'payment' | 'confirm' | 'prepare' | 'ready' | 'deliver' | null; label: string; hint: string };

const STATUS_LABELS: Record<string, string> = {
  get pending() { return trWeb('web_text.nouvelle_3278b0', 'Nouvelle'); },
  get confirmed() { return trWeb('web_text.confirmee_baf9ac', 'Confirmée'); },
  get preparing() { return trWeb('web_text.en_preparation_d904d0', 'En préparation'); },
  get ready() { return trWeb('web_text.prete_f09e98', 'Prête'); },
  get delivered() { return trWeb('web_text.livree_26aa0a', 'Livrée'); },
  get cancelled() { return trWeb('web_text.annulee_277657', 'Annulée'); },
  get rejected() { return trWeb('web_text.refusee_ce45da', 'Refusée'); },
};


const CLOSED = ['delivered', 'cancelled', 'rejected'];
// Comptes de paiement mobile que le commerçant peut afficher dans sa boutique.
const WALLETS: Record<string, string> = { wave: 'Wave', orange_money: 'Orange Money' };

export function walletLabel(method?: string | null): string | null {
  return WALLETS[method || ''] || null;
}

// --- Paiement en ligne (Stripe Connect) -------------------------------------------------------
// Le client paie sur la page sécurisée de Stripe et l'argent arrive directement sur le compte
// Stripe du commerçant. La confirmation vient de Stripe : jamais de « Paiement reçu » manuel,
// jamais d'annulation de la confirmation. Pour rendre l'argent, on rembourse par Stripe.

export function isStripePayment(order: OrderLike | null | undefined): boolean {
  return order?.payment?.method === 'stripe';
}

// Litiges Stripe encore ouverts : ils passent avant tout le reste dans l'affichage.
const ACTIVE_DISPUTES = ['needs_response', 'warning_needs_response', 'under_review', 'warning_under_review'];

export function hasActiveDispute(order: OrderLike | null | undefined): boolean {
  return isStripePayment(order) && ACTIVE_DISPUTES.includes(order?.payment?.dispute_status || '');
}

// Montant payé en ligne, en centimes. Null tant que Stripe ne l'a pas confirmé.
export function stripePaidMinor(order: OrderLike | null | undefined): number | null {
  const amount = order?.payment?.amount_minor;
  return typeof amount === 'number' && Number.isFinite(amount) && amount > 0 ? Math.trunc(amount) : null;
}

export function stripeRefundedMinor(order: OrderLike | null | undefined): number {
  const amount = order?.payment?.refunded_amount_minor;
  return typeof amount === 'number' && Number.isFinite(amount) && amount > 0 ? Math.trunc(amount) : 0;
}

// Reste remboursable en centimes ; null si le montant payé n'est pas connu.
export function stripeRefundRemainingMinor(order: OrderLike | null | undefined): number | null {
  const paid = stripePaidMinor(order);
  if (paid === null) return null;
  return Math.max(0, paid - stripeRefundedMinor(order));
}

export function isFullyRefunded(order: OrderLike | null | undefined): boolean {
  if (!isStripePayment(order)) return false;
  if (order?.payment?.refund_status === 'full') return true;
  const remaining = stripeRefundRemainingMinor(order);
  return remaining !== null && remaining === 0 && stripeRefundedMinor(order) > 0;
}

// Remboursement possible : commande payée en ligne, reste à rembourser, pas de litige ouvert
// (pendant un litige, c'est Stripe et la banque du client qui tranchent, on ne rembourse pas en plus).
export function canRefundStripe(order: OrderLike | null | undefined): boolean {
  if (!isStripePayment(order) || !isPaid(order) || hasActiveDispute(order)) return false;
  if (order?.payment?.refund_status === 'full') return false;
  const remaining = stripeRefundRemainingMinor(order);
  return remaining === null || remaining > 0;
}

// Annuler une commande payée en ligne sans avoir tout remboursé laisserait le client payé sans
// commande : l'annulation attend le remboursement intégral.
export function stripeCancelBlocked(order: OrderLike | null | undefined): boolean {
  return isStripePayment(order) && isPaid(order) && !isFullyRefunded(order);
}

// « 12,34 € » à partir de centimes, sans passer par les nombres décimaux.
export function formatMinorAmount(minor: number | null | undefined): string {
  const cents = Math.trunc(Math.abs(minor || 0));
  const euros = Math.trunc(cents / 100);
  const rest = String(cents % 100).padStart(2, '0');
  const grouped = String(euros).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return `${(minor || 0) < 0 ? '-' : ''}${grouped},${rest} €`;
}

// Saisie d'un montant en euros (« 12 », « 12,3 », « 12.34 ») convertie en centimes exacts.
// Renvoie null pour tout le reste : plus de deux décimales, texte, montant négatif ou nul.
export function parseEuroToMinor(input: string | null | undefined): number | null {
  const text = String(input || '').trim().replace(/\s/g, '').replace('€', '');
  const match = /^(\d+)(?:[.,](\d{1,2}))?$/.exec(text);
  if (!match) return null;
  const minor = Number(match[1]) * 100 + Number((match[2] || '').padEnd(2, '0'));
  return Number.isSafeInteger(minor) && minor > 0 ? minor : null;
}

// Texte de saisie correspondant à un montant en centimes (« 12,34 »), pour les raccourcis.
export function minorToEuroInput(minor: number | null | undefined): string {
  const cents = Math.max(0, Math.trunc(minor || 0));
  return `${Math.trunc(cents / 100)},${String(cents % 100).padStart(2, '0')}`;
}

export function orderStatusLabel(status?: string | null): string {
  const key = status || '';
  return STATUS_LABELS[key] ? tr(`status_${key}`, STATUS_LABELS[key]) : key;
}

function isPaid(order: OrderLike | null | undefined): boolean {
  return order?.payment?.status === 'paid';
}

function usesDenkma(order: OrderLike | null | undefined): boolean {
  return order?.delivery?.provider === 'denkma';
}

// « Livrer avec Denkma » already prepared and dispatched the parcel: the
// order may still read « confirmed », but there is nothing left to mark ready.
function denkmaLaunched(order: OrderLike | null | undefined): boolean {
  const delivery = order?.delivery;
  return usesDenkma(order) && (delivery?.denkma_status === 'dispatching' || delivery?.denkma_status === 'dispatched' || !!delivery?.shipped_at || !!delivery?.collection_code);
}

export function paymentState(order: OrderLike | null | undefined): { label: string; tone: Tone; hint: string } {
  const payment = order?.payment;
  if (isStripePayment(order)) {
    // Un litige ouvert passe avant tout : le client conteste le paiement auprès de sa banque.
    if (hasActiveDispute(order)) {
      const needsResponse = (payment?.dispute_status || '').includes('needs_response');
      return {
        label: tr('stripe_dispute', 'Litige en cours'),
        tone: 'danger',
        hint: needsResponse
          ? tr('stripe_dispute_hint', 'Le client conteste ce paiement auprès de sa banque. Répondez dans votre tableau de bord Stripe avec vos justificatifs (preuve de livraison, échanges) avant la date limite indiquée par Stripe.')
          : tr('stripe_dispute_review_hint', 'Le client conteste ce paiement auprès de sa banque. Stripe examine le dossier : suivez son évolution dans votre tableau de bord Stripe.'),
      };
    }
    if (isFullyRefunded(order)) {
      return { label: tr('stripe_refunded_full', 'Remboursée intégralement'), tone: 'neutral', hint: tr('stripe_refunded_full_hint', 'Le client a été remboursé de {{amount}} par Stripe, sur son moyen de paiement.', { amount: formatMinorAmount(stripeRefundedMinor(order)) }) };
    }
    if (payment?.refund_status === 'partial' || stripeRefundedMinor(order) > 0) {
      const remaining = stripeRefundRemainingMinor(order);
      return {
        label: tr('stripe_refunded_partial', 'Remboursée partiellement'),
        tone: 'warning',
        hint: remaining === null
          ? tr('stripe_refunded_partial_hint', 'Le client a déjà été remboursé de {{amount}} par Stripe.', { amount: formatMinorAmount(stripeRefundedMinor(order)) })
          : tr('stripe_refunded_partial_remaining_hint', 'Le client a déjà été remboursé de {{amount}} par Stripe. Il reste {{remaining}} remboursables.', { amount: formatMinorAmount(stripeRefundedMinor(order)), remaining: formatMinorAmount(remaining) }),
      };
    }
    if (payment?.status === 'paid') {
      return { label: tr('stripe_paid', 'Payée en ligne'), tone: 'success', hint: tr('stripe_paid_hint', 'Paiement confirmé par Stripe. L’argent arrive directement sur votre compte Stripe, selon son calendrier de versement.') };
    }
    return { label: tr('stripe_expected', 'Paiement en ligne attendu'), tone: 'progress', hint: tr('stripe_expected_hint', 'Le client paie sur la page sécurisée de Stripe. La confirmation arrivera automatiquement ici : rien à confirmer à la main.') };
  }
  if (payment?.status === 'paid') return { label: tr('paid', 'Payée'), tone: 'success', hint: tr('paid_hint', 'Vous avez confirmé avoir reçu le paiement.') };
  // Autoriser l'expédition n'est pas confirmer l'encaissement : le paiement reste à suivre.
  if (order?.delivery?.authorized_unpaid_at) return { label: tr('shipped_unpaid', 'Expédiée sans paiement confirmé'), tone: 'warning', hint: tr('shipped_unpaid_hint', 'Vous avez autorisé l’expédition avant d’avoir reçu le paiement. Confirmez « Paiement reçu » dès que le client vous a payé.') };
  const wallet = walletLabel(payment?.method);
  if (payment?.status === 'declared') return { label: tr('declared', 'Le client dit avoir payé'), tone: 'warning', hint: wallet ? tr('declared_hint_wallet', 'Vérifiez dans {{wallet}} que l’argent est arrivé, puis confirmez.', { wallet }) : tr('declared_hint', 'Vérifiez sur votre compte que l’argent est arrivé, puis confirmez.') };
  if (wallet) return { label: tr('wallet_expected', 'Paiement {{wallet}} attendu', { wallet }), tone: 'progress', hint: tr('wallet_expected_hint', 'Le client a vu votre numéro {{wallet}} et le montant à payer.', { wallet }) };
  if (payment?.method === 'on_delivery') return { label: tr('on_delivery', 'Paiement à la livraison'), tone: 'neutral', hint: usesDenkma(order) ? tr('on_delivery_denkma_hint', 'Le livreur Denkma n’encaisse pas pour vous : convenez du paiement avec le client avant le départ du colis.') : tr('on_delivery_hint', 'Le client vous paiera à la réception de sa commande.') };
  return { label: tr('unconfirmed', 'Paiement non confirmé'), tone: 'neutral', hint: tr('unconfirmed_hint', 'Confirmez le paiement quand le client vous a payé.') };
}

export function canConfirmPayment(order: OrderLike | null | undefined): boolean {
  // Un paiement en ligne est confirmé par Stripe, jamais à la main.
  return Boolean(order) && !isStripePayment(order) && !isPaid(order) && !['cancelled', 'rejected'].includes(order?.status || '');
}

export function canUndoPayment(order: OrderLike | null | undefined): boolean {
  // Un paiement en ligne ne s'annule pas : il se rembourse par Stripe.
  return !isStripePayment(order) && isPaid(order) && !CLOSED.includes(order?.status || '');
}

// Avant « Prête » : un livreur va partir avec un colis que le client devait payer avant la livraison.
export function unpaidReadyWarning(order: OrderLike | null | undefined): string | null {
  const wallet = walletLabel(order?.payment?.method);
  if (isPaid(order)) return null;
  if (isStripePayment(order)) {
    return usesDenkma(order)
      ? tr('unpaid_ready_stripe_denkma', 'Le client n’a pas encore payé en ligne. Demander quand même le livreur Denkma ?')
      : tr('unpaid_ready_stripe', 'Le client n’a pas encore payé en ligne. Marquer quand même la commande comme prête ?');
  }
  if (!wallet) return null;
  return usesDenkma(order)
    ? tr('unpaid_ready_denkma', 'Le client n’a pas encore payé avec {{wallet}}. Demander quand même le livreur Denkma ?', { wallet })
    : tr('unpaid_ready', 'Le client n’a pas encore payé avec {{wallet}}. Marquer quand même la commande comme prête ?', { wallet });
}

// Avant « Livrer » : une commande dont le paiement n'est pas confirmé devient une vente à crédit, sauf si le
// commerçant indique que le client l'a payé à la réception.
export function deliveryPaymentQuestion(order: OrderLike | null | undefined): string | null {
  if (!order || isPaid(order) || isStripePayment(order)) return null;
  return tr('delivery_question', 'Le client vous a-t-il payé à la réception ? Sinon, la vente sera enregistrée à crédit et le montant restera dû dans le compte du client.');
}

export function nextStep(order: OrderLike | null | undefined): NextStep | null {
  const status = order?.status || '';
  if (!order || CLOSED.includes(status)) return null;
  const wallet = walletLabel(order.payment?.method);
  if (order.payment?.status === 'declared' && !isStripePayment(order)) {
    return { action: 'payment', label: tr('step_payment', 'Paiement reçu'), hint: wallet ? tr('step_declared_hint_wallet', 'Le client dit avoir payé. Vérifiez dans {{wallet}}, puis confirmez.', { wallet }) : tr('step_declared_hint', 'Le client dit avoir payé. Vérifiez sur votre compte, puis confirmez.') };
  }
  if (status === 'pending') {
    if (wallet && !isPaid(order)) {
      return { action: 'payment', label: tr('step_payment', 'Paiement reçu'), hint: tr('step_wallet_hint', 'Dès que le paiement {{wallet}} du client est arrivé, confirmez-le : la commande sera confirmée du même geste.', { wallet }) };
    }
    if (isStripePayment(order) && !isPaid(order)) {
      return { action: 'confirm', label: tr('step_confirm', 'Confirmer la commande'), hint: tr('step_confirm_stripe_hint', 'Le client n’a pas encore payé en ligne : la confirmation de Stripe arrivera automatiquement. Confirmez seulement si vous acceptez de préparer avant le paiement.') };
    }
    return { action: 'confirm', label: tr('step_confirm', 'Confirmer la commande'), hint: order.payment?.method === 'on_delivery' ? tr('step_confirm_on_delivery_hint', 'Le client paiera à la livraison. Confirmez si vous acceptez la commande.') : tr('step_confirm_hint', 'Confirmez la commande pour commencer à la préparer.') };
  }
  // Ordre des étapes : confirmée, puis « En préparation », puis « Prête », puis livrée.
  if (status === 'confirmed' && !denkmaLaunched(order)) {
    return { action: 'prepare', label: tr('step_prepare', 'En préparation'), hint: tr('step_prepare_hint', 'Quand vous commencez à préparer la commande, touchez « En préparation ».') };
  }
  if (status === 'preparing' && !denkmaLaunched(order)) {
    return { action: 'ready', label: tr('step_ready', 'Prête'), hint: usesDenkma(order) ? tr('step_ready_denkma_hint', 'Quand le colis est emballé, touchez « Prête » : un livreur Denkma viendra le chercher.') : tr('step_ready_hint', 'Quand la commande est emballée, touchez « Prête ».') };
  }
  if (usesDenkma(order)) {
    // Le livreur est en route : il ne repart avec le colis qu'après avoir saisi le code du commerçant.
    if (order.delivery?.collection_code) {
      return { action: null, label: '', hint: tr('step_courier_hint', 'Un livreur Denkma arrive. Donnez-lui le code affiché ci-dessus quand vous lui remettez le colis.') };
    }
    return { action: null, label: '', hint: tr('step_denkma_hint', 'Denkma s’occupe de la livraison : la commande passera à « Livrée » toute seule.') };
  }
  return { action: 'deliver', label: tr('step_deliver', 'Livrer et créer la vente'), hint: tr('step_deliver_hint', 'Quand le client a reçu sa commande, enregistrez la vente.') };
}

// --- Réservation du stock ---------------------------------------------------------------------
// Le stock sort du disponible dès la commande. Une commande à payer avant la livraison qui
// reste impayée expire à l'échéance affichée : elle est annulée et le stock revient. Le
// paiement à la livraison, un paiement déclaré et une commande prise en charge n'expirent pas.

export function reservationState(order: OrderLike | null | undefined): { label: string; tone: Tone; hint: string } | null {
  if (!order) return null;
  if (order.status === 'cancelled' && order.cancellation_reason === 'unpaid_expired') {
    return {
      label: tr('reservation_expired', 'Expirée sans paiement'),
      tone: 'danger',
      hint: tr('reservation_expired_hint', 'Le paiement n’est pas arrivé dans le délai : la commande a été annulée automatiquement et son stock est de nouveau disponible.'),
    };
  }
  if (CLOSED.includes(order.status || '')) return null;
  if (!order.stock_reserved_at) {
    return {
      label: tr('reservation_none', 'Stock non réservé'),
      tone: 'warning',
      hint: tr('reservation_none_hint', 'Les articles de cette commande sont encore vendables en caisse et sur la boutique. Activez la réservation dans les réglages de paiement pour les mettre de côté dès la commande.'),
    };
  }
  const expires = order.stock_reservation_expires_at ? new Date(order.stock_reservation_expires_at) : null;
  if (expires && !Number.isNaN(expires.getTime()) && order.payment?.status !== 'paid' && order.payment?.status !== 'declared') {
    const when = expires.toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
    return {
      label: tr('reservation_until', 'Stock réservé jusqu’au {{when}}', { when }),
      tone: 'progress',
      hint: tr('reservation_until_hint', 'Sans paiement confirmé avant cette échéance, la commande sera annulée et le stock remis en vente. Confirmez la commande pour la garder plus longtemps.'),
    };
  }
  return {
    label: tr('reservation_held', 'Stock réservé'),
    tone: 'success',
    hint: tr('reservation_held_hint', 'Les articles sont mis de côté pour ce client : ils ne sont plus vendables en caisse ni sur la boutique, et sortiront définitivement à la livraison.'),
  };
}
