import React, { useEffect, useRef, useState } from 'react';
import { Alert, Image, Linking, ScrollView, Switch, Text, TextInput, TouchableOpacity, View, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../contexts/ThemeContext';
import { BorderRadius, FontSize, Spacing } from '../constants/theme';
import { ecommerce } from '../services/api';
import EcommerceMediaPicker from './EcommerceMediaPicker';
import {
  THEME_COLOR_SWATCHES,
  activeThemePreset,
  brandContrastWarning,
  createAppearanceController,
  describeAppearanceStatus,
  describeThemeChange,
  groupThemeFields,
  nextOpenStudioCategory,
  normalizeHexColor,
  STUDIO_RECOMMENDED,
  studioCatalog,
  studioHighlights,
  studioThumbnail,
  type StudioTab,
  type AppearanceView,
  type ThemeField,
  type ThemeMediaItem,
  type ThemeModelSummary,
} from '../utils/ecommerceAppearance';
import { useTranslation } from 'react-i18next';

type Props = {
  // Styles de l'écran Paramètres, pour garder la même apparence que les autres réglages du site.
  styles: Record<string, any>;
  onPublished?: () => void;
};

const INITIAL_VIEW: AppearanceView = { status: 'loading', state: null, base: {}, values: {}, busy: null, error: null, conflict: false, notice: null };

export default function EcommerceAppearanceEditor({ styles, onPublished }: Props) {
  const { t } = useTranslation();
  const { colors, isDark } = useTheme();
  const { width: windowWidth } = useWindowDimensions();
  const isWide = windowWidth >= 600;
  const [view, setView] = useState<AppearanceView>(INITIAL_VIEW);
  const controller = useRef<ReturnType<typeof createAppearanceController> | null>(null);
  const [pickerField, setPickerField] = useState<ThemeField | null>(null);
  // Images importées pendant la session, affichées avant même l'enregistrement du brouillon.
  const [mediaCache, setMediaCache] = useState<Record<string, ThemeMediaItem>>({});
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({});
  const [modelQuery, setModelQuery] = useState('');
  const [studioTab, setStudioTab] = useState<StudioTab>('premium');
  const [selectedModelId, setSelectedModelId] = useState<string | null>(null);
  // Accordéon exclusif : seul « Pour votre commerce » est déplié à l'ouverture.
  const [openCategory, setOpenCategory] = useState<string | null>(STUDIO_RECOMMENDED);
  // Saisie en cours d'une couleur personnalisée, appliquée dès qu'elle forme un code valide.
  const [hexDrafts, setHexDrafts] = useState<Record<string, string>>({});
  const publishedRef = useRef(onPublished);
  publishedRef.current = onPublished;

  useEffect(() => {
    const current = createAppearanceController(ecommerce, setView);
    controller.current = current;
    void current.load();
    return () => {
      controller.current = null;
      current.dispose();
    };
  }, []);

  const state = view.state;
  const capabilities = state?.capabilities;
  const canEdit = !!capabilities && (capabilities.guided_edit || capabilities.structure_edit);
  const dirty = controller.current?.isDirty() || false;
  const hasDraft = !!state?.draft;
  const busy = view.busy !== null;
  // Contrastes AA dans les deux thèmes, comme pour la proposition de première configuration.
  const actionBackground = isDark ? colors.primary : colors.primaryDark;
  const actionText = isDark ? '#0F172A' : '#FFFFFF';
  const errorText = isDark ? '#FCA5A5' : colors.danger;
  const groups = state ? groupThemeFields(state.fields) : [];
  const contrastWarning = state ? brandContrastWarning(view.values) : null;
  const presets = state?.presets || [];
  const activePreset = state ? activeThemePreset(state.fields, view.values, presets) : null;

  // Résumé lisible d'un style prêt à l'emploi, à partir des libellés du registre.
  function describePreset(settings: Record<string, string>) {
    return Object.entries(settings)
      .map(([key, value]) => state?.fields.find((field) => field.scope === 'global' && field.key === key)?.options?.find((option) => option.value === value)?.label)
      .filter(Boolean)
      .join(' · ');
  }

  async function openUrl(url: string | null | undefined) {
    if (!url) return;
    try {
      await Linking.openURL(url);
    } catch {
      Alert.alert(t('ecommerce_appearance.apercu_prive'), t('ecommerce_appearance.impossible_d_ouvrir_l_apercu_pour'));
    }
  }

  function confirmPublish() {
    const changes = controller.current?.pendingChanges() || [];
    const modelChange = state && state.draft && state.draft.document.model_id !== state.published.model_id
      ? t('ecommerce_appearance.new_model', { name: state.model.name }) + '\n' : '';
    const details = changes.length ? changes.slice(0, 12).map(describeThemeChange).join('\n') : t('ecommerce_appearance.le_brouillon_enregistre_sera_publie');
    const more = changes.length > 12 ? `\n… et ${changes.length - 12} autre${changes.length - 12 > 1 ? 's' : ''} modification${changes.length - 12 > 1 ? 's' : ''}.` : '';
    const disabledNote = state?.site_enabled ? '' : t('ecommerce_appearance.le_site_est_desactive_la_publication');
    Alert.alert(t('ecommerce_appearance.publier_ces_changements'), `${modelChange}${details}${more}${disabledNote}`, [
      { text: t('ecommerce_appearance.annuler'), style: 'cancel' },
      {
        text: t('ecommerce_appearance.publier'),
        onPress: () => {
          void controller.current?.publish().then((published) => {
            if (published) publishedRef.current?.();
          });
        },
      },
    ]);
  }

  function confirmDiscard() {
    Alert.alert(
      hasDraft ? t('ecommerce_appearance.abandonner_le_brouillon') : t('ecommerce_appearance.annuler_les_modifications'),
      t('ecommerce_appearance.le_site_public_ne_changera_pas'),
      [
        { text: t('ecommerce_appearance.garder'), style: 'cancel' },
        { text: hasDraft ? 'Abandonner' : t('ecommerce_appearance.annuler_les_modifications_2'), style: 'destructive', onPress: () => { void controller.current?.discard(); } },
      ],
    );
  }

  function confirmModel(model: ThemeModelSummary) {
    const replaceNote = hasDraft || dirty ? t('ecommerce_appearance.le_brouillon_en_cours_et_vos') : '';
    Alert.alert(
      t('ecommerce_appearance.choose_model_title', { name: model.name }),
      t('ecommerce_appearance.choose_model_message') + replaceNote,
      [
        { text: t('ecommerce_appearance.annuler'), style: 'cancel' },
        { text: t('ecommerce_appearance.choisir'), onPress: () => { void controller.current?.changeModel(model.id); } },
      ],
    );
  }

  function renderField(field: ThemeField) {
    const value = view.values[field.id] || '';
    const disabled = !canEdit || busy;
    const setValue = (next: string) => controller.current?.setValue(field.id, next);
    if (field.type === 'media_id') {
      const item = value ? mediaCache[value] || state?.media?.[value] : null;
      return (
        <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: Spacing.sm }}>
          <View style={{ width: 64, height: 64, borderRadius: BorderRadius.md, borderWidth: 1, borderColor: colors.divider, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', backgroundColor: colors.card }}>
            {item?.thumbnail_url ? (
              <Image source={{ uri: item.thumbnail_url }} style={{ width: 64, height: 64 }} resizeMode="cover" accessibilityLabel={item.alt || field.label} />
            ) : (
              <Ionicons name="image-outline" size={24} color={colors.textMuted} accessibilityLabel={value ? 'Image indisponible' : t('ecommerce_appearance.aucune_image')} />
            )}
          </View>
          {canEdit && (
            <TouchableOpacity accessibilityRole="button" accessibilityState={{ disabled }} disabled={disabled} onPress={() => setPickerField(field)} style={[styles.outlineButton, { minHeight: 44 }, disabled && { opacity: 0.5 }]}>
              <Ionicons name="images-outline" size={18} color={colors.primary} />
              <Text style={styles.outlineButtonText}>{value ? "Changer l'image" : t('ecommerce_appearance.choisir_une_image')}</Text>
            </TouchableOpacity>
          )}
          {canEdit && !!value && (
            <TouchableOpacity accessibilityRole="button" accessibilityState={{ disabled }} disabled={disabled} onPress={() => setValue('')} style={[styles.outlineButton, { minHeight: 44 }, disabled && { opacity: 0.5 }]}>
              <Text style={styles.outlineButtonText}>{t('ecommerce_appearance.retirer')}</Text>
            </TouchableOpacity>
          )}
        </View>
      );
    }
    if (field.type === 'color' || field.type === 'enum') {
      const options = field.type === 'color' ? THEME_COLOR_SWATCHES.map((swatch) => ({ value: swatch.value, label: swatch.label })) : field.options || [];
      const current = field.type === 'color' ? value.toUpperCase() : value;
      const custom = field.type === 'color' && !!current && !options.some((option) => option.value === current);
      return (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm }} accessibilityRole="radiogroup" accessibilityLabel={field.label}>
          {options.map((option) => {
            const active = current === option.value;
            return (
              <TouchableOpacity
                key={option.value}
                accessibilityRole="radio"
                accessibilityState={{ checked: active, disabled }}
                disabled={disabled}
                onPress={() => setValue(option.value)}
                style={[styles.chip, { flexDirection: 'row', alignItems: 'center', marginRight: 0, minHeight: 44 }, active && { backgroundColor: colors.primary + '20', borderColor: colors.primary }]}
              >
                {field.type === 'color' && <View style={{ width: 16, height: 16, borderRadius: 8, backgroundColor: option.value, marginRight: 6 }} />}
                <Text style={[styles.chipText, active && { color: colors.primary }]}>{option.label}</Text>
              </TouchableOpacity>
            );
          })}
          {custom && (
            <View style={[styles.chip, { flexDirection: 'row', alignItems: 'center', marginRight: 0, minHeight: 44, borderColor: colors.primary }]}>
              <View style={{ width: 16, height: 16, borderRadius: 8, backgroundColor: current, marginRight: 6 }} />
              <Text style={styles.chipText}>{t('ecommerce_appearance.couleur_actuelle')} {current}</Text>
            </View>
          )}
          {field.type === 'color' && canEdit && (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, width: '100%' }}>
              <View style={{ width: 28, height: 28, borderRadius: 14, borderWidth: 1, borderColor: colors.divider, backgroundColor: normalizeHexColor(hexDrafts[field.id] ?? current) || 'transparent' }} />
              <TextInput
                style={[styles.input, { flex: 1, marginBottom: 0 }, disabled && { opacity: 0.6 }]}
                value={hexDrafts[field.id] ?? current}
                editable={!disabled}
                autoCapitalize="characters"
                autoCorrect={false}
                maxLength={7}
                placeholder={t('ecommerce_appearance.couleur_personnalisee_par_exemple_0e7490')}
                placeholderTextColor={colors.textMuted}
                accessibilityLabel={t('ecommerce_appearance.custom_color_label', { label: field.label })}
                onChangeText={(text) => {
                  setHexDrafts((drafts) => ({ ...drafts, [field.id]: text }));
                  const color = normalizeHexColor(text);
                  if (color) setValue(color);
                }}
                onEndEditing={() => setHexDrafts((drafts) => {
                  const next = { ...drafts };
                  delete next[field.id];
                  return next;
                })}
              />
            </View>
          )}
        </View>
      );
    }
    if (field.source === 'categories') {
      const categories = state?.categories || [];
      const missing = !!value && !categories.includes(value);
      if (!categories.length && !value) {
        return <Text style={styles.settingDesc}>{t('ecommerce_appearance.aucune_categorie_dans_votre_catalogue_pour')}</Text>;
      }
      return (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm }} accessibilityRole="radiogroup" accessibilityLabel={field.label}>
          {[...(missing ? [value] : []), ...categories].map((category) => {
            const active = value === category;
            return (
              <TouchableOpacity
                key={category}
                accessibilityRole="radio"
                accessibilityState={{ checked: active, disabled }}
                disabled={disabled}
                onPress={() => setValue(category)}
                style={[styles.chip, { marginRight: 0, minHeight: 44, justifyContent: 'center' }, active && { backgroundColor: colors.primary + '20', borderColor: colors.primary }]}
              >
                <Text style={[styles.chipText, active && { color: colors.primary }]}>{category}{missing && category === value ? ' (introuvable)' : ''}</Text>
              </TouchableOpacity>
            );
          })}
        </View>
      );
    }
    if (field.type === 'boolean') {
      const checked = value === 'true';
      return (
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Text style={styles.settingDesc}>{checked ? t('ecommerce_appearance.active') : t('ecommerce_appearance.desactive')}</Text>
          <Switch
            value={checked}
            disabled={disabled}
            onValueChange={(next) => setValue(next ? 'true' : 'false')}
            trackColor={{ false: colors.divider, true: colors.primary + '66' }}
            thumbColor={checked ? colors.primary : colors.textMuted}
            accessibilityLabel={field.label}
          />
        </View>
      );
    }
    if (field.type === 'integer') {
      const min = field.min ?? 0;
      const max = field.max ?? 99;
      const number = value ? Number(value) : min;
      const step = (delta: number) => setValue(String(Math.min(max, Math.max(min, number + delta))));
      return (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.md }}>
          <TouchableOpacity accessibilityRole="button" accessibilityLabel={`Diminuer : ${field.label}`} disabled={disabled || number <= min} onPress={() => step(-1)} style={[styles.outlineButton, { minHeight: 44, minWidth: 44 }, (disabled || number <= min) && { opacity: 0.4 }]}>
            <Ionicons name="remove" size={18} color={colors.primary} />
          </TouchableOpacity>
          <Text style={{ color: colors.text, fontSize: FontSize.md, fontWeight: '700', minWidth: 32, textAlign: 'center' }} accessibilityLiveRegion="polite">{number}</Text>
          <TouchableOpacity accessibilityRole="button" accessibilityLabel={`Augmenter : ${field.label}`} disabled={disabled || number >= max} onPress={() => step(1)} style={[styles.outlineButton, { minHeight: 44, minWidth: 44 }, (disabled || number >= max) && { opacity: 0.4 }]}>
            <Ionicons name="add" size={18} color={colors.primary} />
          </TouchableOpacity>
          <Text style={styles.settingDesc}>{t('ecommerce_appearance.range', { min, max })}</Text>
        </View>
      );
    }
    return (
      <TextInput
        style={[styles.input, field.multiline && styles.textArea, disabled && { opacity: 0.6 }]}
        value={value}
        editable={!disabled}
        maxLength={field.max_length}
        multiline={!!field.multiline}
        onChangeText={setValue}
        placeholder={field.label}
        placeholderTextColor={colors.textMuted}
        accessibilityLabel={field.label}
      />
    );
  }


  // Miniature = vrai aperçu du haut de la page du modèle : en-tête, hero
  // photo dans sa vraie mise en page, rayons et produits de démonstration
  // du métier, aux couleurs et à la typographie du style.
  function modelThumbnail(model: ThemeModelSummary, large = false) {
    const thumb = studioThumbnail(model);
    const demo = thumb.demo;
    const heading = demo?.heading || thumb.shortName;
    const pad = large ? 12 : 9;
    const headingSize = large ? (thumb.headingLarge ? 18 : 16) : (thumb.headingLarge ? 13 : 11);
    const small = large ? 10 : 7;
    const button = (
      <View style={{
        alignSelf: 'flex-start', borderRadius: thumb.radius,
        paddingHorizontal: large ? 10 : 8, paddingVertical: large ? 5 : 3,
        backgroundColor: thumb.buttonStyle === 'outline' ? 'transparent' : thumb.brand,
        borderWidth: thumb.buttonStyle === 'outline' ? 1.5 : 0, borderColor: thumb.brand,
        opacity: thumb.buttonStyle === 'soft' ? 0.92 : 1,
      }}>
        <Text style={{ color: thumb.buttonStyle === 'outline' ? thumb.brand : '#FFFFFF', fontSize: large ? 10 : 8, fontWeight: '800' }}>Découvrir</Text>
      </View>
    );
    const headingText = (color: string) => (
      <Text numberOfLines={2} style={{
        color, fontSize: headingSize, lineHeight: headingSize * 1.1, fontWeight: '900',
        textTransform: thumb.condensed ? 'uppercase' : 'none',
        fontFamily: thumb.editorial ? 'serif' : undefined,
        textAlign: thumb.heroCenter ? 'center' : 'left',
      }}>{heading}</Text>
    );
    const heroPhoto = demo?.hero_image
      ? <Image source={{ uri: demo.hero_image }} style={{ width: '100%', height: '100%' }} resizeMode="cover" />
      : <View style={{ width: '100%', height: '100%', backgroundColor: thumb.brand }} />;
    const productColumns = large ? Math.min(thumb.columns, isWide ? 4 : 3) : Math.min(thumb.columns, 3);
    return (
      <View style={[{ backgroundColor: thumb.background, borderRadius: thumb.radius, overflow: 'hidden' }, large ? { width: '100%', height: isWide ? 280 : 250 } : { aspectRatio: 4 / 5 }]}>
        {thumb.topBar && (
          <View style={{ paddingVertical: large ? 5 : 3, backgroundColor: thumb.topBar === 'marquee' ? thumb.brand : (thumb.dark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.05)') }}>
            <Text numberOfLines={1} style={{ textAlign: 'center', fontSize: small, fontWeight: '700', color: thumb.topBar === 'marquee' ? '#FFFFFF' : thumb.ink }}>
              {thumb.topBar === 'marquee' ? 'Commande en ligne · Retrait en boutique' : 'Paiement sécurisé · Retrait · Livraison'}
            </Text>
          </View>
        )}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: pad, paddingTop: large ? 10 : 7, justifyContent: thumb.headerCenter ? 'center' : 'flex-start' }}>
          <View style={{ width: large ? 14 : 12, height: large ? 14 : 12, borderRadius: 9, backgroundColor: thumb.brand }} />
          <Text numberOfLines={1} style={{ color: thumb.ink, fontSize: large ? 12 : 9, fontWeight: '900', flexShrink: 1 }}>{thumb.shortName}</Text>
          {!thumb.headerCenter && (
            <>
              <View style={{ flex: 1 }} />
              {large && <Text style={{ color: thumb.ink, opacity: 0.6, fontSize: small, fontWeight: '600' }}>Accueil</Text>}
              {large && <Text style={{ color: thumb.ink, opacity: 0.6, fontSize: small, fontWeight: '600' }}>Catalogue</Text>}
            </>
          )}
        </View>
        {thumb.heroLayout === 'overlay' && (
          <View style={{ flex: 1.6, minHeight: 0, overflow: 'hidden', marginTop: 7 }}>
            <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}>{heroPhoto}</View>
            <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.48)' }} />
            <View style={{ flex: 1, justifyContent: 'flex-end', padding: pad, gap: 4, alignItems: thumb.heroCenter ? 'center' : 'flex-start' }}>
              {headingText('#FFFFFF')}
              {button}
            </View>
          </View>
        )}
        {thumb.heroLayout === 'split' && (
          <View style={{ flex: 1.6, minHeight: 0, overflow: 'hidden', flexDirection: 'row', gap: 8, paddingHorizontal: pad, paddingTop: 6 }}>
            <View style={{ flex: 1, minHeight: 0, justifyContent: 'center', gap: 4, alignItems: thumb.heroCenter ? 'center' : 'flex-start' }}>
              {headingText(thumb.ink)}
              {large && !!demo?.subheading && (
                <Text numberOfLines={2} style={{ color: thumb.ink, opacity: 0.7, fontSize: large ? 10.5 : 8, fontWeight: '500', textAlign: thumb.heroCenter ? 'center' : 'left' }}>{demo.subheading}</Text>
              )}
              {button}
            </View>
            <View style={{ flex: 1, minHeight: 0, borderRadius: thumb.radius, overflow: 'hidden' }}>{heroPhoto}</View>
          </View>
        )}
        {thumb.heroLayout === 'text' && (
          <View style={{ flex: 1.1, minHeight: 0, overflow: 'hidden', paddingHorizontal: pad, paddingTop: 6, gap: 4, alignItems: thumb.heroCenter ? 'center' : 'flex-start' }}>
            {headingText(thumb.ink)}
            {large && !!demo?.subheading && (
              <Text numberOfLines={2} style={{ color: thumb.ink, opacity: 0.7, fontSize: large ? 10.5 : 8, fontWeight: '500', textAlign: thumb.heroCenter ? 'center' : 'left' }}>{demo.subheading}</Text>
            )}
            {thumb.showSearch && (
              <View style={{ alignSelf: 'stretch', borderWidth: 1, borderColor: thumb.dark ? 'rgba(255,255,255,0.25)' : 'rgba(0,0,0,0.15)', borderRadius: thumb.radius, paddingHorizontal: 8, paddingVertical: large ? 5 : 4 }}>
                <Text numberOfLines={1} style={{ color: thumb.ink, opacity: 0.75, fontSize: large ? 10.5 : 8, fontWeight: '500' }}>Rechercher un produit…</Text>
              </View>
            )}
            {button}
          </View>
        )}
        {!!demo && !!thumb.categoryStyle && (
          <View style={{ flexDirection: 'row', gap: 5, paddingHorizontal: pad, paddingTop: 7, overflow: 'hidden' }}>
            {(demo.categories || []).slice(0, large ? (isWide ? 4 : 3) : 3).map((category) => (
              <View key={category} style={thumb.categoryStyle === 'chips'
                ? { borderWidth: 1, borderColor: thumb.brand, borderRadius: 999, paddingHorizontal: large ? 8 : 7, paddingVertical: large ? 4 : 3 }
                : { flex: 1, borderRadius: thumb.radius, backgroundColor: thumb.dark ? 'rgba(255,255,255,0.1)' : `${thumb.secondary}2E`, paddingHorizontal: 4, paddingVertical: large ? 5 : 4, alignItems: 'center' }}>
                <Text numberOfLines={1} style={{ fontSize: small, fontWeight: '700', color: thumb.categoryStyle === 'chips' ? thumb.brand : thumb.ink }}>{category}</Text>
              </View>
            ))}
          </View>
        )}
        {!!demo?.products?.length && (
          <View style={{ flex: 1, minHeight: 0, flexDirection: 'row', gap: 6, paddingHorizontal: pad, paddingTop: 7, paddingBottom: large ? 10 : 8, overflow: 'hidden' }}>
            {demo.products.slice(0, productColumns).map((product) => (
              <View key={product.name} style={{ flex: 1, minWidth: 0 }}>
                <View style={{ borderRadius: thumb.radius, overflow: 'hidden', aspectRatio: thumb.cardRatio === 'portrait' ? 3 / 4 : thumb.cardRatio === 'landscape' ? 4 / 3 : 1, maxHeight: large ? 64 : 48 }}>
                  {product.image
                    ? <Image source={{ uri: product.image }} style={{ width: '100%', height: '100%' }} resizeMode="cover" />
                    : <View style={{ width: '100%', height: '100%', backgroundColor: thumb.secondary, opacity: 0.5 }} />}
                </View>
                <Text numberOfLines={1} style={{ marginTop: 3, color: thumb.ink, fontSize: large ? 10 : 7, fontWeight: '700' }}>{product.name}</Text>
              </View>
            ))}
          </View>
        )}
      </View>
    );
  }

  function modelBadge(model: ThemeModelSummary) {
    const locked = model.locked === true || model.can_choose === false;
    if (model.id === currentModel) return t('ecommerce_appearance.modele_en_cours', { defaultValue: 'Modèle en cours' });
    if (model.tier !== 'premium') return t('ecommerce_appearance.inclus');
    if (locked && model.enterprise_only) return 'Enterprise';
    return locked && model.coming_soon
      ? t('ecommerce_appearance.bientot_disponible', { defaultValue: 'Bientôt disponible' })
      : t('ecommerce_appearance.premium', { defaultValue: 'Premium' });
  }

  function modelCard(model: ThemeModelSummary) {
    const current = model.id === currentModel;
    const locked = model.locked === true || model.can_choose === false;
    const selected = selectedModelId === model.id;
    return (
      <TouchableOpacity
        key={model.id}
        accessibilityRole="button"
        accessibilityState={{ selected }}
        accessibilityLabel={`${model.name} · ${modelBadge(model)}`}
        onPress={() => setSelectedModelId(selected ? null : model.id)}
        style={{ width: 210, borderWidth: selected || current ? 2 : 1, borderColor: selected || current ? colors.primary : colors.divider, borderRadius: BorderRadius.md, padding: 6, gap: 6 }}
      >
        {modelThumbnail(model)}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
          <Text numberOfLines={1} style={{ flex: 1, color: colors.text, fontSize: FontSize.sm, fontWeight: '800' }}>{model.name}</Text>
          {locked && <Ionicons name="lock-closed" size={13} color={colors.textMuted} />}
        </View>
        <Text style={{ color: current ? colors.primary : colors.textMuted, fontSize: FontSize.xs, fontWeight: '700' }}>{modelBadge(model)}</Text>
      </TouchableOpacity>
    );
  }

  function modelGrid(models: ThemeModelSummary[]) {
    // Une seule rangée défilante : la galerie reste courte, un métier à la fois.
    return (
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: Spacing.sm, paddingVertical: 2 }}>
        {models.map(modelCard)}
      </ScrollView>
    );
  }

  function modelDetail(model: ThemeModelSummary) {
    const current = model.id === currentModel;
    const locked = model.locked === true || model.can_choose === false;
    const header = (
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.sm }}>
        <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
          <Text style={{ color: colors.text, fontSize: FontSize.lg, fontWeight: '900' }}>{model.name}</Text>
          <View style={{ alignSelf: 'flex-start', paddingHorizontal: 8, paddingVertical: 3, borderRadius: BorderRadius.full, backgroundColor: current ? colors.primary + '1A' : colors.divider + '66' }}>
            <Text style={{ color: current ? colors.primary : colors.textSecondary, fontSize: FontSize.xs, fontWeight: '800' }}>{modelBadge(model)}</Text>
          </View>
        </View>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel={t('ecommerce_appearance.fermer', { defaultValue: 'Fermer' })} onPress={() => setSelectedModelId(null)} style={{ minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center', marginTop: -8, marginRight: -8 }}>
          <Ionicons name="close" size={20} color={colors.textMuted} />
        </TouchableOpacity>
      </View>
    );
    const highlights = (
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
        {studioHighlights(model).map((highlight) => (
          <View key={highlight} style={[styles.chip, { marginRight: 0, paddingHorizontal: 10, paddingVertical: 6, minHeight: 30, justifyContent: 'center' }]}>
            <Text style={[styles.chipText, { fontSize: FontSize.xs }]}>{highlight}</Text>
          </View>
        ))}
        <View style={[styles.chip, { marginRight: 0, paddingHorizontal: 10, paddingVertical: 6, minHeight: 30, justifyContent: 'center' }]}>
          <Text style={[styles.chipText, { fontSize: FontSize.xs }]}>{t('ecommerce_appearance.couleurs_libres', { defaultValue: 'Couleurs libres : gardez les vôtres' })}</Text>
        </View>
      </View>
    );
    const actions = (
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm }}>
        {capabilities?.preview && model.can_preview !== false && (
          <TouchableOpacity accessibilityRole="button" disabled={busy} onPress={() => { void controller.current?.previewModel(model.id).then(openUrl); }} style={{ flexGrow: 1, minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: Spacing.sm, paddingHorizontal: Spacing.md, borderRadius: BorderRadius.md, backgroundColor: actionBackground, opacity: busy ? 0.5 : 1 }}>
            <Ionicons name="eye-outline" size={18} color={actionText} />
            <Text style={{ color: actionText, fontSize: FontSize.sm, fontWeight: '800' }}>{t('ecommerce_appearance.apercu_mes_produits', { defaultValue: 'Aperçu avec mes produits' })}</Text>
          </TouchableOpacity>
        )}
        {!current && !locked && (
          <TouchableOpacity accessibilityRole="button" disabled={busy} onPress={() => confirmModel(model)} style={[styles.outlineButton, { flexGrow: 1, minHeight: 48 }, busy && { opacity: 0.5 }]}>
            <Text style={styles.outlineButtonText}>{t('ecommerce_appearance.choisir_ce_modele')}</Text>
          </TouchableOpacity>
        )}
      </View>
    );
    return (
      <View style={{ borderWidth: 1, borderColor: colors.divider, borderRadius: BorderRadius.md, padding: Spacing.md, gap: Spacing.md }}>
        {isWide ? (
          <View style={{ flexDirection: 'row', gap: Spacing.md }}>
            <View style={{ width: 280 }}>{modelThumbnail(model, true)}</View>
            <View style={{ flex: 1, minWidth: 0, gap: Spacing.sm }}>
              {header}
              {highlights}
              {actions}
            </View>
          </View>
        ) : (
          <>
            {header}
            <View style={{ width: '100%' }}>{modelThumbnail(model, true)}</View>
            {highlights}
            {actions}
          </>
        )}
      </View>
    );
  }

  const currentModel = state?.model.id;
  const showGallery = !!state && !!capabilities?.change_model && state.models.length > 1;

  return (
    <View style={{ borderWidth: 1, borderColor: colors.divider, borderRadius: BorderRadius.md, padding: Spacing.md, gap: Spacing.sm, marginBottom: Spacing.md }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.sm }}>
        <Ionicons name="color-palette-outline" size={20} color={colors.primary} />
        <Text style={[styles.settingLabel, { flex: 1, fontWeight: '700' }]} accessibilityRole="header">{t('ecommerce_appearance.apparence_du_site')}</Text>
        {state && <Text style={{ color: colors.text, fontSize: FontSize.xs, fontWeight: '700' }}>{hasDraft ? t('ecommerce_appearance.brouillon_non_publie') : t('ecommerce_appearance.version_publiee')}</Text>}
      </View>
      <Text style={styles.settingDesc}>
        {t('ecommerce_appearance.choisissez_un_modele_preparez_vos_changements')}
      </Text>

      {view.status === 'loading' && <Text style={styles.settingDesc}>{t('ecommerce_appearance.chargement_de_l_apparence_du_site')}</Text>}

      {view.status === 'error' && (
        <View style={{ gap: Spacing.sm }}>
          <Text accessibilityRole="alert" style={{ color: errorText, fontWeight: '600' }}>{view.error?.message}</Text>
          <TouchableOpacity accessibilityRole="button" style={styles.outlineButton} onPress={() => { void controller.current?.load(); }}>
            <Ionicons name="refresh-outline" size={18} color={colors.primary} />
            <Text style={styles.outlineButtonText}>{t('ecommerce_appearance.reessayer')}</Text>
          </TouchableOpacity>
        </View>
      )}

      {state && (
        <View style={{ gap: Spacing.sm }}>
          {showGallery && (() => {
            const catalog = studioCatalog(state.models, { tab: studioTab, query: modelQuery, merchantCategory: state.merchant_category });
            const selectedModel = state.models.find((model) => model.id === selectedModelId) || null;
            const searching = !!modelQuery.trim();
            const otherCategories = catalog.categories.filter((item) => item.id !== state.merchant_category);
            const searchResults = catalog.categories.flatMap((item) => item.models);
            return (
            <View style={{ gap: Spacing.sm }}>
              <Text style={[styles.settingLabel, { fontSize: FontSize.md, fontWeight: '900' }]}>{t('ecommerce_appearance.studio_stockman')}</Text>
              <View style={{ flexDirection: 'row', gap: Spacing.sm }} accessibilityRole="tablist">
                {(['premium', 'basic'] as StudioTab[]).map((tab) => (
                  <TouchableOpacity key={tab} accessibilityRole="tab" accessibilityState={{ selected: studioTab === tab }} onPress={() => { setStudioTab(tab); setOpenCategory(STUDIO_RECOMMENDED); }} style={{ flex: 1, minHeight: 48, alignItems: 'center', justifyContent: 'center', borderRadius: BorderRadius.md, borderWidth: 1, borderColor: studioTab === tab ? colors.primary : colors.divider, backgroundColor: studioTab === tab ? colors.primary + '18' : 'transparent' }}>
                    <Text style={{ color: colors.text, fontWeight: '800' }}>{tab === 'premium' ? t('ecommerce_appearance.premium', { defaultValue: 'Premium' }) : t('ecommerce_appearance.inclus')}</Text>
                  </TouchableOpacity>
                ))}
              </View>
              <TextInput value={modelQuery} onChangeText={setModelQuery} placeholder={t('ecommerce_appearance.studio_recherche', { defaultValue: 'Rechercher un style ou un métier' })} placeholderTextColor={colors.textMuted} accessibilityLabel={t('ecommerce_appearance.studio_recherche', { defaultValue: 'Rechercher un style ou un métier' })} style={{ borderWidth: 1, borderColor: colors.divider, borderRadius: BorderRadius.md, padding: Spacing.sm, minHeight: 48, color: colors.text }} />
              {selectedModel && modelDetail(selectedModel)}
              {catalog.total === 0 && <Text style={styles.settingDesc}>{t('ecommerce_appearance.aucun_modele', { defaultValue: 'Aucun modèle ne correspond à votre recherche.' })}</Text>}
              {studioTab === 'basic' && modelGrid(catalog.basics)}
              {studioTab === 'premium' && searching && searchResults.length > 0 && modelGrid(searchResults)}
              {studioTab === 'premium' && !searching && catalog.recommended.length > 0 && (() => {
                const open = openCategory === STUDIO_RECOMMENDED;
                return (
                  <View style={{ gap: Spacing.sm, borderBottomWidth: 1, borderBottomColor: colors.divider, paddingBottom: Spacing.sm }}>
                    <TouchableOpacity accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setOpenCategory((current) => nextOpenStudioCategory(current, STUDIO_RECOMMENDED))} style={{ flexDirection: 'row', alignItems: 'center', minHeight: 48 }}>
                      <Text style={[styles.settingLabel, { flex: 1, fontWeight: '900' }]}>{t('ecommerce_appearance.pour_votre_commerce', { defaultValue: 'Pour votre commerce' })}</Text>
                      <Text style={{ color: colors.textMuted, fontSize: FontSize.xs, fontWeight: '700' }}>{catalog.recommended.length} styles</Text>
                      <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={18} color={colors.textMuted} />
                    </TouchableOpacity>
                    {open && modelGrid(catalog.recommended)}
                  </View>
                );
              })()}
              {studioTab === 'premium' && !searching && otherCategories.map((item) => {
                const open = openCategory === item.id;
                return (
                  <View key={item.id} style={{ gap: Spacing.sm, borderBottomWidth: 1, borderBottomColor: colors.divider }}>
                    <TouchableOpacity accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setOpenCategory((current) => nextOpenStudioCategory(current, item.id))} style={{ flexDirection: 'row', alignItems: 'center', minHeight: 48 }}>
                      <Text style={[styles.settingLabel, { flex: 1, fontWeight: '800' }]}>{item.label}</Text>
                      <Text style={{ color: colors.textMuted, fontSize: FontSize.xs, fontWeight: '700' }}>{item.models.length} styles</Text>
                      <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={18} color={colors.textMuted} />
                    </TouchableOpacity>
                    {open && modelGrid(item.models)}
                  </View>
                );
              })}
            </View>
            );
          })()}
          <Text style={styles.settingDesc}>{hasDraft ? t('ecommerce_appearance.draft_model', { name: state.model.name }) : t('ecommerce_appearance.published_model', { name: state.model.name })}</Text>
          {!canEdit && <Text style={styles.settingDesc}>{t('ecommerce_appearance.l_apparence_ne_peut_pas_etre')}</Text>}
          {state.published.issues.length > 0 && (
            <Text style={{ color: errorText, fontSize: FontSize.xs, fontWeight: '600' }}>
              {t('ecommerce_appearance.published_value_invalid', { message: state.published.issues[0].message })}
            </Text>
          )}
          {contrastWarning && <Text style={{ color: colors.text, fontSize: FontSize.xs, fontWeight: '600' }}>{contrastWarning}</Text>}

          {canEdit && presets.length > 0 && (
            <View style={{ borderTopWidth: 1, borderTopColor: colors.divider, paddingTop: Spacing.sm, gap: Spacing.sm }}>
              <Text style={[styles.settingLabel, { fontWeight: '700' }]}>{t('ecommerce_appearance.styles_prets_a_l_emploi')}</Text>
              <Text style={styles.settingDesc}>{t('ecommerce_appearance.un_geste_change_l_ambiance_la')}</Text>
              <View style={{ gap: Spacing.sm }} accessibilityRole="radiogroup" accessibilityLabel={t('ecommerce_appearance.styles_prets_a_l_emploi')}>
                {presets.map((preset) => {
                  const active = activePreset === preset.id;
                  return (
                    <TouchableOpacity
                      key={preset.id}
                      accessibilityRole="radio"
                      accessibilityState={{ checked: active, disabled: busy }}
                      accessibilityLabel={`Style ${preset.label}`}
                      disabled={busy}
                      onPress={() => controller.current?.applyPreset(preset.id)}
                      style={{ minHeight: 48, borderWidth: 1, borderColor: active ? colors.primary : colors.divider, borderRadius: BorderRadius.md, paddingHorizontal: Spacing.md, paddingVertical: Spacing.sm, backgroundColor: active ? colors.primary + '14' : 'transparent', flexDirection: 'row', alignItems: 'center', gap: Spacing.sm }}
                    >
                      <Ionicons name={active ? 'checkmark-circle' : 'ellipse-outline'} size={20} color={active ? colors.primary : colors.textMuted} />
                      <View style={{ flex: 1 }}>
                        <Text style={{ color: colors.text, fontSize: FontSize.md, fontWeight: '700' }}>{preset.label}</Text>
                        <Text style={styles.settingDesc}>{describePreset(preset.settings)}</Text>
                      </View>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>
          )}

          {groups.map((group, index) => {
            const open = openGroups[group.id] ?? index === 0;
            return (
              <View key={group.id} style={{ borderTopWidth: 1, borderTopColor: colors.divider, paddingTop: Spacing.sm, gap: Spacing.sm }}>
                <TouchableOpacity
                  accessibilityRole="button"
                  accessibilityState={{ expanded: open }}
                  onPress={() => setOpenGroups((current) => ({ ...current, [group.id]: !open }))}
                  style={{ flexDirection: 'row', alignItems: 'center', minHeight: 44 }}
                >
                  <Text style={[styles.settingLabel, { flex: 1, fontWeight: '700' }]}>{group.label}</Text>
                  <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={18} color={colors.textMuted} />
                </TouchableOpacity>
                {open && group.fields.map((field) => (
                  <View key={field.id} style={{ gap: 4 }}>
                    <Text style={[styles.settingLabel, { fontSize: FontSize.sm, fontWeight: '600' }]}>{field.label}</Text>
                    {field.hint ? <Text style={styles.settingDesc}>{field.hint}</Text> : null}
                    {renderField(field)}
                  </View>
                ))}
              </View>
            );
          })}

          {canEdit && <Text style={[styles.settingDesc, { fontWeight: '600' }]} accessibilityLiveRegion="polite">{describeAppearanceStatus(view)}</Text>}

          {view.error && view.status === 'ready' && (
            <View style={{ gap: Spacing.sm }}>
              <Text accessibilityRole="alert" style={{ color: errorText, fontWeight: '600' }}>{view.error.message}</Text>
              {view.conflict && (
                <TouchableOpacity accessibilityRole="button" style={styles.outlineButton} disabled={busy} onPress={() => { void controller.current?.reload(); }}>
                  <Ionicons name="refresh-outline" size={18} color={colors.primary} />
                  <Text style={styles.outlineButtonText}>{t('ecommerce_appearance.recharger_en_gardant_mes_saisies')}</Text>
                </TouchableOpacity>
              )}
            </View>
          )}
          {view.notice && <Text accessibilityRole="text" style={{ color: colors.text, fontWeight: '600' }}>{view.notice}</Text>}

          {canEdit && (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm }}>
              <TouchableOpacity accessibilityRole="button" accessibilityState={{ disabled: busy || !dirty }} style={[styles.outlineButton, { minHeight: 44 }, (busy || !dirty) && { opacity: 0.5 }]} disabled={busy || !dirty} onPress={() => { void controller.current?.saveDraft(); }}>
                <Ionicons name="save-outline" size={18} color={colors.primary} />
                <Text style={styles.outlineButtonText}>{view.busy === 'save' ? 'Enregistrement...' : t('ecommerce_appearance.enregistrer_le_brouillon')}</Text>
              </TouchableOpacity>
              {capabilities?.preview && (
                <TouchableOpacity accessibilityRole="button" accessibilityState={{ disabled: busy }} style={[styles.outlineButton, { minHeight: 44 }, busy && { opacity: 0.5 }]} disabled={busy} onPress={() => { void controller.current?.preview().then(openUrl); }}>
                  <Ionicons name="eye-outline" size={18} color={colors.primary} />
                  <Text style={styles.outlineButtonText}>{view.busy === 'preview' ? t('ecommerce_appearance.preparation_de_l_apercu') : t('ecommerce_appearance.previsualiser')}</Text>
                </TouchableOpacity>
              )}
              {capabilities?.publish && (
                <TouchableOpacity
                  accessibilityRole="button"
                  accessibilityState={{ disabled: busy || (!dirty && !hasDraft) }}
                  style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, paddingHorizontal: Spacing.md, borderRadius: BorderRadius.md, backgroundColor: actionBackground, opacity: busy || (!dirty && !hasDraft) ? 0.5 : 1 }}
                  disabled={busy || (!dirty && !hasDraft)}
                  onPress={confirmPublish}
                >
                  <Ionicons name="send-outline" size={18} color={actionText} />
                  <Text style={{ color: actionText, fontSize: FontSize.sm, fontWeight: '800' }}>{view.busy === 'publish' ? 'Publication...' : 'Publier'}</Text>
                </TouchableOpacity>
              )}
              {(hasDraft || dirty) && (
                <TouchableOpacity accessibilityRole="button" accessibilityState={{ disabled: busy }} style={[styles.outlineButton, { minHeight: 44 }, busy && { opacity: 0.5 }]} disabled={busy} onPress={confirmDiscard}>
                  <Ionicons name="trash-outline" size={18} color={colors.primary} />
                  <Text style={styles.outlineButtonText}>{hasDraft ? t('ecommerce_appearance.abandonner_le_brouillon_2') : t('ecommerce_appearance.annuler_les_modifications_2')}</Text>
                </TouchableOpacity>
              )}
            </View>
          )}
        </View>
      )}

      {pickerField && state && (
        <EcommerceMediaPicker
          kind={pickerField.media_kind || 'image'}
          siteSlug={state.site_slug}
          title={pickerField.label}
          selectedId={view.values[pickerField.id] || null}
          canEdit={canEdit}
          styles={styles}
          onSelect={(item) => {
            setMediaCache((current) => ({ ...current, [item.media_id]: item }));
            controller.current?.setValue(pickerField.id, item.media_id);
            setPickerField(null);
          }}
          onClose={() => setPickerField(null)}
        />
      )}
    </View>
  );
}
