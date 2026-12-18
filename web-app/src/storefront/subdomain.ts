// Sous-domaines boutique Stockman : nom-boutique.stockman.pro, servis par le Worker Cloudflare
// qui relaie vers l'application web en gardant l'adresse d'origine. Les noms ci-dessous sont
// réservés à Stockman et ne peuvent jamais désigner une boutique.
export const RESERVED_SHOP_SUBDOMAINS = new Set([
    'app', 'www', 'api', 'admin', 'mail', 'smtp', 'imap', 'pop', 'ftp', 'ns1', 'ns2', 'dns',
    'stockman', 'support', 'aide', 'help', 'blog', 'academy', 'pricing', 'tarifs', 'features',
    'privacy', 'terms', 'preview', 'pay', 'shop', 'boutique', 'boutiques', 'static', 'cdn',
    'assets', 'media', 'images', 'dev', 'staging', 'test', 'demo', 'status', 'auth', 'login',
]);

export function shopSlugFromSubdomain(host: string): string | null {
    const match = /^([a-z0-9](?:[a-z0-9-]{0,48}[a-z0-9])?)\.stockman\.pro$/.exec(host || '');
    if (!match || RESERVED_SHOP_SUBDOMAINS.has(match[1])) return null;
    return match[1];
}
