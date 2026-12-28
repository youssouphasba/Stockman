'use client';

// Collections de produits et pages de politiques de la boutique.
// Sections repliées avec résumé, comme le reste des réglages boutique.
// Le serveur valide tout (slug unique, gabarit, produits et catégories réels).
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ArrowDown, ArrowUp, Loader2, Plus, Trash2, X } from 'lucide-react';
import { categories as categoriesApi, ecommerce as ecommerceApi, products as productsApi } from '../services/api';
import {
    PAGE_TEMPLATES, POLICY_KEYS, collectionProblem, collectionsPayload, emptyPolicies, moveCollection,
    moveId, newCollection, normalizeCollections, normalizePolicies, policiesPayload, slugifyCollection,
    policyStarter, toggleId, type PageTemplate, type PolicyKey, type ShopCollection, type ShopPolicies,
} from '../lib/collectionsPolicies';
import { inputClass, textareaClass } from './ui/Field';
import { trWeb } from '../lib/webText';

type CatalogProduct = { product_id: string; name: string };
type CatalogCategory = { category_id: string; name: string };

function Section({ title, summary, children }: { title: string; summary: string; children: React.ReactNode }) {
    return (
        <details className="rounded-2xl border border-slate-200 bg-white">
            <summary className="flex cursor-pointer items-baseline justify-between gap-3 px-4 py-3">
                <span className="text-sm font-bold text-slate-900">{title}</span>
                <span className="text-xs text-slate-500">{summary}</span>
            </summary>
            <div className="space-y-3 border-t border-slate-100 px-4 py-4">{children}</div>
        </details>
    );
}

function TextField({ label, value, onChange, disabled, hint, placeholder }: {
    label: string; value: string; onChange: (next: string) => void; disabled?: boolean; hint?: string; placeholder?: string;
}) {
    return (
        <label className="block text-xs font-semibold text-slate-600">
            {label}
            <input value={value} placeholder={placeholder} disabled={disabled}
                onChange={(event) => onChange(event.target.value)} className={`${inputClass} mt-1`} />
            {hint && <span className="mt-1 block font-normal leading-5 text-slate-500">{hint}</span>}
        </label>
    );
}

function AreaField({ label, value, onChange, disabled, rows = 3, placeholder }: {
    label: string; value: string; onChange: (next: string) => void; disabled?: boolean; rows?: number; placeholder?: string;
}) {
    return (
        <label className="block text-xs font-semibold text-slate-600">
            {label}
            <textarea value={value} rows={rows} disabled={disabled} placeholder={placeholder}
                onChange={(event) => onChange(event.target.value)} className={`${textareaClass} mt-1`} />
        </label>
    );
}

