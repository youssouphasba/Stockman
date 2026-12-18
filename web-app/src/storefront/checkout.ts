// Clé d'idempotence de la commande publique, partagée par les modèles à sections et Stockman Basic.
// Le serveur (middleware d'idempotence) rejoue la première réponse quand la même clé revient :
// réessayer l'envoi exact de la même commande, par exemple après une coupure réseau, ne crée donc
// pas de doublon. Dès que le contenu de la commande change, une nouvelle clé est tirée.

export type CheckoutKeyState = { fingerprint: string; key: string } | null;

export function createCheckoutKey(): string {
    const cryptoApi = globalThis.crypto;
    if (cryptoApi && typeof cryptoApi.randomUUID === 'function') return cryptoApi.randomUUID();
    return `checkout-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 14)}`;
}

// Empreinte du corps exact de la commande : panier, coordonnées, livraison et paiement.
export function checkoutFingerprint(body: unknown): string {
    return JSON.stringify(body);
}

export function checkoutKeyFor(
    state: CheckoutKeyState,
    fingerprint: string,
    create: () => string = createCheckoutKey,
): { state: CheckoutKeyState; key: string } {
    if (state && state.fingerprint === fingerprint) return { state, key: state.key };
    const key = create();
    return { state: { fingerprint, key }, key };
}
