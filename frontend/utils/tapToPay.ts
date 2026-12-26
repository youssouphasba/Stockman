import { NativeModules, Platform, TurboModuleRegistry } from 'react-native';

export const TAP_TO_PAY_COUNTRIES = new Set([
  'FR', 'BE', 'DE', 'AT', 'ES', 'IT', 'PT', 'NL', 'IE', 'FI', 'LU',
  'EE', 'LT', 'LV', 'SK', 'SI', 'CY', 'MT', 'GR', 'HR', 'BG',
]);

export function isTapToPayRegion(
  countryCode?: string | null,
  currency?: string | null,
): boolean {
  const cc = String(countryCode || '').trim().toUpperCase();
  const cur = String(currency || '').trim().toUpperCase();
  return TAP_TO_PAY_COUNTRIES.has(cc) && cur === 'EUR';
}

export function isTapToPayNativeAvailable(): boolean {
  if (Platform.OS !== 'android' && Platform.OS !== 'ios') {
    return false;
  }
  try {
    const turbo = typeof TurboModuleRegistry?.get === 'function'
      ? TurboModuleRegistry.get('StripeTerminalReactNative')
      : null;
    if (turbo) return true;
  } catch {
    // Module natif absent sur les anciens binaires OTA.
  }
  try {
    return Boolean((NativeModules as Record<string, unknown>)?.StripeTerminalReactNative);
  } catch {
    return false;
  }
}

export function getStripeTerminalModule(): typeof import('@stripe/stripe-terminal-react-native') | null {
  if (!isTapToPayNativeAvailable()) {
    return null;
  }
  try {
    // Chargement paresseux : ne jamais évaluer le SDK sur Web ou ancien binaire sans module natif.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('@stripe/stripe-terminal-react-native');
  } catch {
    return null;
  }
}

export function formatCardBrandLabel(brand?: string | null): string {
  const raw = String(brand || '').trim().toLowerCase();
  if (!raw) return 'Carte sans contact';
  if (raw === 'visa') return 'Visa';
  if (raw === 'mastercard') return 'Mastercard';
  if (raw === 'amex' || raw === 'american_express') return 'American Express';
  if (raw === 'cartes_bancaires' || raw === 'cb') return 'CB';
  if (raw === 'unionpay') return 'UnionPay';
  if (raw === 'discover') return 'Discover';
  return raw.replace(/_/g, ' ').replace(/\b\w/g, (m) => m.toUpperCase());
}

export function explainTapToPayError(error: unknown): string {
  const raw =
    typeof error === 'string'
      ? error
      : (error as any)?.message || (error as any)?.code || '';
  const lower = String(raw).toLowerCase();

  if (lower.includes('location') && (lower.includes('permission') || lower.includes('denied'))) {
    return "Autorisez l'accès à la localisation pour activer le lecteur sans contact sécurisé.";
  }
  if (lower.includes('nfc') && (lower.includes('disabled') || lower.includes('off') || lower.includes('unsupported'))) {
    return 'Activez la puce NFC dans les réglages de votre téléphone pour encaisser sans contact.';
  }
  if (lower.includes('entitlement') || lower.includes('proximity') || lower.includes('not supported on this device')) {
    return Platform.OS === 'ios'
      ? "Tap to Pay sur iPhone nécessite l'activation gratuite auprès d'Apple. Le paiement sans contact est déjà disponible sur Android NFC."
      : "Ce téléphone ne dispose pas de la fonction NFC compatible avec Tap to Pay.";
  }
  if (lower.includes('canceled') || lower.includes('cancelled')) {
    return 'Encaissement annulé.';
  }
  if (lower.includes('declined')) {
    return 'Paiement refusé par la banque du client. Demandez une autre carte ou un autre moyen de paiement.';
  }
  if (lower.includes('timed out') || lower.includes('timeout')) {
    return "Délai dépassé. Réessayez en approchant la carte près de l'antenne NFC du téléphone.";
  }
  if (lower.includes('tap_to_pay') && lower.includes('android')) {
    return "Vérifiez que votre téléphone est sous Android 8.0+ avec NFC activé et Google Play Services à jour.";
  }
  return raw ? String(raw) : "Impossible de finaliser l'encaissement sans contact.";
}
