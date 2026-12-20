// Collections et pages de politiques de la boutique : types partagés par les
// réglages web et mobile, alignés sur le contrat serveur
// GET/PUT /api/ecommerce/collections et GET/PUT /api/ecommerce/policies.
// Le serveur valide et normalise tout ; aucun contenu n'est pré-rempli ici.

export type PageTemplate = 'default' | 'alternate';

export const PAGE_TEMPLATES: PageTemplate[] = ['default', 'alternate'];

export type ShopCollection = {
    id: string;
    title: string;
    slug: string;
    description: string;
    image_url: string;
    seo_title: string;
    seo_description: string;
    product_ids: string[];
    category_ids: string[];
    sort_order: number;
    enabled: boolean;
    template: PageTemplate;
};

export type PolicyKey = 'terms' | 'privacy' | 'returns' | 'shipping' | 'legal' | 'contact';

export const POLICY_KEYS: PolicyKey[] = ['terms', 'privacy', 'returns', 'shipping', 'legal', 'contact'];

// Questions guides, jamais un texte légal pré-rempli : le commerçant répond
// avec ses propres conditions, adaptées à son pays et à son type de commerce
// (produits périssables, plats, services…). Insérées seulement sur demande,
// quand la page est vide.
export const POLICY_PROMPTS: Record<PolicyKey, string[]> = {
    terms: ['Qui vend (nom, adresse) ?', 'Comment le client commande et paie ?', 'Quels prix et taxes s’appliquent ?', 'Que se passe-t-il en cas d’erreur de stock ou de prix ?'],
    privacy: ['Quelles données du client collectez-vous ?', 'Pourquoi (commande, livraison, compte) ?', 'Avec qui sont-elles partagées (livreur, paiement) ?', 'Comment le client demande la suppression de ses données ?'],
    returns: ['Dans quel délai le client peut-il retourner, selon les règles de votre pays ?', 'Quels produits sont exclus (périssables, hygiène, sur mesure) ?', 'Qui paie le retour ?', 'Remboursement ou échange, et sous quel délai ?'],
    shipping: ['Où livrez-vous (villes, pays) ?', 'Quels délais et frais, par zone ?', 'Retrait en boutique ou point relais possible ?', 'Que faire si le colis arrive abîmé ou en retard ?'],
    legal: ['Nom et forme de l’entreprise ?', 'Numéro d’immatriculation / identifiant fiscal de votre pays ?', 'Adresse et contact ?', 'Qui héberge le site ?'],
    contact: ['Adresse de la boutique ?', 'Téléphone / WhatsApp ?', 'Email ?', 'Horaires d’ouverture ?'],
};

export function policyStarter(key: PolicyKey): string {
    return POLICY_PROMPTS[key].map((question) => `${question}\n[À compléter avec vos conditions]`).join('\n\n');
}

export type ShopPolicy = {
    title: string;
    body: string;
    enabled: boolean;
    updated_at?: string | null;
};

export type ShopPolicies = Record<PolicyKey, ShopPolicy>;

function text(value: unknown): string {
    return typeof value === 'string' ? value : '';
}

function idList(value: unknown): string[] {
    if (!Array.isArray(value)) return [];
    const seen = new Set<string>();
    const result: string[] = [];
    for (const item of value) {
        if (typeof item !== 'string' || !item || seen.has(item)) continue;
        seen.add(item);
        result.push(item);
    }
    return result;
}

export function normalizeTemplate(value: unknown): PageTemplate {
    return value === 'alternate' ? 'alternate' : 'default';
}

export function normalizeCollection(raw: any, index = 0): ShopCollection {
    const source = raw && typeof raw === 'object' ? raw : {};
    return {
        id: text(source.id) || `collection_${index + 1}`,
        title: text(source.title),
        slug: text(source.slug),
        description: text(source.description),
        image_url: text(source.image_url),
        seo_title: text(source.seo_title),
        seo_description: text(source.seo_description),
        product_ids: idList(source.product_ids),
        category_ids: idList(source.category_ids),
        sort_order: Number.isFinite(Number(source.sort_order)) ? Number(source.sort_order) : index,
        enabled: source.enabled !== false,
        template: normalizeTemplate(source.template),
    };
}

