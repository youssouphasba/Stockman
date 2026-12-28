import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Switch, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useTheme } from '../contexts/ThemeContext';
import { categories as categoriesApi, ecommerce, products as productsApi } from '../services/api';
import {
  emptyShippingSettings, listToText, newPromotion, newRate, newZone, numberOrNull, numberToText, textToList,
  type Promotion, type PromotionStats, type ShippingSettings,
} from '../utils/shippingPromotions';

type Props = {
  canEdit: boolean;
  styles: Record<string, any>;
  onFeedback: (message: string, tone?: 'success' | 'error') => void;
  // 'shipping' dans Livraison, 'promotions' dans sa propre étape, 'all' par défaut.
  section?: 'all' | 'shipping' | 'promotions';
};

// Dates en langage clair : le commerçant écrit JJ/MM/AAAA, le serveur reçoit ISO.
function isoToDay(iso?: string | null): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()}`;
}
function dayToIso(day: string, endOfDay: boolean): string | null {
  const match = day.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!match) return null;
  const date = new Date(Number(match[3]), Number(match[2]) - 1, Number(match[1]), endOfDay ? 23 : 0, endOfDay ? 59 : 0);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

// Livraison générique et promotions de la boutique, hors Boxtal et Denkma :
// mêmes réglages que le web, sections repliées avec résumé. Le serveur valide
// et recalcule tout ; aucun montant n'est pré-rempli.
export default function ShippingPromotionsCard({ canEdit, styles, onFeedback, section: onlySection = 'all' }: Props) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const [settings, setSettings] = useState<ShippingSettings>(emptyShippingSettings());
  const [promotions, setPromotions] = useState<Promotion[]>([]);
  const [stats, setStats] = useState<PromotionStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [savedSettings, setSavedSettings] = useState('');
  const [savedPromotions, setSavedPromotions] = useState('');
  const [saving, setSaving] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(onlySection === 'all' ? null : onlySection);
  const [catalogProducts, setCatalogProducts] = useState<{ product_id: string; name: string }[]>([]);
  const [catalogCategories, setCatalogCategories] = useState<{ category_id: string; name: string }[]>([]);
  const onFeedbackRef = useRef(onFeedback);
  onFeedbackRef.current = onFeedback;
  const tRef = useRef(t);
  tRef.current = t;
  const mountedRef = useRef(true);
  const catalogLoadedRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(false);
    try {
      if (onlySection === 'shipping') {
        const shipping = await ecommerce.getShippingSettings();
        if (!mountedRef.current) return;
        const loadedSettings = { ...emptyShippingSettings(), ...(shipping.settings || {}) };
        setSettings(loadedSettings);
        setSavedSettings(JSON.stringify(loadedSettings));
      } else if (onlySection === 'promotions') {
        const promos = await ecommerce.getPromotions();
        if (!mountedRef.current) return;
        setPromotions(promos.promotions || []);
        setSavedPromotions(JSON.stringify(promos.promotions || []));
        ecommerce.getPromotionStats()
          .then((promoStats) => { if (mountedRef.current) setStats(promoStats); })
          .catch(() => null);
      } else {
        const [shipping, promos] = await Promise.all([
          ecommerce.getShippingSettings(),
          ecommerce.getPromotions(),
        ]);
        if (!mountedRef.current) return;
        const loadedSettings = { ...emptyShippingSettings(), ...(shipping.settings || {}) };
        setSettings(loadedSettings);
        setSavedSettings(JSON.stringify(loadedSettings));
        setPromotions(promos.promotions || []);
        setSavedPromotions(JSON.stringify(promos.promotions || []));
        ecommerce.getPromotionStats()
          .then((promoStats) => { if (mountedRef.current) setStats(promoStats); })
          .catch(() => null);
      }
    } catch {
      if (!mountedRef.current) return;
      // Échec de chargement : jamais de formulaire vide enregistrable par-dessus le serveur.
      setLoadError(true);
      onFeedbackRef.current(tRef.current('shipping_promos.load_error'), 'error');
    } finally {
      if (mountedRef.current) setLoading(false);
    }
  }, [onlySection]);

  useEffect(() => { void load(); }, [load]);

  // Produits et catégories chargés seulement quand au moins une promotion existe,
  // en arrière-plan pour ne jamais bloquer l'affichage initial.
  useEffect(() => {
    if (onlySection === 'shipping' || promotions.length === 0 || catalogLoadedRef.current) return;
    catalogLoadedRef.current = true;
    Promise.all([
      productsApi.list(undefined, 0, 200).catch(() => null),
      categoriesApi.list().catch(() => []),
    ]).then(([productPage, categoryList]) => {
      if (!mountedRef.current) return;
      // Sélecteurs par nom : jamais d'identifiant technique à recopier.
      setCatalogProducts(((productPage as any)?.items || productPage || []).map((item: any) => ({ product_id: item.product_id, name: item.name })));
      setCatalogCategories((categoryList || []).map((item: any) => ({ category_id: item.category_id, name: item.name })));
    }).catch(() => undefined);
  }, [onlySection, promotions.length]);

  async function saveShipping() {
    setSaving('shipping');
    try {
      const result = await ecommerce.updateShippingSettings(settings);
      const saved = { ...emptyShippingSettings(), ...(result.settings || {}) };
      setSettings(saved);
      setSavedSettings(JSON.stringify(saved));
      onFeedbackRef.current(tRef.current('shipping_promos.shipping_saved'), 'success');
    } catch (error: any) {
      onFeedbackRef.current(error?.message || tRef.current('shipping_promos.save_error'), 'error');
    } finally {
      setSaving(null);
    }
  }

  async function savePromotions() {
    setSaving('promotions');
    try {
      const result = await ecommerce.updatePromotions(promotions);
      setPromotions(result.promotions || []);
      setSavedPromotions(JSON.stringify(result.promotions || []));
      onFeedbackRef.current(tRef.current('shipping_promos.promotions_saved'), 'success');
      ecommerce.getPromotionStats()
        .then((promoStats) => { if (mountedRef.current) setStats(promoStats); })
        .catch(() => null);
    } catch (error: any) {
      onFeedbackRef.current(error?.message || tRef.current('shipping_promos.save_error'), 'error');
    } finally {
      setSaving(null);
    }
  }

  const field = (label: string, value: string, onChange: (next: string) => void, placeholder?: string) => (
    <View style={{ marginBottom: 8 }}>
      <Text style={styles.settingDesc}>{label}</Text>
      <TextInput
        style={[styles.input, { marginBottom: 0 }]}
        value={value}
        editable={canEdit}
        placeholder={placeholder}
        placeholderTextColor={colors.textMuted}
        accessibilityLabel={label}
        onChangeText={onChange}
      />
    </View>
  );
  const numField = (label: string, value: number | null, onChange: (next: number | null) => void) => (
    <View style={{ marginBottom: 8 }}>
      <Text style={styles.settingDesc}>{label}</Text>
      <TextInput
        style={[styles.input, { marginBottom: 0 }]}
        value={numberToText(value)}
        editable={canEdit}
        keyboardType="decimal-pad"
        placeholderTextColor={colors.textMuted}
        accessibilityLabel={label}
        onChangeText={(text) => onChange(numberOrNull(text))}
      />
    </View>
  );
  const toggle = (label: string, value: boolean, onChange: (next: boolean) => void) => (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
      <Text style={[styles.settingLabel, { flex: 1 }]}>{label}</Text>
      <Switch value={value} disabled={!canEdit} onValueChange={onChange} accessibilityLabel={label} />
    </View>
  );
  const choice = <T extends string,>(label: string, value: T, options: { value: T; label: string }[], onChange: (next: T) => void) => (
    <View style={{ marginBottom: 8 }}>
      <Text style={styles.settingDesc}>{label}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {options.map((option) => (
          <TouchableOpacity
            key={option.value}
            disabled={!canEdit}
            onPress={() => onChange(option.value)}
            style={[styles.chip, { minHeight: 44, justifyContent: 'center' }, value === option.value && { borderColor: colors.primary, backgroundColor: colors.primary + '20' }]}
          >
            <Text style={[styles.chipText, value === option.value && { color: colors.primary }]}>{option.label}</Text>
          </TouchableOpacity>
        ))}
      </View>
    </View>
  );
  const section = (id: string, title: string, summary: string, children: React.ReactNode) => {
    if (onlySection !== 'all') {
      return <View style={{ gap: 8 }}>{children}</View>;
    }
    return (
      <View style={{ borderWidth: 1, borderColor: colors.border, borderRadius: 12, marginBottom: 12, overflow: 'hidden' }}>
        <TouchableOpacity
          onPress={() => setOpen(open === id ? null : id)}
          style={{ padding: 12, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}
          accessibilityLabel={title}
        >
          <Text style={[styles.settingLabel, { flex: 1 }]}>{title}</Text>
          <Text style={styles.settingDesc}>{summary}</Text>
        </TouchableOpacity>
        {open === id && <View style={{ padding: 12, borderTopWidth: 1, borderTopColor: colors.border }}>{children}</View>}
      </View>
    );
  };
  const addButton = (label: string, onPress: () => void) => (
    <TouchableOpacity disabled={!canEdit} onPress={onPress} style={{ paddingVertical: 8 }}>
      <Text style={{ color: colors.primary, fontWeight: '700' }}>+ {label}</Text>
    </TouchableOpacity>
  );
  const removeButton = (label: string, onPress: () => void) => (
    <TouchableOpacity disabled={!canEdit} onPress={onPress} accessibilityLabel={label} style={{ paddingVertical: 8 }}>
      <Text style={{ color: '#DC2626', fontWeight: '700' }}>{label}</Text>
    </TouchableOpacity>
  );
  const saveButton = (label: string, busy: boolean, onPress: () => void) => (
    <TouchableOpacity
      disabled={!canEdit || busy}
      onPress={onPress}
      style={{ backgroundColor: colors.primary, borderRadius: 12, padding: 14, alignItems: 'center', opacity: !canEdit || busy ? 0.4 : 1 }}
    >
      <Text style={{ color: '#FFFFFF', fontWeight: '800' }}>{busy ? t('shipping_promos.saving') : label}</Text>
    </TouchableOpacity>
  );

  if (loading) {
    return (
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 12 }}>
        <ActivityIndicator />
        <Text style={styles.settingDesc}>{t('shipping_promos.loading')}</Text>
      </View>
    );
  }

  if (loadError) {
    return (
      <View style={{ gap: 8, paddingVertical: 12 }}>
        <Text style={styles.settingDesc}>{t('shipping_promos.load_error')}</Text>
        <TouchableOpacity accessibilityRole="button" onPress={() => void load()} style={{ paddingVertical: 8 }}>
          <Text style={{ color: colors.primary, fontWeight: '800' }}>Réessayer</Text>
        </TouchableOpacity>
      </View>
    );
  }

  return (
    <View>
      {onlySection !== 'promotions' && section(
        'shipping',
        t('shipping_promos.shipping_title'),
        settings.enabled
          ? t('shipping_promos.shipping_summary_on', { zones: settings.zones.length, rates: settings.rates.length })
          : t('shipping_promos.off'),
        <>
          {toggle(t('shipping_promos.shipping_enabled'), settings.enabled, (enabled) => setSettings({ ...settings, enabled }))}
          <Text style={[styles.settingDesc, { marginBottom: 12 }]}>{t('shipping_promos.shipping_help')}</Text>
          {settings.zones.map((zone, zoneIndex) => {
            const patchZone = (changes: Partial<typeof zone>) => setSettings({
              ...settings,
              zones: settings.zones.map((item, index) => index === zoneIndex ? { ...item, ...changes } : item),
            });
            return (
              <View key={zone.id} style={{ borderWidth: 1, borderColor: colors.border, borderRadius: 12, padding: 12, marginBottom: 12 }}>
                {field(t('shipping_promos.zone_name'), zone.name, (name) => patchZone({ name }))}
                {field(t('shipping_promos.countries'), listToText(zone.countries), (value) => patchZone({ countries: textToList(value).map((code) => code.toUpperCase()) }), 'FR, SN')}
                {field(t('shipping_promos.regions'), listToText(zone.regions), (value) => patchZone({ regions: textToList(value) }))}
                {field(t('shipping_promos.cities'), listToText(zone.cities), (value) => patchZone({ cities: textToList(value) }), 'Dakar, Paris')}
                {field(t('shipping_promos.postal_prefixes'), listToText(zone.postal_prefixes), (value) => patchZone({ postal_prefixes: textToList(value) }), '75, 69')}
                {settings.rates.filter((rate) => rate.zone_id === zone.id).map((rate) => {
                  const patch = (changes: Partial<typeof rate>) => setSettings({
                    ...settings,
                    rates: settings.rates.map((item) => item.id === rate.id ? { ...item, ...changes } : item),
                  });
                  return (
                    <View key={rate.id} style={{ borderWidth: 1, borderColor: colors.border, borderRadius: 12, padding: 12, marginBottom: 12 }}>
                      {field(t('shipping_promos.rate_name'), rate.name, (name) => patch({ name }))}
                      {choice(t('shipping_promos.rate_kind'), rate.kind, [
                        { value: 'flat', label: t('shipping_promos.kind_flat') },
                        { value: 'weight', label: t('shipping_promos.kind_weight') },
                        { value: 'cart', label: t('shipping_promos.kind_cart') },
                      ], (kind) => patch({ kind }))}
                      {numField(t('shipping_promos.price'), rate.price, (price) => patch({ price }))}
                      {numField(t('shipping_promos.free_over'), rate.free_over, (free_over) => patch({ free_over }))}
                      {rate.kind === 'weight' && (
                        <>
                          {numField(t('shipping_promos.min_weight'), rate.min_weight_kg, (min_weight_kg) => patch({ min_weight_kg }))}
                          {numField(t('shipping_promos.max_weight'), rate.max_weight_kg, (max_weight_kg) => patch({ max_weight_kg }))}
                        </>
                      )}
                      {rate.kind === 'cart' && (
                        <>
                          {numField(t('shipping_promos.min_cart'), rate.min_cart, (min_cart) => patch({ min_cart }))}
                          {numField(t('shipping_promos.max_cart'), rate.max_cart, (max_cart) => patch({ max_cart }))}
                        </>
                      )}
                      {field(t('shipping_promos.estimate'), rate.estimate || '', (estimate) => patch({ estimate }))}
                      {toggle(t('shipping_promos.rate_enabled'), rate.enabled, (enabled) => patch({ enabled }))}
                      {removeButton(t('shipping_promos.remove_rate'), () => setSettings({ ...settings, rates: settings.rates.filter((item) => item.id !== rate.id) }))}
                    </View>
                  );
                })}
                {addButton(t('shipping_promos.add_rate'), () => setSettings({ ...settings, rates: [...settings.rates, newRate(zone.id)] }))}
                {removeButton(t('shipping_promos.remove_zone'), () => setSettings({
                  ...settings,
                  zones: settings.zones.filter((_, index) => index !== zoneIndex),
                  rates: settings.rates.filter((rate) => rate.zone_id !== zone.id),
                }))}
              </View>
            );
          })}
          {addButton(t('shipping_promos.add_zone'), () => setSettings({ ...settings, zones: [...settings.zones, newZone()] }))}

          <View style={{ borderWidth: 1, borderColor: colors.border, borderRadius: 12, padding: 12, marginBottom: 12 }}>
            {toggle(t('shipping_promos.pickup'), settings.pickup.enabled, (enabled) => setSettings({ ...settings, pickup: { ...settings.pickup, enabled } }))}
            {settings.pickup.enabled && (
              <>
                {field(t('shipping_promos.display_name'), settings.pickup.name, (name) => setSettings({ ...settings, pickup: { ...settings.pickup, name } }))}
                {numField(t('shipping_promos.fee'), settings.pickup.fee, (fee) => setSettings({ ...settings, pickup: { ...settings.pickup, fee } }))}
                {field(t('shipping_promos.address'), settings.pickup.address, (address) => setSettings({ ...settings, pickup: { ...settings.pickup, address } }))}
                {field(t('shipping_promos.instructions'), settings.pickup.instructions, (instructions) => setSettings({ ...settings, pickup: { ...settings.pickup, instructions } }))}
              </>
            )}
          </View>

          <View style={{ borderWidth: 1, borderColor: colors.border, borderRadius: 12, padding: 12, marginBottom: 12 }}>
            {toggle(t('shipping_promos.local'), settings.local.enabled, (enabled) => setSettings({ ...settings, local: { ...settings.local, enabled } }))}
            {settings.local.enabled && (
              <>
                {field(t('shipping_promos.display_name'), settings.local.name, (name) => setSettings({ ...settings, local: { ...settings.local, name } }))}
                {numField(t('shipping_promos.price'), settings.local.fee, (fee) => setSettings({ ...settings, local: { ...settings.local, fee } }))}
                {field(t('shipping_promos.cities'), listToText(settings.local.cities), (value) => setSettings({ ...settings, local: { ...settings.local, cities: textToList(value) } }))}
                {field(t('shipping_promos.postal_prefixes'), listToText(settings.local.postal_prefixes), (value) => setSettings({ ...settings, local: { ...settings.local, postal_prefixes: textToList(value) } }))}
                {numField(t('shipping_promos.free_over'), settings.local.free_over, (free_over) => setSettings({ ...settings, local: { ...settings.local, free_over } }))}
                {numField(t('shipping_promos.min_cart'), settings.local.min_cart, (min_cart) => setSettings({ ...settings, local: { ...settings.local, min_cart } }))}
              </>
            )}
          </View>
          {JSON.stringify(settings) !== savedSettings ? saveButton(t('shipping_promos.save_shipping'), saving === 'shipping', () => void saveShipping()) : <Text style={styles.settingDesc}>Aucune modification à enregistrer.</Text>}
        </>,
      )}

      {onlySection !== 'shipping' && section(
        'promotions',
        t('shipping_promos.promotions_title'),
        promotions.length ? t('shipping_promos.promotions_summary', { count: promotions.length }) : t('shipping_promos.none'),
        <>
          <Text style={[styles.settingDesc, { marginBottom: 12 }]}>{t('shipping_promos.promotions_help')}</Text>
          {promotions.map((promo, promoIndex) => {
            const patch = (changes: Partial<Promotion>) => setPromotions(
              promotions.map((item, index) => index === promoIndex ? { ...item, ...changes } : item),
            );
            return (
              <View key={promo.id} style={{ borderWidth: 1, borderColor: colors.border, borderRadius: 12, padding: 12, marginBottom: 12 }}>
                {field(t('shipping_promos.promo_title'), promo.title, (title) => patch({ title }))}
                {choice(t('shipping_promos.promo_kind'), promo.kind, [
                  { value: 'percent', label: t('shipping_promos.promo_percent') },
                  { value: 'fixed', label: t('shipping_promos.promo_fixed') },
                  { value: 'free_shipping', label: t('shipping_promos.promo_free_shipping') },
                ], (kind) => patch({ kind }))}
                {promo.kind !== 'free_shipping' && numField(
                  promo.kind === 'percent' ? t('shipping_promos.percent') : t('shipping_promos.amount'),
                  promo.value, (value) => patch({ value }),
                )}
                {toggle(t('shipping_promos.automatic'), promo.automatic, (automatic) => patch({ automatic, code: automatic ? null : promo.code || '' }))}
                {!promo.automatic && field(t('shipping_promos.code'), promo.code || '', (code) => patch({ code: code.toUpperCase() }))}
                {field('Commence le (vide = tout de suite)', isoToDay(promo.starts_at), (day) => patch({ starts_at: dayToIso(day, false) }), 'JJ/MM/AAAA')}
                {field('Se termine le (vide = sans fin)', isoToDay(promo.ends_at), (day) => patch({ ends_at: dayToIso(day, true) }), 'JJ/MM/AAAA')}
                {numField(t('shipping_promos.min_subtotal'), promo.min_subtotal, (min_subtotal) => patch({ min_subtotal }))}
                {numField(t('shipping_promos.min_quantity'), promo.min_quantity, (min_quantity) => patch({ min_quantity }))}
                {numField(t('shipping_promos.usage_limit_total'), promo.usage_limit_total, (usage_limit_total) => patch({ usage_limit_total }))}
                {numField(t('shipping_promos.usage_limit_customer'), promo.usage_limit_per_customer, (usage_limit_per_customer) => patch({ usage_limit_per_customer }))}
                <Text style={styles.settingDesc}>Produits concernés (aucun coché = toute la boutique)</Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 8 }}>
                  {catalogProducts.map((item) => {
                    const checked = promo.product_ids.includes(item.product_id);
                    return (
                      <TouchableOpacity key={item.product_id} disabled={!canEdit}
                        onPress={() => patch({ product_ids: checked ? promo.product_ids.filter((id) => id !== item.product_id) : [...promo.product_ids, item.product_id] })}
                        style={[styles.chip, { minHeight: 44, justifyContent: 'center' }, checked && { borderColor: colors.primary, backgroundColor: colors.primary + '20' }]}>
                        <Text style={[styles.chipText, checked && { color: colors.primary }]}>{checked ? '✓ ' : ''}{item.name}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
                <Text style={styles.settingDesc}>Catégories concernées (aucune cochée = toute la boutique)</Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 8 }}>
                  {catalogCategories.map((item) => {
                    const checked = promo.category_ids.includes(item.category_id);
                    return (
                      <TouchableOpacity key={item.category_id} disabled={!canEdit}
                        onPress={() => patch({ category_ids: checked ? promo.category_ids.filter((id) => id !== item.category_id) : [...promo.category_ids, item.category_id] })}
                        style={[styles.chip, { minHeight: 44, justifyContent: 'center' }, checked && { borderColor: colors.primary, backgroundColor: colors.primary + '20' }]}>
                        <Text style={[styles.chipText, checked && { color: colors.primary }]}>{checked ? '✓ ' : ''}{item.name}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
                <Text style={[styles.settingDesc, { marginBottom: 8 }]}>
                  {promo.kind === 'free_shipping' ? 'Livraison offerte'
                    : promo.kind === 'percent' ? `-${promo.value ?? '?'} %`
                    : `-${promo.value ?? '?'} sur la commande`}
                  {promo.automatic ? ', appliquée automatiquement' : promo.code ? `, avec le code ${promo.code}` : ', code à créer'}
                  {promo.product_ids.length || promo.category_ids.length ? ', sur la sélection cochée' : ', sur toute la boutique'}
                  {promo.ends_at ? `, jusqu'au ${isoToDay(promo.ends_at)}` : ''}.
                </Text>
                {toggle(t('shipping_promos.combinable'), promo.combinable, (combinable) => patch({ combinable }))}
                {toggle(t('shipping_promos.rate_enabled'), promo.enabled, (enabled) => patch({ enabled }))}
                {promo.usage_count != null && (
                  <Text style={styles.settingDesc}>{t('shipping_promos.usage_count', { count: promo.usage_count })}</Text>
                )}
                {removeButton(t('shipping_promos.remove_promotion'), () => setPromotions(promotions.filter((_, index) => index !== promoIndex)))}
              </View>
            );
          })}
          {addButton(t('shipping_promos.add_promotion'), () => setPromotions([...promotions, newPromotion()]))}
          {JSON.stringify(promotions) !== savedPromotions ? saveButton(t('shipping_promos.save_promotions'), saving === 'promotions', () => void savePromotions()) : <Text style={styles.settingDesc}>Aucune modification à enregistrer.</Text>}
          {stats && (
            <View style={{ marginTop: 12 }}>
              <Text style={styles.settingLabel}>{t('shipping_promos.stats_title')}</Text>
              <Text style={styles.settingDesc}>
                {t('shipping_promos.stats_line', {
                  orders: stats.orders,
                  promoOrders: stats.promo_orders,
                  discount: stats.discount_total,
                  average: stats.average_cart ?? '—',
                  averagePromo: stats.average_cart_with_promo ?? '—',
                })}
              </Text>
              {stats.promotions.map((row) => (
                <Text key={row.promotion_id || row.title} style={styles.settingDesc}>
                  {row.title}{row.code ? ` (${row.code})` : ''} : {row.usage_count} · -{row.discount_total}
                </Text>
              ))}
              {stats.delivery_modes.map((row) => (
                <Text key={row.mode} style={styles.settingDesc}>{row.mode} : {row.orders}</Text>
              ))}
            </View>
          )}
        </>,
      )}
    </View>
  );
}
