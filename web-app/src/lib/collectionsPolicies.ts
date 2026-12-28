import { trWeb } from './webText';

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
    get terms() { return [trWeb('web_text.qui_vend_nom_adresse_784459', 'Qui vend (nom, adresse) ?'), trWeb('web_text.comment_le_client_commande_et_paie_963182', 'Comment le client commande et paie ?'), trWeb('web_text.quels_prix_et_taxes_s_appliquent_f7ac25', 'Quels prix et taxes s’appliquent ?'), trWeb('web_text.que_se_passe_t_il_en_ac33ec', 'Que se passe-t-il en cas d’erreur de stock ou de prix ?')]; },
    get privacy() { return [trWeb('web_text.quelles_donnees_du_client_collectez_vous_d1c8fd', 'Quelles données du client collectez-vous ?'), trWeb('web_text.pourquoi_commande_livraison_compte_1c1bdd', 'Pourquoi (commande, livraison, compte) ?'), trWeb('web_text.avec_qui_sont_elles_partagees_livreur_547d12', 'Avec qui sont-elles partagées (livreur, paiement) ?'), trWeb('web_text.comment_le_client_demande_la_suppression_2acbf8', 'Comment le client demande la suppression de ses données ?')]; },
    get returns() { return [trWeb('web_text.dans_quel_delai_le_client_peut_7b8d81', 'Dans quel délai le client peut-il retourner, selon les règles de votre pays ?'), trWeb('web_text.quels_produits_sont_exclus_perissables_hygiene_2ee6eb', 'Quels produits sont exclus (périssables, hygiène, sur mesure) ?'), trWeb('web_text.qui_paie_le_retour_f18cd4', 'Qui paie le retour ?'), trWeb('web_text.remboursement_ou_echange_et_sous_quel_74785b', 'Remboursement ou échange, et sous quel délai ?')]; },
    get shipping() { return [trWeb('web_text.ou_livrez_vous_villes_pays_a28fc4', 'Où livrez-vous (villes, pays) ?'), trWeb('web_text.quels_delais_et_frais_par_zone_a69a0a', 'Quels délais et frais, par zone ?'), trWeb('web_text.retrait_en_boutique_ou_point_relais_121927', 'Retrait en boutique ou point relais possible ?'), trWeb('web_text.que_faire_si_le_colis_arrive_51f924', 'Que faire si le colis arrive abîmé ou en retard ?')]; },
    get legal() { return [trWeb('web_text.nom_et_forme_de_l_entreprise_a34f3a', 'Nom et forme de l’entreprise ?'), trWeb('web_text.numero_d_immatriculation_identifiant_fiscal_de_708abc', 'Numéro d’immatriculation / identifiant fiscal de votre pays ?'), trWeb('web_text.adresse_et_contact_2c2d2c', 'Adresse et contact ?'), trWeb('web_text.qui_heberge_le_site_c0d255', 'Qui héberge le site ?')]; },
    get contact() { return [trWeb('web_text.adresse_de_la_boutique_4c8bb5', 'Adresse de la boutique ?'), trWeb('web_text.telephone_whatsapp_6d21aa', 'Téléphone / WhatsApp ?'), 'Email ?', 'Horaires d’ouverture ?']; },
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
