import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Image, Switch, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useTheme } from '../contexts/ThemeContext';
import { categories as categoriesApi, ecommerce, products as productsApi } from '../services/api';
import {
  PAGE_TEMPLATES, POLICY_KEYS, collectionProblem, collectionsPayload, emptyPolicies, moveCollection,
  moveId, newCollection, normalizeCollections, normalizePolicies, policiesPayload, slugifyCollection,
  toggleId, type PageTemplate, type ShopCollection, type ShopPolicies,
} from '../utils/collectionsPolicies';

type Props = {
  canEdit: boolean;
  styles: Record<string, any>;
  onFeedback: (message: string, tone?: 'success' | 'error') => void;
};

type CatalogProduct = { product_id: string; name: string };
type CatalogCategory = { category_id: string; name: string };

// Collections de produits et pages de politiques de la boutique : mêmes réglages
// que le web, sections repliées avec résumé. Le serveur valide tout.
export default function CollectionsPoliciesCard({ canEdit, styles, onFeedback }: Props) {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
  const [collections, setCollections] = useState<ShopCollection[]>([]);
  const [policies, setPolicies] = useState<ShopPolicies>(emptyPolicies());
  const [catalogCategories, setCatalogCategories] = useState<CatalogCategory[]>([]);
  const [productNames, setProductNames] = useState<Record<string, string>>({});
  const [search, setSearch] = useState<Record<string, string>>({});
  const [results, setResults] = useState<Record<string, CatalogProduct[]>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const searchTimers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});

  const load = useCallback(async () => {
    try {
      const [collectionsResult, policiesResult, categoriesResult] = await Promise.all([
        ecommerce.getCollections(),
        ecommerce.getPolicies(),
        categoriesApi.list().catch(() => []),
      ]);
      const loaded = normalizeCollections(collectionsResult.collections);
      setCollections(loaded);
      setPolicies(normalizePolicies(policiesResult.policies));
      setCatalogCategories((categoriesResult || []).filter((item: any) => item?.category_id && item?.name));
      const wanted = [...new Set(loaded.flatMap((item) => item.product_ids))];
      if (wanted.length) {
        const found = await Promise.all(wanted.slice(0, 100).map((id) =>
          productsApi.get(id).then((product: any) => [id, product?.name || id] as const).catch(() => [id, id] as const)));
        setProductNames(Object.fromEntries(found));
      }
    } catch {
      onFeedback(t('collections_policies.load_error'), 'error');
    } finally {
      setLoading(false);
    }
  }, [onFeedback, t]);

  useEffect(() => { void load(); }, [load]);

  function searchProducts(collectionId: string, query: string) {
    setSearch((current) => ({ ...current, [collectionId]: query }));
    clearTimeout(searchTimers.current[collectionId]);
    if (!query.trim()) {
      setResults((current) => ({ ...current, [collectionId]: [] }));
      return;
    }
    searchTimers.current[collectionId] = setTimeout(() => {
      productsApi.list(undefined, 0, 20, undefined, query.trim())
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
        onFeedback(t(`collections_policies.problem_${problem}`), 'error');
        return;
      }
    }
    setSaving('collections');
    try {
      const result = await ecommerce.updateCollections(collectionsPayload(collections));
      setCollections(normalizeCollections(result.collections));
      onFeedback(t('collections_policies.collections_saved'), 'success');
    } catch (error: any) {
      onFeedback(error?.message || t('collections_policies.save_error'), 'error');
    } finally {
      setSaving(null);
    }
  }

  async function savePolicies() {
    setSaving('policies');
    try {
      const result = await ecommerce.updatePolicies(policiesPayload(policies));
      setPolicies(normalizePolicies(result.policies));
      onFeedback(t('collections_policies.policies_saved'), 'success');
    } catch (error: any) {
      onFeedback(error?.message || t('collections_policies.save_error'), 'error');
    } finally {
      setSaving(null);
    }
  }

  const field = (label: string, value: string, onChange: (next: string) => void, placeholder?: string, multiline = false) => (
    <View style={{ marginBottom: 8 }}>
      <Text style={styles.settingDesc}>{label}</Text>
      <TextInput
        style={[styles.input, { marginBottom: 0 }, multiline && { minHeight: 96, textAlignVertical: 'top' }]}
        value={value}
        editable={canEdit}
        multiline={multiline}
        placeholder={placeholder}
        placeholderTextColor={colors.textMuted}
        accessibilityLabel={label}
        onChangeText={onChange}
      />
    </View>
  );
  const toggle = (label: string, value: boolean, onChange: (next: boolean) => void) => (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
      <Text style={[styles.settingLabel, { flex: 1 }]}>{label}</Text>
      <Switch value={value} disabled={!canEdit} onValueChange={onChange} accessibilityLabel={label} />
    </View>
  );
  const choice = (label: string, value: PageTemplate, onChange: (next: PageTemplate) => void) => (
    <View style={{ marginBottom: 8 }}>
      <Text style={styles.settingDesc}>{label}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {PAGE_TEMPLATES.map((template) => (
          <TouchableOpacity
            key={template}
            disabled={!canEdit}
            onPress={() => onChange(template)}
            accessibilityState={{ selected: value === template }}
            style={[styles.chip, { minHeight: 44, justifyContent: 'center' }, value === template && { borderColor: colors.primary, backgroundColor: colors.primary + '20' }]}
          >
            <Text style={[styles.chipText, value === template && { color: colors.primary }]}>
              {t(`collections_policies.template_${template}`)}
            </Text>
          </TouchableOpacity>
        ))}
      </View>
      <Text style={styles.settingDesc}>{t('collections_policies.template_help')}</Text>
    </View>
  );
  const section = (id: string, title: string, summary: string, children: React.ReactNode) => (
    <View style={{ borderWidth: 1, borderColor: colors.border, borderRadius: 12, marginBottom: 12, overflow: 'hidden' }}>
      <TouchableOpacity
        onPress={() => setOpen(open === id ? null : id)}
        style={{ padding: 12, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', minHeight: 44 }}
        accessibilityLabel={title}
        accessibilityState={{ expanded: open === id }}
      >
        <Text style={[styles.settingLabel, { flex: 1 }]}>{title}</Text>
        <Text style={styles.settingDesc}>{summary}</Text>
      </TouchableOpacity>
      {open === id && <View style={{ padding: 12, borderTopWidth: 1, borderTopColor: colors.border }}>{children}</View>}
    </View>
  );
  const chip = (label: string, chosen: boolean, onPress: () => void) => (
    <TouchableOpacity
      key={label}
      disabled={!canEdit}
      onPress={onPress}
      accessibilityState={{ selected: chosen }}
      style={[styles.chip, { minHeight: 44, justifyContent: 'center' }, chosen && { borderColor: colors.primary, backgroundColor: colors.primary + '20' }]}
    >
      <Text style={[styles.chipText, chosen && { color: colors.primary }]}>{label}</Text>
    </TouchableOpacity>
  );
  const smallButton = (label: string, onPress: () => void, disabled = false) => (
    <TouchableOpacity
      disabled={!canEdit || disabled}
      onPress={onPress}
      accessibilityLabel={label}
      style={{ paddingHorizontal: 10, paddingVertical: 8, opacity: !canEdit || disabled ? 0.3 : 1 }}
    >
      <Text style={{ color: colors.primary, fontWeight: '700' }}>{label}</Text>
    </TouchableOpacity>
  );
  const saveButton = (label: string, busy: boolean, onPress: () => void) => (
    <TouchableOpacity
      disabled={!canEdit || busy}
      onPress={onPress}
      style={{ backgroundColor: colors.primary, borderRadius: 12, padding: 14, alignItems: 'center', opacity: !canEdit || busy ? 0.4 : 1 }}
    >
      <Text style={{ color: '#FFFFFF', fontWeight: '800' }}>{busy ? t('collections_policies.saving') : label}</Text>
    </TouchableOpacity>
  );

  if (loading) {
    return (
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 12 }}>
        <ActivityIndicator />
        <Text style={styles.settingDesc}>{t('collections_policies.loading')}</Text>
      </View>
    );
  }

  const enabledCollections = collections.filter((item) => item.enabled).length;
  const enabledPolicies = POLICY_KEYS.filter((key) => policies[key].enabled).length;
  const patchCollection = (index: number, changes: Partial<ShopCollection>) =>
    setCollections(collections.map((item, position) => (position === index ? { ...item, ...changes } : item)));

  return (
    <View>
      {section(
        'collections',
        t('collections_policies.collections_title'),
        collections.length
          ? t('collections_policies.collections_summary', { count: collections.length, enabled: enabledCollections })
          : t('collections_policies.collections_none'),
        <>
          <Text style={[styles.settingDesc, { marginBottom: 12 }]}>{t('collections_policies.collections_help')}</Text>
          {collections.map((collection, index) => (
            <View key={collection.id}>
              {section(
                `collection:${collection.id}`,
                collection.title.trim() || t('collections_policies.collection_untitled'),
                t('collections_policies.collection_summary', {
                  products: collection.product_ids.length,
                  categories: collection.category_ids.length,
                  template: t(`collections_policies.template_${collection.template}`).toLowerCase(),
                }),
                <>
                  {toggle(t('collections_policies.collection_enabled'), collection.enabled,
                    (enabled) => patchCollection(index, { enabled }))}
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
                    {smallButton(`↑ ${t('collections_policies.move_up')}`,
                      () => setCollections(moveCollection(collections, index, -1)), index === 0)}
                    {smallButton(`↓ ${t('collections_policies.move_down')}`,
                      () => setCollections(moveCollection(collections, index, 1)), index === collections.length - 1)}
                    {smallButton(t('collections_policies.remove_collection'),
                      () => setCollections(collections.filter((_, position) => position !== index)
                        .map((item, position) => ({ ...item, sort_order: position }))))}
                  </View>
                  {field(t('collections_policies.title'), collection.title, (title) => patchCollection(index, {
                    title,
                    slug: collection.slug === slugifyCollection(collection.title) || !collection.slug
                      ? slugifyCollection(title) : collection.slug,
                  }))}
                  {field(t('collections_policies.slug'), collection.slug,
                    (slug) => patchCollection(index, { slug: slug.toLowerCase().replace(/\s+/g, '-') }))}
                  <Text style={[styles.settingDesc, { marginBottom: 8 }]}>{t('collections_policies.slug_help')}</Text>
                  {field(t('collections_policies.description'), collection.description,
                    (description) => patchCollection(index, { description }), undefined, true)}
                  {field(t('collections_policies.image_url'), collection.image_url,
                    (image_url) => patchCollection(index, { image_url }), 'https://')}
                  <Text style={[styles.settingDesc, { marginBottom: 8 }]}>{t('collections_policies.image_help')}</Text>
                  {/^https?:\/\/\S+$/.test(collection.image_url.trim()) && (
                    <Image source={{ uri: collection.image_url.trim() }}
                      style={{ height: 96, borderRadius: 12, marginBottom: 8 }} resizeMode="cover" />
                  )}
                  {field(t('collections_policies.seo_title'), collection.seo_title,
                    (seo_title) => patchCollection(index, { seo_title }))}
                  {field(t('collections_policies.seo_description'), collection.seo_description,
                    (seo_description) => patchCollection(index, { seo_description }))}
                  {choice(t('collections_policies.template'), collection.template,
                    (template) => patchCollection(index, { template }))}

                  <Text style={styles.settingLabel}>{t('collections_policies.products')}</Text>
                  <Text style={[styles.settingDesc, { marginBottom: 8 }]}>{t('collections_policies.products_help')}</Text>
                  {field(t('collections_policies.product_search'), search[collection.id] || '',
                    (query) => searchProducts(collection.id, query), t('collections_policies.product_search_placeholder'))}
                  {(search[collection.id] || '').trim() ? (
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 8 }}>
                      {(results[collection.id] || []).map((product) => chip(
                        product.name,
                        collection.product_ids.includes(product.product_id),
                        () => patchCollection(index, { product_ids: toggleId(collection.product_ids, product.product_id) }),
                      ))}
                      {!(results[collection.id] || []).length && (
                        <Text style={styles.settingDesc}>{t('collections_policies.no_product_found')}</Text>
                      )}
                    </View>
                  ) : null}
                  <Text style={styles.settingDesc}>
                    {t('collections_policies.selected_products', { count: collection.product_ids.length })}
                  </Text>
                  {!collection.product_ids.length && (
                    <Text style={[styles.settingDesc, { marginBottom: 8 }]}>{t('collections_policies.no_selected_product')}</Text>
                  )}
                  {collection.product_ids.map((productId, position) => (
                    <View key={productId} style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 4 }}>
                      <Text style={[styles.settingLabel, { flex: 1 }]} numberOfLines={1}>
                        {productNames[productId] || productId}
                      </Text>
                      {smallButton('↑', () => patchCollection(index, { product_ids: moveId(collection.product_ids, position, -1) }), position === 0)}
                      {smallButton('↓', () => patchCollection(index, { product_ids: moveId(collection.product_ids, position, 1) }), position === collection.product_ids.length - 1)}
                      {smallButton('×', () => patchCollection(index, { product_ids: toggleId(collection.product_ids, productId) }))}
                    </View>
                  ))}

                  <Text style={[styles.settingLabel, { marginTop: 8 }]}>{t('collections_policies.categories')}</Text>
                  <Text style={[styles.settingDesc, { marginBottom: 8 }]}>{t('collections_policies.categories_help')}</Text>
                  {catalogCategories.length ? (
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                      {catalogCategories.map((category) => chip(
                        category.name,
                        collection.category_ids.includes(category.category_id),
                        () => patchCollection(index, { category_ids: toggleId(collection.category_ids, category.category_id) }),
                      ))}
                    </View>
                  ) : <Text style={styles.settingDesc}>{t('collections_policies.no_category')}</Text>}
                </>,
              )}
            </View>
          ))}
          <TouchableOpacity
            disabled={!canEdit}
            onPress={() => setCollections([...collections, newCollection(collections.length)])}
            style={{ paddingVertical: 8 }}
          >
            <Text style={{ color: colors.primary, fontWeight: '700' }}>+ {t('collections_policies.add_collection')}</Text>
          </TouchableOpacity>
          {saveButton(t('collections_policies.save_collections'), saving === 'collections', () => void saveCollections())}
        </>,
      )}

      {section(
        'policies',
        t('collections_policies.policies_title'),
        enabledPolicies
          ? t('collections_policies.policies_summary', { count: enabledPolicies })
          : t('collections_policies.policies_none'),
        <>
          <Text style={[styles.settingDesc, { marginBottom: 12 }]}>{t('collections_policies.policies_help')}</Text>
          {POLICY_KEYS.map((key) => {
            const policy = policies[key];
            const patch = (changes: Partial<typeof policy>) =>
              setPolicies({ ...policies, [key]: { ...policy, ...changes } });
            return (
              <View key={key}>
                {section(
                  `policy:${key}`,
                  t(`collections_policies.policy_${key}`),
                  policy.enabled ? t('collections_policies.collection_enabled') : t('collections_policies.collection_disabled'),
                  <>
                    {toggle(t('collections_policies.policy_enabled'), policy.enabled,
                      (enabled) => patch({ enabled }))}
                    {field(t('collections_policies.policy_title'), policy.title,
                      (title) => patch({ title }), t(`collections_policies.policy_${key}`))}
                    {field(t('collections_policies.policy_body'), policy.body,
                      (body) => patch({ body }), undefined, true)}
                    {policy.updated_at && (
                      <Text style={styles.settingDesc}>
                        {t('collections_policies.policy_updated', {
                          date: new Date(policy.updated_at).toLocaleDateString(i18n.language || 'fr'),
                        })}
                      </Text>
                    )}
                  </>,
                )}
              </View>
            );
          })}
          {saveButton(t('collections_policies.save_policies'), saving === 'policies', () => void savePolicies())}
        </>,
      )}
    </View>
  );
}
