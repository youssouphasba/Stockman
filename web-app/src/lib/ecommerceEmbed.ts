import type { EcommerceSite } from '../services/api';

export type EmbedSnippetMode = 'catalog' | 'cart_only';

export type EmbedRegionalCopy = {
    region: 'senegal' | 'europe' | 'other';
    paymentSummary: string;
    deliverySummary: string;
    combinedSummary: string;
};

export function resolveEmbedRegionalCopy(site: EcommerceSite): EmbedRegionalCopy {
    const currency = (site.currency || '').toUpperCase();
    const isSenegal = site.mobile_money_available === true || (currency === 'XOF' && site.mobile_money_available !== false);
    if (isSenegal) {
        return {
            region: 'senegal',
            paymentSummary: 'Wave, Orange Money et paiement à la livraison',
            deliverySummary: 'Denkma, livraison à domicile et retrait en boutique',
            combinedSummary: 'stock synchronisé en temps réel, Wave / Orange Money et livraison (Denkma, domicile ou retrait)',
        };
    }
    const isEurope = site.mobile_money_available === false && currency === 'EUR';
    if (isEurope) {
        return {
            region: 'europe',
            paymentSummary: 'carte bancaire (Stripe) et paiement à la livraison',
            deliverySummary: 'Boxtal (points relais et transporteurs), livraison à domicile et retrait en boutique',
            combinedSummary: 'stock synchronisé en temps réel, paiement par carte (Stripe) et livraison (Boxtal, domicile ou retrait)',
        };
    }
    return {
        region: 'other',
        paymentSummary: 'vos moyens de paiement configurés dans Stockman',
        deliverySummary: 'vos modes de livraison configurés dans Stockman',
        combinedSummary: 'stock synchronisé en temps réel, moyens de paiement et modes de livraison configurés dans Stockman',
    };
}

export function resolveEmbedScriptOrigin(site: EcommerceSite): string {
    const candidate = site.stockman_site_url || site.site_url || 'https://app.stockman.pro';
    try {
        const parsed = new URL(candidate);
        if (parsed.hostname.endsWith('.stockman.pro')) {
            return 'https://app.stockman.pro';
        }
        return parsed.origin;
    } catch {
        return 'https://app.stockman.pro';
    }
}

export function buildEmbedCode(site: EcommerceSite, mode: EmbedSnippetMode = 'catalog'): string {
    const slug = site.slug_prefix || site.slug;
    const origin = resolveEmbedScriptOrigin(site);
    const colorAttr = site.brand_color ? ` data-color="${site.brand_color}"` : '';
    const scriptTag = `<script src="${origin}/embed.js" data-shop="${slug}"${colorAttr} async></script>`;
    if (mode === 'cart_only') {
        return [
            '<!-- 1. À placer une seule fois avant </body> -->',
            scriptTag,
            '',
            '<!-- 2. Reliez vos propres boutons existants (remplacez ID_PRODUIT) -->',
            '<button data-stockman-add="ID_PRODUIT" data-stockman-qty="1">Ajouter au panier</button>',
        ].join('\n');
    }
    return [
        '<!-- À coller dans votre page Boutique (bloc HTML personnalisé) -->',
        '<div data-stockman-catalog></div>',
        scriptTag,
    ].join('\n');
}

export function buildEmbedAiPrompt(site: EcommerceSite, domain: string): string {
    const slug = site.slug_prefix || site.slug;
    const origin = resolveEmbedScriptOrigin(site);
    const colorAttr = site.brand_color ? ` data-color="${site.brand_color}"` : '';
    const regional = resolveEmbedRegionalCopy(site);
    const cleanDomain = (domain || '').trim() || 'mon site';

    return [
        `Intègre le panier et le stock temps réel Stockman sur ${cleanDomain} SANS modifier mon design ni mes pages existantes.`,
        '',
        '1. Ajoute ce script une seule fois dans le layout global (avant </body> ou dans le <head> avec async) :',
        `<script src="${origin}/embed.js" data-shop="${slug}"${colorAttr} async></script>`,
        '',
        '2. Choisis l’intégration la plus adaptée à mon site :',
        '- Si j’ai une page Boutique dédiée, place simplement <div data-stockman-catalog></div> à l’endroit où afficher le catalogue synchronisé.',
        '- Si j’ai déjà mes propres cartes produits, garde mon design exact et relie chaque bouton « Ajouter au panier » avec l’attribut data-stockman-add="<product_id>" ou un appel JavaScript window.StockmanCart.add(productId, 1, variantId).',
        `- Tu peux lire le catalogue et le stock temps réel via GET ${origin}/api/public/ecommerce/${slug}/embed (CORS ouvert) ou window.StockmanCart.getProducts().`,
        '',
        '3. Le script gère automatiquement :',
        `- le tiroir panier flottant et la persistance locale (${regional.combinedSummary}) ;`,
        '- le passage en commande sécurisé avec retour automatique sur mon site ;',
        '- l’isolation CSS (Shadow DOM) pour ne jamais casser le style existant.',
        '',
        'Ne crée aucun faux produit ni panier maison : branche tout directement sur StockmanCart.',
    ].join('\n');
}

export function buildEmbedDevMessage(site: EcommerceSite, domain: string): string {
    const regional = resolveEmbedRegionalCopy(site);
    const cleanDomain = (domain || '').trim() || 'notre site';
    const catalogCode = buildEmbedCode(site, 'catalog');
    const cartCode = buildEmbedCode(site, 'cart_only');

    return [
        `Bonjour, nous souhaitons garder notre site actuel (${cleanDomain}) et y connecter le panier Stockman (${regional.combinedSummary}).`,
        '',
        'Option A — Afficher toute la boutique synchronisée sur une page :',
        catalogCode,
        '',
        'Option B — Garder nos boutons existants et ouvrir le panier Stockman :',
        cartCode,
        '',
        'API JavaScript disponible après chargement : window.StockmanCart.add(productId, qty, variantId), window.StockmanCart.open(), window.StockmanCart.getProducts().',
        'Aucune modification DNS n’est nécessaire.',
    ].join('\n');
}