export default function CollectionsPoliciesPanel({ canEdit, readOnlyMessage, onNotice }: {
    canEdit: boolean;
    readOnlyMessage?: string;
    onNotice: (tone: 'success' | 'error', message: string) => void;
}) {
    const { t, i18n } = useTranslation();
    const [collections, setCollections] = useState<ShopCollection[]>([]);
    const [policies, setPolicies] = useState<ShopPolicies>(emptyPolicies());
    const [catalogCategories, setCatalogCategories] = useState<CatalogCategory[]>([]);
    const [productNames, setProductNames] = useState<Record<string, string>>({});
    const [search, setSearch] = useState<Record<string, string>>({});
    const [results, setResults] = useState<Record<string, CatalogProduct[]>>({});
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState(false);
    const [saving, setSaving] = useState<string | null>(null);
    const [savedCollections, setSavedCollections] = useState('[]');
    const [savedPolicies, setSavedPolicies] = useState('');
    const [openCollectionId, setOpenCollectionId] = useState<string | null>(null);
    const [draft, setDraft] = useState<ShopCollection | null>(null);
    const searchTimers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
    const onNoticeRef = useRef(onNotice);
    onNoticeRef.current = onNotice;
    const tRef = useRef(t);
    tRef.current = t;
    const mountedRef = useRef(true);

    useEffect(() => {
        mountedRef.current = true;
        return () => { mountedRef.current = false; };
    }, []);

    const load = useCallback(async () => {
        setLoading(true);
        setLoadError(false);
        try {
            const [collectionsResult, policiesResult] = await Promise.all([
                ecommerceApi.getCollections(),
                ecommerceApi.getPolicies(),
            ]);
            if (!mountedRef.current) return;
            const loaded = normalizeCollections(collectionsResult.collections);
            setCollections(loaded);
            setSavedCollections(JSON.stringify(loaded));
            const loadedPolicies = normalizePolicies(policiesResult.policies);
            setPolicies(loadedPolicies);
            setSavedPolicies(JSON.stringify(loadedPolicies));
            setLoading(false);
            // Catégories et noms des produits déjà choisis chargés en arrière-plan.
            categoriesApi.list()
                .then((categoriesResult) => {
                    if (!mountedRef.current) return;
                    setCatalogCategories((categoriesResult || []).filter((item: any) => item?.category_id && item?.name));
                })
                .catch(() => undefined);
            const wanted = [...new Set(loaded.flatMap((item) => item.product_ids))];
            if (wanted.length) {
                Promise.all(wanted.slice(0, 100).map((id) =>
                    productsApi.get(id).then((product: any) => [id, product?.name || id] as const).catch(() => [id, id] as const)))
                    .then((found) => {
                        if (!mountedRef.current) return;
                        setProductNames(Object.fromEntries(found));
                    })
                    .catch(() => undefined);
            }
        } catch {
            if (!mountedRef.current) return;
            // Échec de chargement : jamais de listes vides enregistrables par-dessus le serveur.
            setLoadError(true);
            setLoading(false);
            onNoticeRef.current('error', tRef.current('collections_policies.load_error'));
        }
    }, []);

    useEffect(() => { void load(); }, [load]);

    function searchProducts(collectionId: string, query: string) {
        setSearch((current) => ({ ...current, [collectionId]: query }));
        clearTimeout(searchTimers.current[collectionId]);
        if (!query.trim()) {
            setResults((current) => ({ ...current, [collectionId]: [] }));
            return;
        }
        searchTimers.current[collectionId] = setTimeout(() => {
            productsApi.list(undefined, 0, 20, undefined, false, query.trim())
                .then((response: any) => {
                    const items = (response?.items || response || [])
                        .filter((item: any) => item?.product_id && item?.name)
                        .map((item: any) => ({ product_id: item.product_id, name: item.name }));
                    setResults((current) => ({ ...current, [collectionId]: items }));
                    setProductNames((current) => ({
                        ...current,
                        ...Object.fromEntries(items.map((item: CatalogProduct) => [item.product_id, item.name])),
                    }));
                })
                .catch(() => setResults((current) => ({ ...current, [collectionId]: [] })));
        }, 300);
    }

    async function saveCollections() {
        for (let index = 0; index < collections.length; index += 1) {
            const problem = collectionProblem(collections, index);
            if (problem) {
                onNotice('error', t(`collections_policies.problem_${problem}`));
                return;
            }
        }
        setSaving('collections');
        try {
            const result = await ecommerceApi.updateCollections(collectionsPayload(collections));
            const saved = normalizeCollections(result.collections);
            setCollections(saved);
            setSavedCollections(JSON.stringify(saved));
            onNotice('success', t('collections_policies.collections_saved'));
        } catch (error: any) {
            onNotice('error', error?.message || t('collections_policies.save_error'));
        } finally {
            setSaving(null);
        }
    }

    async function savePolicies() {
        setSaving('policies');
        try {
            const result = await ecommerceApi.updatePolicies(policiesPayload(policies));
            const saved = normalizePolicies(result.policies);
            setPolicies(saved);
            setSavedPolicies(JSON.stringify(saved));
            onNotice('success', t('collections_policies.policies_saved'));
        } catch (error: any) {
            onNotice('error', error?.message || t('collections_policies.save_error'));
        } finally {
            setSaving(null);
        }
    }

    if (loading) {
        return <p className="flex items-center gap-2 text-sm text-slate-500"><Loader2 className="h-4 w-4 animate-spin" />{t('collections_policies.loading')}</p>;
    }
    if (loadError) {
        return (
            <div className="space-y-3">
                <p className="text-sm text-slate-500">{t('collections_policies.load_error')}</p>
                <button type="button" onClick={() => void load()} className="rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-black text-white">{trWeb('web_text.reessayer_895d41', 'Réessayer')}</button>
            </div>
        );
    }

    const disabled = !canEdit;
    const enabledCollections = collections.filter((item) => item.enabled).length;
    const enabledPolicies = POLICY_KEYS.filter((key) => policies[key].enabled).length;
    const shownCollections = draft ? [...collections, draft] : collections;
    const patchCollection = (index: number, changes: Partial<ShopCollection>) => {
        if (draft && index === collections.length) { setDraft({ ...draft, ...changes }); return; }
        setCollections(collections.map((item, position) => (position === index ? { ...item, ...changes } : item)));
    };

    return (
        <div className="space-y-3">
            {disabled && readOnlyMessage && <p className="text-sm text-slate-500">{readOnlyMessage}</p>}
            <Section
                title={t('collections_policies.collections_title')}
                summary={collections.length
                    ? t('collections_policies.collections_summary', { count: collections.length, enabled: enabledCollections })
                    : t('collections_policies.collections_none')}
            >
                <p className="text-xs leading-5 text-slate-500">{t('collections_policies.collections_help')}</p>
                {shownCollections.map((collection, index) => (
                    <details key={collection.id} open={openCollectionId === collection.id}
                        onToggle={(event) => setOpenCollectionId(event.currentTarget.open ? collection.id : null)}
                        className="rounded-xl border border-slate-200">
                        <summary className="flex cursor-pointer items-baseline justify-between gap-3 px-3 py-2.5">
                            <span className="min-w-0 truncate text-sm font-bold text-slate-900">
                                {collection.title.trim() || trWeb('web_text.brouillon_sans_titre_b81091', 'Brouillon sans titre')}
                                <span className={`ml-2 text-xs font-semibold ${collection.enabled ? 'text-emerald-700' : 'text-slate-400'}`}>
                                    {collection.enabled ? t('collections_policies.collection_enabled') : t('collections_policies.collection_disabled')}
                                </span>
                            </span>
                            <span className="flex shrink-0 items-center gap-2">
                                <span className="text-xs text-slate-500">
                                    {!collection.title.trim() && !collection.product_ids.length && !collection.category_ids.length
                                        ? trWeb('web_text.vide_a_nommer_ou_supprimer_1483b8', 'Vide · à nommer ou supprimer')
                                        : trWeb('web_text.produit_s_categorie_s_f3070d', '{{v0}} produit(s) · {{v1}} catégorie(s)', { v0: (collection.product_ids.length), v1: (collection.category_ids.length) })}
                                </span>
                                <span className="rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-bold text-white">{collection.title.trim() ? trWeb('web_text.modifier_f260e7', 'Modifier') : 'Nommer'}</span>
                            </span>
                        </summary>
                        <div className="space-y-3 border-t border-slate-100 px-3 py-3">
                            <div className="flex flex-wrap items-center gap-2">
                                <label className="flex items-center gap-2 text-sm font-semibold text-slate-800">
                                    <input type="checkbox" disabled={disabled} checked={collection.enabled}
                                        onChange={(event) => patchCollection(index, { enabled: event.target.checked })} />
                                    {t('collections_policies.collection_enabled')}
                                </label>
                                <span className="ml-auto flex gap-1">
                                    <button type="button" disabled={disabled || index === 0 || index >= collections.length} aria-label={t('collections_policies.move_up')}
                                        onClick={() => setCollections(moveCollection(collections, index, -1))}
                                        className="rounded-lg p-2 text-slate-400 hover:bg-slate-100 disabled:opacity-30">
                                        <ArrowUp className="h-4 w-4" />
                                    </button>
                                    <button type="button" disabled={disabled || index >= collections.length - 1} aria-label={t('collections_policies.move_down')}
                                        onClick={() => setCollections(moveCollection(collections, index, 1))}
                                        className="rounded-lg p-2 text-slate-400 hover:bg-slate-100 disabled:opacity-30">
                                        <ArrowDown className="h-4 w-4" />
                                    </button>
                                    <button type="button" disabled={disabled} aria-label={t('collections_policies.remove_collection')}
                                        onClick={() => index >= collections.length ? setDraft(null) : setCollections(collections.filter((_, position) => position !== index)
                                            .map((item, position) => ({ ...item, sort_order: position })))}
                                        className="rounded-lg p-2 text-slate-400 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-30">
                                        <Trash2 className="h-4 w-4" />
                                    </button>
                                </span>
                            </div>
                            <div className="grid gap-3 md:grid-cols-2">
                                <TextField label={t('collections_policies.title')} value={collection.title} disabled={disabled}
                                    onChange={(title) => patchCollection(index, {
                                        title,
                                        slug: collection.slug === slugifyCollection(collection.title) || !collection.slug
                                            ? slugifyCollection(title) : collection.slug,
                                    })} />
                                <TextField label={t('collections_policies.slug')} value={collection.slug} disabled={disabled}
                                    hint={t('collections_policies.slug_help')}
                                    onChange={(slug) => patchCollection(index, { slug: slug.toLowerCase().replace(/\s+/g, '-') })} />
                            </div>
                            <AreaField label={t('collections_policies.description')} value={collection.description} disabled={disabled} rows={2}
                                onChange={(description) => patchCollection(index, { description })} />
                            <TextField label={t('collections_policies.image_url')} value={collection.image_url} disabled={disabled}
                                hint={t('collections_policies.image_help')} placeholder="https://"
                                onChange={(image_url) => patchCollection(index, { image_url })} />
                            {/^https?:\/\/\S+$/.test(collection.image_url.trim()) && (
                                // Aperçu de l'image choisie par le commerçant.
                                // eslint-disable-next-line @next/next/no-img-element
                                <img src={collection.image_url.trim()} alt="" className="h-24 w-full rounded-xl object-cover" />
                            )}
                            <div className="grid gap-3 md:grid-cols-2">
                                <TextField label={t('collections_policies.seo_title')} value={collection.seo_title} disabled={disabled}
                                    onChange={(seo_title) => patchCollection(index, { seo_title })} />
                                <TextField label={t('collections_policies.seo_description')} value={collection.seo_description} disabled={disabled}
                                    onChange={(seo_description) => patchCollection(index, { seo_description })} />
                            </div>
                            <label className="block text-xs font-semibold text-slate-600">
                                {t('collections_policies.template')}
                                <select value={collection.template} disabled={disabled}
                                    onChange={(event) => patchCollection(index, { template: event.target.value as PageTemplate })}
                                    className={`${inputClass} mt-1`}>
                                    {PAGE_TEMPLATES.map((template) => (
                                        <option key={template} value={template}>{t(`collections_policies.template_${template}`)}</option>
                                    ))}
                                </select>
                                <span className="mt-1 block font-normal leading-5 text-slate-500">{t('collections_policies.template_help')}</span>
                            </label>

                            <div className="space-y-2 rounded-xl bg-slate-50 p-3">
                                <p className="text-xs font-bold text-slate-700">{t('collections_policies.products')}</p>
                                <p className="text-xs leading-5 text-slate-500">{t('collections_policies.products_help')}</p>
                                <TextField label={t('collections_policies.product_search')} value={search[collection.id] || ''} disabled={disabled}
                                    placeholder={t('collections_policies.product_search_placeholder')}
                                    onChange={(query) => searchProducts(collection.id, query)} />
                                {(search[collection.id] || '').trim() && (
                                    <div className="flex flex-wrap gap-2">
                                        {(results[collection.id] || []).map((product) => {
                                            const chosen = collection.product_ids.includes(product.product_id);
                                            return (
                                                <button key={product.product_id} type="button" disabled={disabled} aria-pressed={chosen}
                                                    onClick={() => patchCollection(index, { product_ids: toggleId(collection.product_ids, product.product_id) })}
                                                    className={`rounded-full border px-3 py-1.5 text-xs font-semibold ${chosen
                                                        ? 'border-emerald-600 bg-emerald-600 text-white'
                                                        : 'border-slate-300 bg-white text-slate-700 hover:border-emerald-600'}`}>
                                                    {product.name}
                                                </button>
                                            );
                                        })}
                                        {!(results[collection.id] || []).length && (
                                            <p className="text-xs text-slate-500">{t('collections_policies.no_product_found')}</p>
                                        )}
                                    </div>
                                )}
                                <p className="text-xs font-semibold text-slate-600">
                                    {t('collections_policies.selected_products', { count: collection.product_ids.length })}
                                </p>
                                {!collection.product_ids.length && (
                                    <p className="text-xs text-slate-500">{t('collections_policies.no_selected_product')}</p>
                                )}
                                <ol className="space-y-1">
                                    {collection.product_ids.map((productId, position) => (
                                        <li key={productId} className="flex items-center gap-2 rounded-lg bg-white px-3 py-2 text-sm text-slate-800">
                                            <span className="min-w-0 flex-1 truncate">{productNames[productId] || productId}</span>
                                            <button type="button" disabled={disabled || position === 0} aria-label={t('collections_policies.move_up')}
                                                onClick={() => patchCollection(index, { product_ids: moveId(collection.product_ids, position, -1) })}
                                                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 disabled:opacity-30">
                                                <ArrowUp className="h-4 w-4" />
                                            </button>
                                            <button type="button" disabled={disabled || position === collection.product_ids.length - 1} aria-label={t('collections_policies.move_down')}
                                                onClick={() => patchCollection(index, { product_ids: moveId(collection.product_ids, position, 1) })}
                                                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 disabled:opacity-30">
                                                <ArrowDown className="h-4 w-4" />
                                            </button>
                                            <button type="button" disabled={disabled} aria-label={t('collections_policies.remove_product')}
                                                onClick={() => patchCollection(index, { product_ids: toggleId(collection.product_ids, productId) })}
                                                className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-30">
                                                <X className="h-4 w-4" />
                                            </button>
                                        </li>
                                    ))}
                                </ol>
                            </div>

                            <div className="space-y-2 rounded-xl bg-slate-50 p-3">
                                <p className="text-xs font-bold text-slate-700">{t('collections_policies.categories')}</p>
                                <p className="text-xs leading-5 text-slate-500">{t('collections_policies.categories_help')}</p>
                                {catalogCategories.length ? (
                                    <div className="flex flex-wrap gap-2">
                                        {catalogCategories.map((category) => {
                                            const chosen = collection.category_ids.includes(category.category_id);
                                            return (
                                                <button key={category.category_id} type="button" disabled={disabled} aria-pressed={chosen}
                                                    onClick={() => patchCollection(index, { category_ids: toggleId(collection.category_ids, category.category_id) })}
                                                    className={`rounded-full border px-3 py-1.5 text-xs font-semibold ${chosen
                                                        ? 'border-emerald-600 bg-emerald-600 text-white'
                                                        : 'border-slate-300 bg-white text-slate-700 hover:border-emerald-600'}`}>
                                                    {category.name}
                                                </button>
                                            );
                                        })}
                                    </div>
                                ) : <p className="text-xs text-slate-500">{t('collections_policies.no_category')}</p>}
                            </div>
                        </div>
                    </details>
                ))}
                {draft ? (
                    <div className="flex gap-3">
                        <button type="button" disabled={disabled || !draft.title.trim()}
                            onClick={() => { setCollections([...collections, draft]); setDraft(null); }}
                            className="rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-bold text-white disabled:opacity-40">{trWeb('web_text.creer_la_collection_fd2504', 'Créer la collection')}</button>
                        <button type="button" onClick={() => setDraft(null)}
                            className="text-sm font-semibold text-slate-500">{trWeb('web_text.annuler_49ba32', 'Annuler')}</button>
                    </div>
                ) : (
                    <button type="button" disabled={disabled}
                        onClick={() => { const created = newCollection(collections.length); setDraft(created); setOpenCollectionId(created.id); }}
                        className="inline-flex items-center gap-1 text-sm font-semibold text-emerald-700 disabled:opacity-40">
                        <Plus className="h-4 w-4" />{t('collections_policies.add_collection')}
                    </button>
                )}
                {JSON.stringify(collections) !== savedCollections ? (
                    <div>
                        <button type="button" disabled={disabled || saving === 'collections'} onClick={() => void saveCollections()}
                            className="rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-bold text-white disabled:opacity-40">
                            {saving === 'collections' ? t('collections_policies.saving') : trWeb('web_text.enregistrer_les_modifications_2a9459', 'Enregistrer les modifications')}
                        </button>
                    </div>
                ) : <p className="text-xs text-slate-500">{trWeb('web_text.aucune_modification_a_enregistrer_8cdfc3', 'Aucune modification à enregistrer.')}</p>}
            </Section>

            <Section
                title={t('collections_policies.policies_title')}
                summary={enabledPolicies
                    ? t('collections_policies.policies_summary', { count: enabledPolicies })
                    : t('collections_policies.policies_none')}
            >
                <p className="text-xs leading-5 text-slate-500">{t('collections_policies.policies_help')}</p>
                {POLICY_KEYS.map((key: PolicyKey) => {
                    const policy = policies[key];
                    const patch = (changes: Partial<typeof policy>) =>
                        setPolicies({ ...policies, [key]: { ...policy, ...changes } });
                    return (
                        <details key={key} className="rounded-xl border border-slate-200">
                            <summary className="flex cursor-pointer items-baseline justify-between gap-3 px-3 py-2.5">
                                <span className="text-sm font-bold text-slate-900">{t(`collections_policies.policy_${key}`)}</span>
                                <span className="flex items-center gap-2">
                                    <span className={`text-xs font-semibold ${policy.enabled ? 'text-emerald-700' : 'text-slate-400'}`}>
                                        {policy.enabled ? trWeb('web_text.affichee_dans_le_pied_de_page_901a7f', 'Affichée dans le pied de page') : (policy.body.trim() ? trWeb('web_text.masquee_c3a501', 'Masquée') : trWeb('web_text.a_ecrire_b70445', 'À écrire'))}
                                    </span>
                                    <span className="rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-bold text-white">{policy.body.trim() ? trWeb('web_text.modifier_f260e7', 'Modifier') : trWeb('web_text.ecrire_4a2abc', 'Écrire')}</span>
                                </span>
                            </summary>
                            <div className="space-y-3 border-t border-slate-100 px-3 py-3">
                                <label className="flex items-center gap-2 text-sm font-semibold text-slate-800">
                                    <input type="checkbox" disabled={disabled} checked={policy.enabled}
                                        onChange={(event) => patch({ enabled: event.target.checked })} />
                                    {t('collections_policies.policy_enabled')}
                                </label>
                                <TextField label={t('collections_policies.policy_title')} value={policy.title} disabled={disabled}
                                    placeholder={t(`collections_policies.policy_${key}`)}
                                    onChange={(title) => patch({ title })} />
                                {!policy.body.trim() && (
                                    <div>
                                        <button type="button" disabled={disabled} onClick={() => patch({ body: policyStarter(key) })}
                                            className="text-sm font-bold text-emerald-700 disabled:opacity-40">{t('collections_policies.policy_starter')}</button>
                                        <p className="text-xs leading-5 text-slate-500">{t('collections_policies.policy_starter_help')}</p>
                                    </div>
                                )}
                                <AreaField label={t('collections_policies.policy_body')} value={policy.body} disabled={disabled} rows={6}
                                    placeholder={trWeb('web_text.collez_ou_ecrivez_votre_texte_ici_0216d9', 'Collez ou écrivez votre texte ici…')}
                                    onChange={(body) => patch({ body })} />
                                <p className="text-xs text-slate-500">
                                    {policy.enabled && policy.body.trim()
                                        ? trWeb('web_text.apercu_visible_dans_le_pied_de_caf24e', 'Aperçu : visible dans le pied de page de votre boutique.')
                                        : trWeb('web_text.apercu_pas_encore_visible_ecrivez_le_d5494d', 'Aperçu : pas encore visible. Écrivez le texte, activez, puis enregistrez.')}
                                </p>
                                {policy.body.trim() && (
                                    <div className="rounded-xl border border-slate-200 p-3">
                                        <p className="text-sm font-bold text-slate-900">{policy.title.trim() || t(`collections_policies.policy_${key}`)}</p>
                                        <p className="whitespace-pre-wrap text-xs leading-5 text-slate-600">{policy.body}</p>
                                    </div>
                                )}
                                {policy.updated_at && (
                                    <p className="text-xs text-slate-500">
                                        {t('collections_policies.policy_updated', {
                                            date: new Date(policy.updated_at).toLocaleDateString(i18n.language || 'fr'),
                                        })}
                                    </p>
                                )}
                            </div>
                        </details>
                    );
                })}
                {JSON.stringify(policies) !== savedPolicies ? (
                    <div>
                        <button type="button" disabled={disabled || saving === 'policies'} onClick={() => void savePolicies()}
                            className="rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-bold text-white disabled:opacity-40">
                            {saving === 'policies' ? t('collections_policies.saving') : trWeb('web_text.enregistrer_les_modifications_2a9459', 'Enregistrer les modifications')}
                        </button>
                    </div>
                ) : <p className="text-xs text-slate-500">{trWeb('web_text.aucune_modification_a_enregistrer_8cdfc3', 'Aucune modification à enregistrer.')}</p>}
            </Section>
        </div>
    );
}
