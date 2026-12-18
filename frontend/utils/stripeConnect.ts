// État du compte Stripe Connect du commerçant, traduit en ce que l'écran doit montrer :
// un état clair, et les seuls gestes possibles dans cet état. Le serveur reste la source de
// vérité (reason_code et les champs *_available) ; ce fichier ne fait que les présenter.
import type { StripeConnectStatus } from '../services/api';

export type StripeConnectTone = 'neutral' | 'progress' | 'warning' | 'success' | 'danger';

export type StripeConnectView = {
  // Clé d'état, suffixe des textes stripe_connect.state_<clé> et state_<clé>_desc.
  stateKey: string;
  tone: StripeConnectTone;
  // Créer ou reprendre le compte, puis ouvrir l'inscription Stripe.
  canConnect: boolean;
  // Compte déjà créé : rouvrir l'inscription Stripe là où elle s'était arrêtée.
  canContinueOnboarding: boolean;
  canOpenDashboard: boolean;
  // Interrupteur « Proposer le paiement en ligne » : seulement quand Stripe autorise l'encaissement.
  canToggle: boolean;
  canDisconnect: boolean;
  // Écran des moyens de paiement : compte connecté et encaissement actif.
  canManagePaymentMethods: boolean;
};

const STATE_BY_REASON: Record<string, { stateKey: string; tone: StripeConnectTone }> = {
  country_currency_not_eligible: { stateKey: 'not_eligible', tone: 'neutral' },
  platform_disabled: { stateKey: 'platform_disabled', tone: 'neutral' },
  test_pilot_not_configured: { stateKey: 'test_pilot_not_configured', tone: 'warning' },
  test_pilot_account: { stateKey: 'test_pilot_account', tone: 'warning' },
  live_account_exists: { stateKey: 'live_account_exists', tone: 'warning' },
  not_configured: { stateKey: 'not_configured', tone: 'neutral' },
  not_connected: { stateKey: 'not_connected', tone: 'neutral' },
  disconnected: { stateKey: 'disconnected', tone: 'warning' },
  closed: { stateKey: 'closed', tone: 'danger' },
  rejected: { stateKey: 'rejected', tone: 'danger' },
  unsupported: { stateKey: 'unsupported', tone: 'danger' },
  action_required: { stateKey: 'action_required', tone: 'danger' },
  restricted: { stateKey: 'restricted', tone: 'danger' },
  onboarding_incomplete: { stateKey: 'onboarding_incomplete', tone: 'warning' },
  verification_pending: { stateKey: 'verification_pending', tone: 'progress' },
  disabled_by_merchant: { stateKey: 'disabled_by_merchant', tone: 'warning' },
  active: { stateKey: 'active', tone: 'success' },
};

export function stripeConnectView(status: StripeConnectStatus | null | undefined): StripeConnectView {
  if (!status) {
    return {
      stateKey: 'pending',
      tone: 'neutral',
      canConnect: false,
      canContinueOnboarding: false,
      canOpenDashboard: false,
      canToggle: false,
      canDisconnect: false,
      canManagePaymentMethods: false,
    };
  }
  const reason = status.reason_code || '';
  const mapped = STATE_BY_REASON[reason] || { stateKey: 'pending', tone: 'progress' as StripeConnectTone };
  const disconnected = reason === 'disconnected';
  const closed = reason === 'closed';
  return {
    stateKey: mapped.stateKey,
    tone: mapped.tone,
    // Pas encore de compte, ou compte déconnecté à reconnecter : on (re)crée puis on inscrit.
    canConnect: Boolean(status.onboarding_available) && (!status.connected || disconnected),
    canContinueOnboarding: Boolean(
      status.onboarding_available
      && status.connected
      && !disconnected
      && !closed
      && !status.charges_enabled,
    ),
    canOpenDashboard: Boolean(status.dashboard_available),
    canToggle: Boolean(status.charges_enabled) && !disconnected && !closed,
    canDisconnect: Boolean(status.connected) && !disconnected && !closed,
    canManagePaymentMethods: Boolean(status.connected && status.charges_enabled && status.payment_methods_available !== false) && !disconnected && !closed,
  };
}