export function normalizeCollections(raw: unknown): ShopCollection[] {
    const list = Array.isArray(raw) ? raw : [];
    return list
        .map((item, index) => normalizeCollection(item, index))
        .sort((a, b) => a.sort_order - b.sort_order);
}

export function newCollection(sortOrder: number): ShopCollection {
    return {
        id: `collection_${Date.now().toString(36)}`,
        title: '',
        slug: '',
        description: '',
        image_url: '',
        seo_title: '',
        seo_description: '',
        product_ids: [],
        category_ids: [],
        sort_order: sortOrder,
        enabled: false,
        template: 'default',
    };
}

// Adresse lisible tirée d'un titre : minuscules sans accents, mots séparés par des tirets.
export function slugifyCollection(textValue: string): string {
    return textValue
        .normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
        .replace(/œ/g, 'oe').replace(/æ/g, 'ae').replace(/ß/g, 'ss')
        .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
        .slice(0, 80).replace(/-+$/, '');
}

export const COLLECTION_SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export type CollectionProblem = 'title' | 'slug' | 'slug_taken' | 'image_url';

// Premier problème qui empêcherait l'enregistrement, ou null. Le serveur revalide.
export function collectionProblem(collections: ShopCollection[], index: number): CollectionProblem | null {
    const collection = collections[index];
    if (!collection) return null;
    if (!collection.title.trim()) return 'title';
    const slug = collection.slug.trim();
    if (!slug || slug.length > 80 || !COLLECTION_SLUG_PATTERN.test(slug)) return 'slug';
    if (collections.some((item, other) => other !== index && item.slug.trim() === slug)) return 'slug_taken';
    const image = collection.image_url.trim();
    if (image && !/^https?:\/\/\S+$/.test(image)) return 'image_url';
    return null;
}

// Déplace une collection et réécrit sort_order selon le nouvel ordre affiché.
export function moveCollection(collections: ShopCollection[], index: number, delta: number): ShopCollection[] {
    const target = index + delta;
    if (index < 0 || target < 0 || target >= collections.length) return collections;
    const next = [...collections];
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved);
    return next.map((item, position) => ({ ...item, sort_order: position }));
}

export function toggleId(ids: string[], id: string): string[] {
    return ids.includes(id) ? ids.filter((item) => item !== id) : [...ids, id];
}

export function moveId(ids: string[], index: number, delta: number): string[] {
    const target = index + delta;
    if (index < 0 || target < 0 || target >= ids.length) return ids;
    const next = [...ids];
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved);
    return next;
}

export function emptyPolicies(): ShopPolicies {
    return Object.fromEntries(POLICY_KEYS.map((key) => [key, { title: '', body: '', enabled: false, updated_at: null }])) as ShopPolicies;
}

export function normalizePolicies(raw: any): ShopPolicies {
    const source = raw && typeof raw === 'object' ? raw : {};
    const result = emptyPolicies();
    for (const key of POLICY_KEYS) {
        const policy = source[key] && typeof source[key] === 'object' ? source[key] : {};
        result[key] = {
            title: text(policy.title),
            body: text(policy.body),
            enabled: policy.enabled === true,
            updated_at: typeof policy.updated_at === 'string' ? policy.updated_at : null,
        };
    }
    return result;
}

// Corps envoyé au serveur : updated_at est calculé côté serveur, jamais renvoyé.
export function policiesPayload(policies: ShopPolicies): Record<PolicyKey, { title: string; body: string; enabled: boolean }> {
    return Object.fromEntries(POLICY_KEYS.map((key) => [key, {
        title: policies[key].title.trim(),
        body: policies[key].body,
        enabled: policies[key].enabled,
    }])) as Record<PolicyKey, { title: string; body: string; enabled: boolean }>;
}

export function collectionsPayload(collections: ShopCollection[]): ShopCollection[] {
    return collections.map((collection, index) => ({
        ...collection,
        title: collection.title.trim(),
        slug: collection.slug.trim(),
        image_url: collection.image_url.trim(),
        sort_order: index,
    }));
}
