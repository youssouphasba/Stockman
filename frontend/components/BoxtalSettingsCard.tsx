import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, AppState, Linking, ScrollView, Switch, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { useTheme } from '../contexts/ThemeContext';
import { BorderRadius, FontSize, Spacing } from '../constants/theme';
import { ecommerce, type BoxtalContentCategory, type BoxtalEnvironment, type BoxtalStatus } from '../services/api';
import {
  boxtalDraftFromStatus,
  boxtalFormatEuro,
  boxtalFormatKg,
  boxtalGridBeyondNotes,
  boxtalGridWarnings,
  boxtalRateGridCell,
  BOXTAL_RATE_GRID_COLUMNS_KG,
  boxtalSettingsPayload,
  boxtalSettingsView,
  filterBoxtalCategories,
  groupBoxtalOffersForSettings,
  toggleBoxtalOffer,
  validateBoxtalSettings,
  type BoxtalMode,
  type BoxtalOfferCatalogItem,
  type BoxtalSettingsDraft,
} from '../utils/boxtalShipping';

type Props = {
  canEdit: boolean;
  styles: Record<string, any>;
  onFeedback: (message: string, tone?: 'success' | 'error') => void;
  onStatusChange?: (status: BoxtalStatus | null) => void;
};

// Livraison Boxtal de la boutique : pas d'OAuth chez Boxtal, la connexion est guidée pas à pas
// (compte gratuit, paiement différé par prélèvement obligatoire pour l'API, application API v3,
// clés collées ici). Les frais de transport sont prélevés sur le compte Boxtal du commerçant.
export default function BoxtalSettingsCard({ canEdit, styles, onFeedback, onStatusChange }: Props) {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
  const [status, setStatus] = useState<BoxtalStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [accessKey, setAccessKey] = useState('');
  const [secretKey, setSecretKey] = useState('');
  const [environment, setEnvironment] = useState<BoxtalEnvironment>('production');
  const [draft, setDraft] = useState<BoxtalSettingsDraft | null>(null);
  const [categories, setCategories] = useState<BoxtalContentCategory[] | null>(null);
  const [categoriesError, setCategoriesError] = useState(false);
  const [showMissing, setShowMissing] = useState(false);
  // Écran court : sections repliées, seule la première incomplète s'ouvre.
  const [openSection, setOpenSection] = useState<string | null>(null);
  const [categoryQuery, setCategoryQuery] = useState('');
  const [showLocked, setShowLocked] = useState<Record<string, boolean>>({});
  const [showAllCosts, setShowAllCosts] = useState(false);
  const mountedRef = useRef(true);
  const draftReadyRef = useRef(false);
  const onStatusChangeRef = useRef(onStatusChange);
  onStatusChangeRef.current = onStatusChange;
  // Pilote sandbox : interrupteur global fermé, mais boutique test autorisée à se
  // connecter en test uniquement (aucune étiquette réelle).
  const sandboxPilot = Boolean(status?.sandbox_pilot) && status?.platform_enabled === false;

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  const applyStatus = useCallback((next: BoxtalStatus, resetDraft: boolean) => {
    if (!mountedRef.current) return;
    setStatus(next);
    setLoadError(false);
    onStatusChangeRef.current?.(next);
    if (resetDraft || !draftReadyRef.current) {
      setDraft(boxtalDraftFromStatus(next));
      draftReadyRef.current = true;
    }
  }, []);

  const load = useCallback(async () => {
    try {
      applyStatus(await ecommerce.getBoxtalStatus(), false);
    } catch {
      if (!mountedRef.current) return;
      setStatus((current) => {
        if (!current) setLoadError(true);
        return current;
      });
    } finally {
      if (mountedRef.current) setLoading(false);
    }
  }, [applyStatus]);

  // Au retour du navigateur (inscription ou espace développeur Boxtal), l'état est relu sans
  // écraser une saisie en cours.
  useEffect(() => {
    void load();
    const subscription = AppState.addEventListener('change', (next) => { if (next === 'active') void load(); });
    return () => subscription.remove();
  }, [load]);

  // Catégories de contenu du colis, fournies par l'API Boxtal une fois le compte connecté.
  useEffect(() => {
    if (!status?.connected || categories !== null) return;
    let cancelled = false;
    ecommerce.getBoxtalContentCategories()
      .then((result) => { if (!cancelled && mountedRef.current) { setCategories(result.categories || []); setCategoriesError(false); } })
      .catch(() => { if (!cancelled && mountedRef.current) setCategoriesError(true); });
    return () => { cancelled = true; };
  }, [categories, status?.connected]);

  async function openLink(url?: string | null) {
    if (!url) return;
    try {
      await Linking.openURL(url);
    } catch {
      onFeedback(t('boxtal_settings.open_link_error'), 'error');
    }
  }

  async function connect() {
    if (!accessKey.trim() || !secretKey.trim()) {
      onFeedback(t('boxtal_settings.keys_required'), 'error');
      return;
    }
    setBusy('connect');
    try {
      const next = await ecommerce.connectBoxtal({ access_key: accessKey.trim(), secret_key: secretKey.trim(), environment: sandboxPilot ? 'sandbox' : environment });
      // Les clés ne restent jamais dans l'écran après la connexion.
      setAccessKey('');
      setSecretKey('');
      setCategories(null);
      applyStatus(next, true);
      onFeedback(t('boxtal_settings.connected'), 'success');
    } catch (error: any) {
      onFeedback(error?.message || t('boxtal_settings.connect_error'), 'error');
    } finally {
      if (mountedRef.current) setBusy(null);
    }
  }

  const catalog = status?.offers_catalog || [];
  const missing = draft ? validateBoxtalSettings(draft, catalog) : [];
  // Écart frais client / coût Boxtal HT estimé : avertissement seulement,
  // jamais bloquant pour l'enregistrement.
  const gridWarnings = draft ? boxtalGridWarnings(draft, catalog) : [];
  const gridBeyondNotes = draft ? boxtalGridBeyondNotes(draft, catalog) : [];

  async function save() {
    if (!draft) return;
    if (missing.length > 0) {
      setShowMissing(true);
      onFeedback(`${t('boxtal_settings.missing_title')} ${missing.map((code) => t(`boxtal_settings.missing_${code}`)).join(', ')}.`, 'error');
      return;
    }
    setBusy('save');
    try {
      applyStatus(await ecommerce.updateBoxtalSettings(boxtalSettingsPayload(draft)), true);
      setShowMissing(false);
      onFeedback(t('boxtal_settings.saved'), 'success');
    } catch (error: any) {
      onFeedback(error?.message || t('boxtal_settings.save_error'), 'error');
    } finally {
      if (mountedRef.current) setBusy(null);
    }
  }

  function toggleEnabled(enabled: boolean) {
    if (!draft) return;
    if (enabled && missing.length > 0) {
      setShowMissing(true);
      onFeedback(t('boxtal_settings.enabled_locked'), 'error');
      return;
    }
    setDraft({ ...draft, enabled });
  }

  function confirmDisconnect() {
    Alert.alert(t('boxtal_settings.disconnect_title'), t('boxtal_settings.disconnect_desc'), [
      { text: t('boxtal_settings.cancel'), style: 'cancel' },
      {
        text: t('boxtal_settings.disconnect'),
        style: 'destructive',
        onPress: async () => {
          setBusy('disconnect');
          try {
            const next = await ecommerce.disconnectBoxtal();
            setCategories(null);
            applyStatus(next, true);
            onFeedback(t('boxtal_settings.disconnected'), 'success');
          } catch (error: any) {
            onFeedback(error?.message || t('boxtal_settings.disconnect_error'), 'error');
          } finally {
            if (mountedRef.current) setBusy(null);
          }
        },
      },
    ]);
  }

  const view = boxtalSettingsView(status);
  const text = { color: colors.text, fontSize: FontSize.sm, lineHeight: 20 };
  const muted = styles.settingDesc;
  const tone = view.tone === 'success' ? colors.success : view.tone === 'warning' ? colors.warning : view.tone === 'progress' ? colors.primary : colors.textMuted;

  // Commerce non éligible et aucun compte connecté : la carte n'est pas proposée, comme Denkma.
  if (status && !view.visible) return null;

  const field = (label: string, value: string, onChange: (value: string) => void, options: { keyboard?: 'default' | 'email-address' | 'phone-pad' | 'decimal-pad'; secure?: boolean; autoCapitalize?: 'none' | 'sentences' | 'characters' } = {}) => (
    <View style={{ flex: 1, minWidth: 140 }}>
      <Text style={[text, { fontWeight: '600', marginBottom: 4 }]}>{label}</Text>
      <TextInput
        style={[styles.input, { marginBottom: 0 }]}
        value={value}
        onChangeText={onChange}
        keyboardType={options.keyboard || 'default'}
        secureTextEntry={Boolean(options.secure)}
        autoCapitalize={options.autoCapitalize || 'sentences'}
        autoCorrect={false}
        accessibilityLabel={label}
        placeholderTextColor={colors.textMuted}
      />
    </View>
  );

  const chip = (label: string, active: boolean, onPress: () => void) => (
    <TouchableOpacity
      key={label}
      accessibilityRole="radio"
      accessibilityState={{ checked: active }}
      onPress={onPress}
      style={[styles.chip, { marginRight: 0, minHeight: 44, justifyContent: 'center' }, active && { borderColor: colors.primary, backgroundColor: colors.primary + '20' }]}
    >
      <Text style={[styles.chipText, active && { color: colors.primary }]}>{label}</Text>
    </TouchableOpacity>
  );

  const linkButton = (label: string, url?: string | null) => (url ? (
    <TouchableOpacity
      accessibilityRole="link"
      onPress={() => void openLink(url)}
      style={{ minHeight: 48, borderRadius: BorderRadius.md, borderWidth: 1, borderColor: colors.primary + '55', backgroundColor: colors.primary + '12', alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: Spacing.sm, paddingHorizontal: Spacing.md }}
    >
      <Ionicons name="open-outline" size={18} color={colors.primary} />
      <Text style={{ color: colors.primary, fontSize: FontSize.sm, fontWeight: '700', textAlign: 'center' }}>{label}</Text>
    </TouchableOpacity>
  ) : null);

  const step = (title: string, description: string, extra?: React.ReactNode) => (
    <View style={{ gap: Spacing.xs }}>
      <Text style={[text, { fontWeight: '700' }]}>{title}</Text>
      <Text style={muted}>{description}</Text>
      {extra}
    </View>
  );

  const gridEditor = (mode: BoxtalMode) => {
    if (!draft) return null;
    const rows = draft.grids[mode];
    const updateRows = (next: typeof rows) => setDraft({ ...draft, grids: { ...draft.grids, [mode]: next } });
    return (
      <View style={{ gap: Spacing.sm }}>
        <Text style={[text, { fontWeight: '600' }]}>{t(mode === 'relay' ? 'boxtal_settings.grid_relay' : 'boxtal_settings.grid_home')}</Text>
        {rows.map((row, index) => (
          <View key={`${mode}-${index}`} style={{ flexDirection: 'row', alignItems: 'flex-end', gap: Spacing.sm }}>
            {field(t('boxtal_settings.grid_max_weight'), row.max_weight_kg, (value) => updateRows(rows.map((item, i) => (i === index ? { ...item, max_weight_kg: value } : item))), { keyboard: 'decimal-pad' })}
            {field(t('boxtal_settings.grid_price'), row.price, (value) => updateRows(rows.map((item, i) => (i === index ? { ...item, price: value } : item))), { keyboard: 'decimal-pad' })}
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel={t('boxtal_settings.grid_remove')}
              onPress={() => updateRows(rows.filter((_, i) => i !== index))}
              style={{ minHeight: 48, minWidth: 44, alignItems: 'center', justifyContent: 'center' }}
            >
              <Ionicons name="trash-outline" size={20} color={colors.danger} />
            </TouchableOpacity>
          </View>
        ))}
        <TouchableOpacity
          accessibilityRole="button"
          onPress={() => updateRows([...rows, { max_weight_kg: '', price: '' }])}
          style={{ alignSelf: 'flex-start', minHeight: 44, justifyContent: 'center', flexDirection: 'row', alignItems: 'center', gap: Spacing.xs }}
        >
          <Ionicons name="add-circle-outline" size={18} color={colors.primary} />
          <Text style={{ color: colors.primary, fontSize: FontSize.sm, fontWeight: '700' }}>{t('boxtal_settings.grid_add')}</Text>
        </TouchableOpacity>
        {gridWarnings.filter((warning) => warning.mode === mode).map((warning) => (
          <View key={`${mode}-warning-${warning.max_weight_kg}`} style={{ borderLeftWidth: 4, borderLeftColor: colors.warning, backgroundColor: colors.warning + '14', borderRadius: BorderRadius.md, padding: Spacing.md }}>
            <Text style={[text, { fontWeight: '600' }]}>
              {t(warning.partial ? 'boxtal_settings.grid_warning_partial' : 'boxtal_settings.grid_warning', {
                weight: boxtalFormatKg(warning.max_weight_kg, i18n.language),
                customer: boxtalFormatEuro(warning.customer_price, i18n.language),
                offer: warning.offer_label,
                cost: boxtalFormatEuro(warning.reference_price_ht, i18n.language),
                difference: boxtalFormatEuro(warning.difference, i18n.language),
              })}
            </Text>
          </View>
        ))}
        {gridBeyondNotes.filter((note) => note.mode === mode).map((note) => (
          <Text key={`${mode}-beyond-${note.offer_code}-${note.max_weight_kg}`} style={muted}>
            {t('boxtal_settings.grid_beyond_note', {
              weight: boxtalFormatKg(note.max_weight_kg, i18n.language),
              last: boxtalFormatKg(note.last_public_kg, i18n.language),
              offer: note.offer_label,
            })}
          </Text>
        ))}
      </View>
    );
  };

  const offerGroups = draft ? groupBoxtalOffersForSettings(catalog, draft.offers) : [];
  const selectedCategory = (categories || []).find((category) => category.code === draft?.parcel.content_category);
  const categoryFilter = filterBoxtalCategories(categories || [], categoryQuery, draft?.parcel.content_category || '');
  const autoSection = missing.some((code) => code.startsWith('sender_')) ? 'sender'
    : missing.some((code) => code.startsWith('parcel_') || code === 'content_category') ? 'parcel'
    : missing.includes('offers') ? 'offers'
    : missing.some((code) => code.startsWith('grid_') || code === 'free_shipping_threshold') ? 'fees'
    : '';
  const effectiveSection = openSection ?? autoSection;

  const section = (id: string, title: string, subtitle: string, children: React.ReactNode) => {
    const open = effectiveSection === id;
    return (
      <View style={{ borderWidth: 1, borderColor: colors.border, borderRadius: BorderRadius.md, padding: Spacing.md, gap: Spacing.sm }}>
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityState={{ expanded: open }}
          accessibilityLabel={`${title} — ${t(open ? 'boxtal_settings.section_close' : 'boxtal_settings.section_open')}`}
          onPress={() => setOpenSection(open ? '' : id)}
          style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.md, minHeight: 44 }}
        >
          <View style={{ flex: 1 }}>
            <Text style={[text, { fontWeight: '700' }]}>{title}</Text>
            {subtitle ? <Text style={muted}>{subtitle}</Text> : null}
          </View>
          <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={20} color={colors.textMuted} />
        </TouchableOpacity>
        {open ? children : null}
      </View>
    );
  };

  const offerRow = (offer: BoxtalOfferCatalogItem) => {
    if (!draft) return null;
    const active = draft.offers.includes(offer.code);
    const locked = offer.platform_enabled === false;
    return (
      <View key={offer.code} style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.md, minHeight: 44, opacity: locked ? 0.55 : 1 }}>
        <Text style={[styles.settingLabel, { flex: 1 }]}>{offer.label}</Text>
        <Switch
          value={active && !locked}
          disabled={locked}
          onValueChange={() => setDraft({ ...draft, offers: toggleBoxtalOffer(draft.offers, offer.code) })}
          accessibilityLabel={locked ? `${offer.label} — ${t('boxtal_settings.offer_platform_disabled')}` : offer.label}
          trackColor={{ false: colors.divider, true: colors.primary + '66' }}
          thumbColor={active ? colors.primary : colors.textMuted}
        />
      </View>
    );
  };


  return (
    <View style={{ gap: Spacing.sm, marginBottom: Spacing.md }}>
      <Text style={styles.settingLabel}>{t('boxtal_settings.title')}</Text>
      <Text style={muted}>{t('boxtal_settings.intro')}</Text>

      {loading && !status ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, minHeight: 48 }}>
          <ActivityIndicator color={colors.primary} />
          <Text style={muted}>{t('boxtal_settings.loading')}</Text>
        </View>
      ) : loadError && !status ? (
        <View style={{ gap: Spacing.sm }}>
          <Text style={[text, { color: colors.danger }]}>{t('boxtal_settings.load_error')}</Text>
          <TouchableOpacity accessibilityRole="button" onPress={() => { setLoading(true); void load(); }} style={{ alignSelf: 'flex-start', minHeight: 44, justifyContent: 'center', paddingHorizontal: Spacing.md, borderRadius: BorderRadius.md, borderWidth: 1, borderColor: colors.primary + '55' }}>
            <Text style={{ color: colors.primary, fontSize: FontSize.sm, fontWeight: '700' }}>{t('boxtal_settings.retry')}</Text>
          </TouchableOpacity>
        </View>
      ) : status ? (
        <>
          <View style={{ borderLeftWidth: 4, borderLeftColor: tone, backgroundColor: tone + '14', borderRadius: BorderRadius.md, padding: Spacing.md, gap: 4 }}>
            <Text style={[text, { fontWeight: '700' }]}>
              {status.connected && status.key_hint
                ? t('boxtal_settings.connected_with_key', { hint: status.key_hint })
                : t(`boxtal_settings.state_${view.stateKey}`)}
            </Text>
            {status.connected ? <Text style={[text, { fontWeight: '600' }]}>{t(`boxtal_settings.state_${view.stateKey}`)}</Text> : null}
            <Text style={muted}>{t(`boxtal_settings.state_${view.stateKey}_desc`, { defaultValue: '' })}</Text>
            {status.connected && status.environment ? (
              <Text style={muted}>{t(status.environment === 'sandbox' ? 'boxtal_settings.environment_sandbox' : 'boxtal_settings.environment_production')}</Text>
            ) : null}
            {status.connected && !status.setup_complete && (status.missing || []).length > 0 ? (
              <Text style={muted}>{t('boxtal_settings.setup_missing', { items: (status.missing || []).map((code) => t(`boxtal_settings.missing_${code}`, { defaultValue: code })).join(', ') })}</Text>
            ) : null}
          </View>

          {!canEdit ? <Text style={muted}>{t('boxtal_settings.read_only')}</Text> : null}

          {!status.connected && view.canConnect && canEdit ? (
            <View style={{ gap: Spacing.md }}>
              {step(t('boxtal_settings.step1_title'), t('boxtal_settings.step1_desc'), linkButton(t('boxtal_settings.step1_link'), status.signup_url))}
              {step(t('boxtal_settings.step2_title'), t('boxtal_settings.step2_desc'))}
              {step(t('boxtal_settings.step3_title'), t('boxtal_settings.step3_desc'), (
                <>
                  {linkButton(t('boxtal_settings.step3_link'), status.developer_url)}
                  <View style={{ borderLeftWidth: 4, borderLeftColor: colors.warning, backgroundColor: colors.warning + '14', borderRadius: BorderRadius.md, padding: Spacing.md }}>
                    <Text style={[text, { fontWeight: '600' }]}>{t('boxtal_settings.step3_secret_warning')}</Text>
                  </View>
                </>
              ))}
              {step(t('boxtal_settings.step4_title'), t('boxtal_settings.step4_desc'))}
              {sandboxPilot ? (
                <>
                  <Text style={muted}>{t('boxtal_settings.sandbox_pilot_note')}</Text>
                  <View style={{ flexDirection: 'row', gap: Spacing.sm, flexWrap: 'wrap' }}>
                    {chip(t('boxtal_settings.environment_sandbox'), true, () => setEnvironment('sandbox'))}
                  </View>
                </>
              ) : (
                <View style={{ flexDirection: 'row', gap: Spacing.sm, flexWrap: 'wrap' }}>
                  {chip(t('boxtal_settings.environment_production'), environment === 'production', () => setEnvironment('production'))}
                  {chip(t('boxtal_settings.environment_sandbox'), environment === 'sandbox', () => setEnvironment('sandbox'))}
                </View>
              )}
              {field(t('boxtal_settings.access_key'), accessKey, setAccessKey, { autoCapitalize: 'none' })}
              {field(t('boxtal_settings.secret_key'), secretKey, setSecretKey, { autoCapitalize: 'none', secure: true })}
              <TouchableOpacity
                accessibilityRole="button"
                disabled={Boolean(busy)}
                onPress={() => void connect()}
                style={{ minHeight: 48, borderRadius: BorderRadius.md, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: Spacing.sm, paddingHorizontal: Spacing.md }}
              >
                {busy === 'connect' ? <ActivityIndicator color="#FFFFFF" /> : <Ionicons name="cube-outline" size={18} color="#FFFFFF" />}
                <Text style={{ color: '#FFFFFF', fontSize: FontSize.sm, fontWeight: '700' }}>{busy === 'connect' ? t('boxtal_settings.connecting') : t('boxtal_settings.connect')}</Text>
              </TouchableOpacity>
            </View>
          ) : null}

          {status.connected && draft && !canEdit ? (
            <View style={{ gap: 4 }}>
              <Text style={muted}>{[draft.sender.company, `${draft.sender.first_name} ${draft.sender.last_name}`.trim(), draft.sender.city, draft.sender.country].filter(Boolean).join(' · ')}</Text>
              <Text style={muted}>{catalog.filter((offer) => draft.offers.includes(offer.code)).map((offer) => offer.label).join(', ')}</Text>
              <Text style={muted}>{t(draft.label_type === 'PDF_10x15' ? 'boxtal_settings.label_10x15' : 'boxtal_settings.label_a4')}</Text>
            </View>
          ) : null}

          {status.connected && draft && canEdit ? (
            <View style={{ gap: Spacing.sm }}>
              <View style={{ borderWidth: 1, borderColor: colors.primary + '55', backgroundColor: colors.primary + '10', borderRadius: BorderRadius.md, padding: Spacing.md, gap: 4 }}>
                <Text style={[text, { fontWeight: '700' }]}>{t('boxtal_settings.summary_title')}</Text>
                <Text style={muted}>
                  {draft.offers.length > 0
                    ? t('boxtal_settings.summary_selected', { relay: offerGroups[0]?.selectedCount || 0, home: offerGroups[1]?.selectedCount || 0 })
                    : t('boxtal_settings.summary_none')}
                </Text>
                {catalog.filter((offer) => draft.offers.includes(offer.code) && offer.platform_enabled !== false).length > 0 ? (
                  <Text style={muted}>{catalog.filter((offer) => draft.offers.includes(offer.code) && offer.platform_enabled !== false).map((offer) => offer.label).join(' · ')}</Text>
                ) : null}
                {selectedCategory ? <Text style={muted}>{selectedCategory.label}</Text> : null}
              </View>

              {section('sender', t('boxtal_settings.sender_title'),
                [draft.sender.company || `${draft.sender.first_name} ${draft.sender.last_name}`.trim(), draft.sender.postal_code, draft.sender.city].filter(Boolean).join(' · '),
                <View style={{ gap: Spacing.sm }}>
                  <Text style={muted}>{t('boxtal_settings.sender_desc')}</Text>
                  <View style={{ flexDirection: 'row', gap: Spacing.sm, flexWrap: 'wrap' }}>
                    {field(t('boxtal_settings.first_name'), draft.sender.first_name, (value) => setDraft({ ...draft, sender: { ...draft.sender, first_name: value } }))}
                    {field(t('boxtal_settings.last_name'), draft.sender.last_name, (value) => setDraft({ ...draft, sender: { ...draft.sender, last_name: value } }))}
                  </View>
                  {field(t('boxtal_settings.company'), draft.sender.company, (value) => setDraft({ ...draft, sender: { ...draft.sender, company: value } }))}
                  <View style={{ flexDirection: 'row', gap: Spacing.sm, flexWrap: 'wrap' }}>
                    {field(t('boxtal_settings.email'), draft.sender.email, (value) => setDraft({ ...draft, sender: { ...draft.sender, email: value } }), { keyboard: 'email-address', autoCapitalize: 'none' })}
                    {field(t('boxtal_settings.phone'), draft.sender.phone, (value) => setDraft({ ...draft, sender: { ...draft.sender, phone: value } }), { keyboard: 'phone-pad' })}
                  </View>
                  <View style={{ flexDirection: 'row', gap: Spacing.sm, flexWrap: 'wrap' }}>
                    {field(t('boxtal_settings.number'), draft.sender.number, (value) => setDraft({ ...draft, sender: { ...draft.sender, number: value } }))}
                    {field(t('boxtal_settings.street'), draft.sender.street, (value) => setDraft({ ...draft, sender: { ...draft.sender, street: value } }))}
                  </View>
                  <View style={{ flexDirection: 'row', gap: Spacing.sm, flexWrap: 'wrap' }}>
                    {field(t('boxtal_settings.postal_code'), draft.sender.postal_code, (value) => setDraft({ ...draft, sender: { ...draft.sender, postal_code: value } }))}
                    {field(t('boxtal_settings.city'), draft.sender.city, (value) => setDraft({ ...draft, sender: { ...draft.sender, city: value } }))}
                    {field(t('boxtal_settings.country'), draft.sender.country, (value) => setDraft({ ...draft, sender: { ...draft.sender, country: value.toUpperCase() } }), { autoCapitalize: 'characters' })}
                  </View>
                </View>)}

              {section('parcel', t('boxtal_settings.parcel_title'),
                [[draft.parcel.weight_kg ? `${draft.parcel.weight_kg} kg` : '', [draft.parcel.length_cm, draft.parcel.width_cm, draft.parcel.height_cm].filter(Boolean).join(' × ')].filter(Boolean).join(' · '), selectedCategory?.label].filter(Boolean).join(' · '),
                <View style={{ gap: Spacing.sm }}>
                  <Text style={muted}>{t('boxtal_settings.parcel_desc')}</Text>
                  <View style={{ flexDirection: 'row', gap: Spacing.sm, flexWrap: 'wrap' }}>
                    {field(t('boxtal_settings.weight_kg'), draft.parcel.weight_kg, (value) => setDraft({ ...draft, parcel: { ...draft.parcel, weight_kg: value } }), { keyboard: 'decimal-pad' })}
                    {field(t('boxtal_settings.length_cm'), draft.parcel.length_cm, (value) => setDraft({ ...draft, parcel: { ...draft.parcel, length_cm: value } }), { keyboard: 'decimal-pad' })}
                    {field(t('boxtal_settings.width_cm'), draft.parcel.width_cm, (value) => setDraft({ ...draft, parcel: { ...draft.parcel, width_cm: value } }), { keyboard: 'decimal-pad' })}
                    {field(t('boxtal_settings.height_cm'), draft.parcel.height_cm, (value) => setDraft({ ...draft, parcel: { ...draft.parcel, height_cm: value } }), { keyboard: 'decimal-pad' })}
                  </View>
                  <Text style={[text, { fontWeight: '600' }]}>{t('boxtal_settings.content_category')}</Text>
                  {categoriesError ? <Text style={[muted, { color: colors.warning }]}>{t('boxtal_settings.categories_error')}</Text> : null}
                  <TextInput
                    style={[styles.input, { marginBottom: 0 }]}
                    value={categoryQuery}
                    onChangeText={setCategoryQuery}
                    placeholder={t('boxtal_settings.category_search')}
                    placeholderTextColor={colors.textMuted}
                    accessibilityLabel={t('boxtal_settings.category_search')}
                    autoCorrect={false}
                  />
                  <View>
                    {categoryFilter.visible.map((category) => {
                      const active = draft.parcel.content_category === category.code;
                      return (
                        <TouchableOpacity
                          key={category.code}
                          accessibilityRole="radio"
                          accessibilityState={{ checked: active }}
                          onPress={() => setDraft({ ...draft, parcel: { ...draft.parcel, content_category: category.code } })}
                          style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, minHeight: 44, borderBottomWidth: 1, borderBottomColor: colors.border }}
                        >
                          <Ionicons name={active ? 'radio-button-on' : 'radio-button-off'} size={20} color={active ? colors.primary : colors.textMuted} />
                          <Text style={[text, { flex: 1 }, active && { fontWeight: '700', color: colors.primary }]}>{category.label}</Text>
                        </TouchableOpacity>
                      );
                    })}
                    {draft.parcel.content_category && !(categories || []).some((category) => category.code === draft.parcel.content_category) ? (
                      <Text style={[text, { fontWeight: '700', color: colors.primary, paddingVertical: Spacing.sm }]}>{draft.parcel.content_category}</Text>
                    ) : null}
                    {categoryFilter.visible.length === 0 ? <Text style={muted}>{t('boxtal_settings.category_none')}</Text> : null}
                    {categoryFilter.hiddenCount > 0 ? <Text style={[muted, { paddingTop: Spacing.xs }]}>{t('boxtal_settings.category_more', { count: categoryFilter.hiddenCount })}</Text> : null}
                  </View>
                </View>)}

              {section('offers', t('boxtal_settings.offers_title'),
                draft.offers.length > 0
                  ? t('boxtal_settings.summary_selected', { relay: offerGroups[0]?.selectedCount || 0, home: offerGroups[1]?.selectedCount || 0 })
                  : t('boxtal_settings.summary_none'),
                <View style={{ gap: Spacing.md }}>
                  <Text style={muted}>{t('boxtal_settings.offers_desc')}</Text>
                  {offerGroups.map((group) => (
                    <View key={group.mode} style={{ gap: Spacing.xs }}>
                      <Text style={[text, { fontWeight: '700' }]}>
                        {t(group.mode === 'relay' ? 'boxtal_settings.mode_relay' : 'boxtal_settings.mode_home')}
                        {' · '}{t('boxtal_settings.offers_selected_count', { selected: group.selectedCount, total: group.available.length })}
                      </Text>
                      {group.available.map(offerRow)}
                      {group.locked.length > 0 ? (
                        <>
                          <TouchableOpacity
                            accessibilityRole="button"
                            accessibilityState={{ expanded: Boolean(showLocked[group.mode]) }}
                            onPress={() => setShowLocked({ ...showLocked, [group.mode]: !showLocked[group.mode] })}
                            style={{ minHeight: 44, justifyContent: 'center' }}
                          >
                            <Text style={{ color: colors.primary, fontSize: FontSize.sm, fontWeight: '700' }}>
                              {showLocked[group.mode] ? t('boxtal_settings.offers_locked_hide') : t('boxtal_settings.offers_locked_show', { count: group.locked.length })}
                            </Text>
                          </TouchableOpacity>
                          {showLocked[group.mode] ? group.locked.map(offerRow) : null}
                        </>
                      ) : null}
                    </View>
                  ))}
                </View>)}

              {section('costs', t('boxtal_settings.rate_grid_title'),
                t('boxtal_settings.costs_selected_only'),
                <View style={{ gap: Spacing.sm }}>
                  <Text style={muted}>{t('boxtal_settings.rate_grid_desc')}</Text>
                  {(['relay', 'home'] as BoxtalMode[]).map((mode) => {
                    const rows = catalog.filter((offer) => offer.mode === mode && offer.platform_enabled !== false && (showAllCosts || draft.offers.includes(offer.code)));
                    if (rows.length === 0) return null;
                    return (
                      <View key={mode} style={{ gap: Spacing.xs }}>
                        <Text style={[text, { fontWeight: '600' }]}>{t(mode === 'relay' ? 'boxtal_settings.mode_relay' : 'boxtal_settings.mode_home')}</Text>
                        <ScrollView horizontal showsHorizontalScrollIndicator>
                          <View>
                            <View style={{ flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: colors.border, paddingVertical: Spacing.xs }}>
                              <Text style={[muted, { width: 170, fontWeight: '700' }]}>{t(mode === 'relay' ? 'boxtal_settings.mode_relay' : 'boxtal_settings.mode_home')}</Text>
                              {BOXTAL_RATE_GRID_COLUMNS_KG.map((weight) => (
                                <Text key={weight} style={[muted, { width: 72, textAlign: 'right', fontWeight: '700' }]}>{t('boxtal_settings.rate_grid_weight_col', { weight: boxtalFormatKg(weight, i18n.language) })}</Text>
                              ))}
                            </View>
                            {rows.map((offer) => (
                              <View key={offer.code} style={{ flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: colors.border, paddingVertical: Spacing.xs }}>
                                <Text style={[text, { width: 170 }]}>{offer.label}</Text>
                                {BOXTAL_RATE_GRID_COLUMNS_KG.map((weight) => {
                                  const cell = boxtalRateGridCell(offer, weight);
                                  return (
                                    <Text key={weight} style={[text, { width: 72, textAlign: 'right' }]}>
                                      {cell === null ? '—' : boxtalFormatEuro(cell, i18n.language)}
                                    </Text>
                                  );
                                })}
                              </View>
                            ))}
                          </View>
                        </ScrollView>
                      </View>
                    );
                  })}
                  <TouchableOpacity accessibilityRole="button" onPress={() => setShowAllCosts(!showAllCosts)} style={{ minHeight: 44, justifyContent: 'center' }}>
                    <Text style={{ color: colors.primary, fontSize: FontSize.sm, fontWeight: '700' }}>
                      {t(showAllCosts ? 'boxtal_settings.costs_show_selected' : 'boxtal_settings.costs_show_all')}
                    </Text>
                  </TouchableOpacity>
                  <Text style={muted}>{t('boxtal_settings.rate_grid_table_note')}</Text>
                  <Text style={muted}>{t('boxtal_settings.reference_note')}</Text>
                  <TouchableOpacity onPress={() => openLink(status?.reference_rates_meta?.official_grid_pdf_url || 'https://resource.boxtal.com/documents/tarifs/tarifs-boxtal.pdf')}>
                    <Text style={{ color: colors.primary, fontSize: FontSize.sm, fontWeight: '700' }}>{t('boxtal_settings.rate_grid_official')}</Text>
                  </TouchableOpacity>
                </View>)}

              {section('fees', t('boxtal_settings.grids_title'), '',
                <View style={{ gap: Spacing.sm }}>
                  <Text style={muted}>{t('boxtal_settings.grids_desc')}</Text>
                  {gridEditor('relay')}
                  {gridEditor('home')}
                  {field(t('boxtal_settings.free_shipping_threshold'), draft.free_shipping_threshold, (value) => setDraft({ ...draft, free_shipping_threshold: value }), { keyboard: 'decimal-pad' })}
                  <Text style={muted}>{t('boxtal_settings.free_shipping_desc')}</Text>
                </View>)}

              {section('label', t('boxtal_settings.label_type'),
                t(draft.label_type === 'PDF_10x15' ? 'boxtal_settings.label_10x15' : 'boxtal_settings.label_a4'),
                <View style={{ flexDirection: 'row', gap: Spacing.sm, flexWrap: 'wrap' }}>
                  {chip(t('boxtal_settings.label_a4'), draft.label_type === 'PDF_A4', () => setDraft({ ...draft, label_type: 'PDF_A4' }))}
                  {chip(t('boxtal_settings.label_10x15'), draft.label_type === 'PDF_10x15', () => setDraft({ ...draft, label_type: 'PDF_10x15' }))}
                </View>)}

              <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.md, minHeight: 48 }}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.settingLabel}>{t('boxtal_settings.enabled_title')}</Text>
                  <Text style={muted}>{missing.length > 0 ? t('boxtal_settings.enabled_locked') : t('boxtal_settings.enabled_desc')}</Text>
                </View>
                <Switch
                  value={draft.enabled}
                  onValueChange={toggleEnabled}
                  disabled={Boolean(busy)}
                  accessibilityLabel={t('boxtal_settings.enabled_title')}
                  trackColor={{ false: colors.divider, true: colors.primary + '66' }}
                  thumbColor={draft.enabled ? colors.primary : colors.textMuted}
                />
              </View>

              {showMissing && missing.length > 0 ? (
                <Text style={[muted, { color: colors.warning }]}>
                  {t('boxtal_settings.missing_title')} {missing.map((code) => t(`boxtal_settings.missing_${code}`)).join(', ')}.
                </Text>
              ) : null}

              <TouchableOpacity
                accessibilityRole="button"
                disabled={Boolean(busy)}
                onPress={() => void save()}
                style={{ minHeight: 48, borderRadius: BorderRadius.md, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: Spacing.sm, paddingHorizontal: Spacing.md }}
              >
                {busy === 'save' ? <ActivityIndicator color="#FFFFFF" /> : <Ionicons name="save-outline" size={18} color="#FFFFFF" />}
                <Text style={{ color: '#FFFFFF', fontSize: FontSize.sm, fontWeight: '700' }}>{busy === 'save' ? t('boxtal_settings.saving') : t('boxtal_settings.save')}</Text>
              </TouchableOpacity>

              <TouchableOpacity accessibilityRole="button" disabled={Boolean(busy)} onPress={confirmDisconnect} style={{ alignSelf: 'center', minHeight: 44, justifyContent: 'center', paddingHorizontal: Spacing.md }}>
                <Text style={{ color: colors.danger, fontSize: FontSize.sm, fontWeight: '600' }}>{t('boxtal_settings.disconnect')}</Text>
              </TouchableOpacity>
            </View>
          ) : null}
        </>
      ) : null}
    </View>
  );
}
