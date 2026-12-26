import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, AppState, Linking, Switch, Text, TextInput, TouchableOpacity, View } from 'react-native';
import * as WebBrowser from 'expo-web-browser';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { useLocalSearchParams } from 'expo-router';
import { useTheme } from '../contexts/ThemeContext';
import { BorderRadius, FontSize, Spacing } from '../constants/theme';
import { ecommerce, tapToPay as tapToPayApi, type StripeConnectStatus, type StripePaymentMethod, type TapToPayStatus } from '../services/api';
import { isTapToPayNativeAvailable } from '../utils/tapToPay';
import { stripeConnectView, type StripeConnectTone } from '../utils/stripeConnect';

type Props = {
  canEdit: boolean;
  styles: Record<string, any>;
  onFeedback: (message: string, tone?: 'success' | 'error') => void;
};

// Paiement en ligne Stripe Connect, dans les réglages de la boutique en ligne. Le commerçant a
// son propre compte Stripe Express : l'argent des clients y arrive directement, Stockman prend
// 0 % de commission et Stripe prélève ses frais. Aucun SDK Stripe ici : l'inscription et le
// tableau de bord s'ouvrent dans le navigateur, par un lien généré au moment du clic.
export default function StripeConnectCard({ canEdit, styles, onFeedback }: Props) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const [status, setStatus] = useState<StripeConnectStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [methods, setMethods] = useState<StripePaymentMethod[] | null>(null);
  const [methodsError, setMethodsError] = useState(false);
  const [openMethodGroups, setOpenMethodGroups] = useState<Record<string, boolean>>({});
  const [stripeFees, setStripeFees] = useState<any | null>(null);
  const [ttpStatus, setTtpStatus] = useState<TapToPayStatus | null>(null);
  const [ttpFormOpen, setTtpFormOpen] = useState(false);
  const [ttpName, setTtpName] = useState('');
  const [ttpLine1, setTtpLine1] = useState('');
  const [ttpPostal, setTtpPostal] = useState('');
  const [ttpCity, setTtpCity] = useState('');
  const [ttpSaving, setTtpSaving] = useState(false);
  const mountedRef = useRef(true);
  const params = useLocalSearchParams<{ stripe_connect?: string }>();

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  const load = useCallback(async (refresh: boolean) => {
    try {
      const next = await ecommerce.getStripeConnectStatus(refresh);
      if (!mountedRef.current) return;
      setStatus(next);
      setLoadError(false);
    } catch {
      if (!mountedRef.current) return;
      // Un état déjà affiché reste affiché : seul le premier chargement montre l'erreur.
      setStatus((current) => {
        if (!current) setLoadError(true);
        return current;
      });
    } finally {
      if (mountedRef.current) setLoading(false);
    }
  }, []);

  // Au retour du navigateur (inscription ou tableau de bord Stripe), l'état est relu chez Stripe.
  useEffect(() => {
    // Retour Stripe à froid (application rouverte par le lien profond) :
    // relire l'état chez Stripe tout de suite, sans attendre un focus.
    void load(Boolean(params.stripe_connect));
    const subscription = AppState.addEventListener('change', (next) => {
      if (next === 'active') void load(true);
    });
    return () => subscription.remove();
  }, [load]);

  // Le lien Stripe est demandé au serveur au moment du clic, jamais conservé dans l'application.
  async function openStripePage(kind: 'connect' | 'onboarding' | 'dashboard') {
    if (busy) return;
    setBusy(kind);
    let phase: 'account' | 'link' = kind === 'connect' ? 'account' : 'link';
    try {
      if (kind === 'connect') {
        const created = await ecommerce.createStripeConnectAccount();
        if (mountedRef.current) setStatus(created);
        phase = 'link';
      }
      const link = kind === 'dashboard'
        ? await ecommerce.createStripeDashboardLink()
        : await ecommerce.createStripeOnboardingLink();
      if (link.status && mountedRef.current) setStatus(link.status);
      // Seul un lien hébergé par Stripe s'ouvre, en HTTPS.
      let stripeHost = '';
      try { stripeHost = new URL(link.url).hostname; } catch { stripeHost = ''; }
      if (!link.url.startsWith('https://') || (stripeHost !== 'stripe.com' && !stripeHost.endsWith('.stripe.com'))) {
        throw new Error('invalid_stripe_link');
      }
      // Navigateur intégré : évite que l'application Stripe du téléphone
      // intercepte le lien et affiche un autre compte déjà connecté.
      await WebBrowser.openBrowserAsync(link.url);
    } catch (error: any) {
      onFeedback(
        error?.message && error.message !== 'invalid_stripe_link'
          ? error.message
          : t(phase === 'account' ? 'stripe_connect.account_error' : 'stripe_connect.open_error'),
        'error',
      );
    } finally {
      if (mountedRef.current) setBusy(null);
    }
  }

  async function toggleEnabled(enabled: boolean) {
    if (busy) return;
    setBusy('toggle');
    try {
      const next = await ecommerce.setStripeConnectEnabled(enabled);
      if (mountedRef.current) setStatus(next);
      onFeedback(t(enabled ? 'stripe_connect.enabled_on' : 'stripe_connect.enabled_off'), 'success');
    } catch (error: any) {
      onFeedback(error?.message || t('stripe_connect.save_error'), 'error');
    } finally {
      if (mountedRef.current) setBusy(null);
    }
  }

  function confirmDisconnect() {
    Alert.alert(t('stripe_connect.disconnect_title'), t('stripe_connect.disconnect_desc'), [
      { text: t('stripe_connect.cancel'), style: 'cancel' },
      {
        text: t('stripe_connect.disconnect_confirm'),
        style: 'destructive',
        onPress: async () => {
          if (busy) return;
          setBusy('disconnect');
          try {
            const next = await ecommerce.disconnectStripeConnect();
            if (mountedRef.current) setStatus(next);
            onFeedback(t('stripe_connect.disconnected'), 'success');
          } catch (error: any) {
            onFeedback(error?.message || t('stripe_connect.disconnect_error'), 'error');
          } finally {
            if (mountedRef.current) setBusy(null);
          }
        },
      },
    ]);
  }

  const view = stripeConnectView(status);

  // Frais Stripe chiffrés seulement quand le serveur les connaît (France) :
  // jamais de chiffre deviné pour un autre pays.
  useEffect(() => {
    let cancelled = false;
    ecommerce.getSite()
      .then((site: any) => { if (!cancelled && mountedRef.current) setStripeFees(site?.stripe_fees || null); })
      .catch(() => { if (!cancelled && mountedRef.current) setStripeFees(null); });
    return () => { cancelled = true; };
  }, []);

  // Les moyens proposés aux clients, choisis par le commerçant dans les limites de la
  // plateforme. Chargés seulement quand le compte peut encaisser.
  useEffect(() => {
    if (!view.canManagePaymentMethods || methods !== null) return;
    let cancelled = false;
    ecommerce.getStripePaymentMethods()
      .then((result) => { if (!cancelled && mountedRef.current) { setMethods(result.methods || []); setMethodsError(false); } })
      .catch(() => { if (!cancelled && mountedRef.current) setMethodsError(true); });
    return () => { cancelled = true; };
  }, [view.canManagePaymentMethods, methods]);

  useEffect(() => {
    if (!status?.eligible) {
      setTtpStatus(null);
      return;
    }
    let cancelled = false;
    tapToPayApi.getStatus()
      .then((next) => {
        if (cancelled || !mountedRef.current) return;
        setTtpStatus(next);
        if (next.store_address) {
          setTtpName(next.store_address.display_name || '');
          setTtpLine1(next.store_address.line1 || '');
          setTtpPostal(next.store_address.postal_code || '');
          setTtpCity(next.store_address.city || '');
        }
      })
      .catch(() => { if (!cancelled && mountedRef.current) setTtpStatus(null); });
    return () => { cancelled = true; };
  }, [status?.eligible, status?.connected, status?.charges_enabled]);

  async function saveTtpAddress() {
    if (ttpSaving) return;
    if (ttpLine1.trim().length < 3 || ttpPostal.trim().length < 4 || ttpCity.trim().length < 2) {
      onFeedback("Renseignez la rue, le code postal et la ville de la boutique.", 'error');
      return;
    }
    setTtpSaving(true);
    try {
      const next = await tapToPayApi.saveLocation({
        display_name: ttpName.trim() || undefined,
        line1: ttpLine1.trim(),
        postal_code: ttpPostal.trim(),
        city: ttpCity.trim(),
      });
      if (mountedRef.current) {
        setTtpStatus(next);
        setTtpFormOpen(false);
      }
      onFeedback('Adresse enregistrée pour Tap to Pay NFC.', 'success');
    } catch (error: any) {
      onFeedback(error?.message || "Impossible d'enregistrer l'adresse.", 'error');
    } finally {
      if (mountedRef.current) setTtpSaving(false);
    }
  }

  async function toggleMethod(method: StripePaymentMethod, enabled: boolean) {
    if (busy) return;
    setBusy(`method:${method.id}`);
    try {
      const result = await ecommerce.setStripePaymentMethod(method.id, enabled);
      if (mountedRef.current) setMethods(result.methods || []);
      onFeedback(t(enabled ? 'stripe_connect.method_enabled' : 'stripe_connect.method_disabled'), 'success');
    } catch (error: any) {
      onFeedback(error?.message || t('stripe_connect.save_error'), 'error');
    } finally {
      if (mountedRef.current) setBusy(null);
    }
  }
  const toneColor = (tone: StripeConnectTone) => (
    tone === 'success' ? colors.success
      : tone === 'danger' ? colors.danger
        : tone === 'warning' ? colors.warning
          : tone === 'progress' ? colors.primary
            : colors.textMuted
  );
  const tone = toneColor(view.tone);
  const text = { color: colors.text, fontSize: FontSize.sm, lineHeight: 20 };
  const muted = styles.settingDesc;

  // Liste raccourcie : résumé, essentiels visibles, autres groupes repliés.
  // Le regroupement et le pays viennent du serveur, selon le pays de la boutique.
  const methodLabel = (method: StripePaymentMethod) =>
    t(`stripe_connect.method_label_${method.id}`, { defaultValue: method.label });
  const methodGroups = ['essentials', 'deferred', 'bank', 'local', 'other']
    .map((group) => ({ group, items: (methods || []).filter((method) => (method.group || 'other') === group) }))
    .filter((entry) => entry.items.length > 0);
  const enabledMethodLabels = (methods || [])
    .filter((method) => method.enabled && method.platform_enabled !== false)
    .map(methodLabel);
  const renderMethod = (method: StripePaymentMethod) => {
    const platformDisabled = method.platform_enabled === false;
    const help = method.id === 'card' || method.id === 'cartes_bancaires'
      ? t(`stripe_connect.method_help_${method.id}`)
      : null;
    return (
      <View key={method.id} style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.md, minHeight: 48, opacity: platformDisabled || !method.overridable ? 0.55 : 1 }}>
        <View style={{ flex: 1 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.xs }}>
            <Text style={styles.settingLabel}>{methodLabel(method)}</Text>
            {platformDisabled ? <Ionicons name="lock-closed-outline" size={14} color={colors.textMuted} /> : null}
          </View>
          {help ? <Text style={muted}>{help}</Text> : null}
          {method.country ? <Text style={muted}>{t('stripe_connect.method_country', { country: method.country })}</Text> : null}
          {platformDisabled ? (
            <Text style={muted}>{t('stripe_connect.method_platform_disabled')}</Text>
          ) : method.warning ? (
            <Text style={[muted, { color: colors.warning }]}>{t(`stripe_connect.method_warning_${method.warning_code || method.id}`, { defaultValue: method.warning })}</Text>
          ) : !method.overridable ? (
            <Text style={muted}>{t('stripe_connect.method_locked')}</Text>
          ) : method.enabled && !method.available ? (
            <Text style={muted}>{t('stripe_connect.method_pending')}</Text>
          ) : null}
        </View>
        <Switch
          value={!platformDisabled && Boolean(method.enabled)}
          onValueChange={(value) => void toggleMethod(method, value)}
          disabled={Boolean(busy) || !canEdit || !method.overridable || platformDisabled}
          accessibilityLabel={methodLabel(method)}
          trackColor={{ false: colors.divider, true: colors.primary + '66' }}
          thumbColor={!platformDisabled && method.enabled ? colors.primary : colors.textMuted}
        />
      </View>
    );
  };

  const primaryButton = (label: string, kind: 'connect' | 'onboarding') => (
    <TouchableOpacity
      accessibilityRole="button"
      disabled={Boolean(busy)}
      onPress={() => void openStripePage(kind)}
      style={{ minHeight: 48, borderRadius: BorderRadius.md, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: Spacing.sm, paddingHorizontal: Spacing.md, opacity: busy && busy !== kind ? 0.6 : 1 }}
    >
      {busy === kind
        ? <ActivityIndicator color="#FFFFFF" />
        : <Ionicons name="wallet-outline" size={18} color="#FFFFFF" />}
      <Text style={{ color: '#FFFFFF', fontSize: FontSize.sm, fontWeight: '700', textAlign: 'center' }}>
        {busy === kind ? t('stripe_connect.opening') : label}
      </Text>
    </TouchableOpacity>
  );

  return (
    <View style={{ gap: Spacing.sm, marginTop: Spacing.md }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.sm }}>
        <Ionicons name="wallet-outline" size={20} color={colors.primary} />
        <Text style={[styles.settingLabel, { fontWeight: '700', flex: 1 }]}>{t('stripe_connect.title')}</Text>
      </View>
      <Text style={muted}>{t('stripe_connect.subtitle')}</Text>
      <Text style={muted}>{t('stripe_connect.responsibility')}</Text>
      {stripeFees ? (
        <View style={{ gap: 4 }}>
          <Text style={[styles.settingLabel, { fontWeight: '700' }]}>Frais Stripe par paiement (France)</Text>
          {(stripeFees.lines || []).map((line: any) => (
            <View key={line.label} style={{ flexDirection: 'row', justifyContent: 'space-between', gap: Spacing.md }}>
              <Text style={[muted, { flex: 1 }]}>{line.label}</Text>
              <Text style={[muted, { fontWeight: '700' }]}>{line.value}</Text>
            </View>
          ))}
          <Text style={muted}>{stripeFees.note}</Text>
          <TouchableOpacity accessibilityRole="link" onPress={() => void Linking.openURL(stripeFees.source_url)}>
            <Text style={{ color: colors.primary, fontWeight: '700' }}>Tarifs officiels Stripe (relevés le {stripeFees.checked_at})</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <Text style={muted}>Stripe prélève ses frais sur chaque paiement, selon votre pays et votre compte. Stockman prend 0 % de commission.</Text>
      )}

      {loading && !status ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, minHeight: 48 }}>
          <ActivityIndicator color={colors.primary} />
          <Text style={muted}>{t('stripe_connect.loading')}</Text>
        </View>
      ) : loadError && !status ? (
        <View style={{ gap: Spacing.sm }}>
          <Text style={[text, { color: colors.danger }]}>{t('stripe_connect.load_error')}</Text>
          <TouchableOpacity
            accessibilityRole="button"
            onPress={() => { setLoading(true); void load(true); }}
            style={{ alignSelf: 'flex-start', minHeight: 44, justifyContent: 'center', paddingHorizontal: Spacing.md, borderRadius: BorderRadius.md, borderWidth: 1, borderColor: colors.primary + '55' }}
          >
            <Text style={{ color: colors.primary, fontSize: FontSize.sm, fontWeight: '700' }}>{t('stripe_connect.retry')}</Text>
          </TouchableOpacity>
        </View>
      ) : status ? (
        <>
          {status.test_pilot || status.livemode === false ? (
            <View style={{ borderLeftWidth: 4, borderLeftColor: colors.warning, backgroundColor: colors.warning + '14', borderRadius: BorderRadius.md, padding: Spacing.md }}>
              <Text style={[text, { fontWeight: '600' }]}>{t(status.test_pilot ? 'stripe_connect.test_pilot_note' : 'stripe_connect.test_mode')}</Text>
            </View>
          ) : null}

          <View style={{ borderLeftWidth: 4, borderLeftColor: tone, backgroundColor: tone + '14', borderRadius: BorderRadius.md, padding: Spacing.md, gap: 4 }}>
            <Text style={[text, { fontWeight: '700' }]}>{t(`stripe_connect.state_${view.stateKey}`)}</Text>
            <Text style={muted}>{t(`stripe_connect.state_${view.stateKey}_desc`)}</Text>
            {status.connected && status.charges_enabled ? (
              <Text style={muted}>{t(status.payouts_enabled ? 'stripe_connect.payouts_active' : 'stripe_connect.payouts_pending')}</Text>
            ) : null}
            {status.sync_error ? (
              <Text style={[muted, { color: colors.warning }]}>{t('stripe_connect.sync_error')}</Text>
            ) : null}
          </View>

          {!canEdit ? <Text style={muted}>{t('stripe_connect.read_only')}</Text> : null}

          {canEdit && view.canConnect ? primaryButton(t('stripe_connect.connect'), 'connect') : null}
          {canEdit && view.canContinueOnboarding ? primaryButton(t('stripe_connect.continue_onboarding'), 'onboarding') : null}

          {canEdit && view.canToggle ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.md, minHeight: 48 }}>
              <View style={{ flex: 1 }}>
                <Text style={styles.settingLabel}>{t('stripe_connect.enable_label')}</Text>
                <Text style={muted}>{t('stripe_connect.enable_hint')}</Text>
              </View>
              <Switch
                value={Boolean(status.enabled)}
                onValueChange={(value) => void toggleEnabled(value)}
                disabled={Boolean(busy)}
                accessibilityLabel={t('stripe_connect.enable_label')}
                trackColor={{ false: colors.divider, true: colors.primary + '66' }}
                thumbColor={status.enabled ? colors.primary : colors.textMuted}
              />
            </View>
          ) : null}

          {view.canManagePaymentMethods ? (
            <View style={{ gap: Spacing.xs, marginTop: Spacing.sm }}>
              <Text style={[styles.settingLabel, { fontWeight: '700' }]}>{t('stripe_connect.methods_title')}</Text>
              <Text style={muted}>{t('stripe_connect.methods_hint')}</Text>
              {methods === null && !methodsError ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, minHeight: 44 }}>
                  <ActivityIndicator color={colors.primary} />
                  <Text style={muted}>{t('stripe_connect.methods_loading')}</Text>
                </View>
              ) : methodsError ? (
                <Text style={[muted, { color: colors.warning }]}>{t('stripe_connect.methods_error')}</Text>
              ) : (
                <>
                  {enabledMethodLabels.length > 0 ? (
                    <Text style={muted}>{t('stripe_connect.methods_summary', { methods: enabledMethodLabels.join(', ') })}</Text>
                  ) : null}
                  {methodGroups.map(({ group, items }) => {
                    const open = group === 'essentials' || Boolean(openMethodGroups[group]);
                    return (
                      <View key={group} style={{ gap: Spacing.xs }}>
                        {group === 'essentials' ? (
                          <Text style={[styles.settingLabel, { fontWeight: '700' }]}>{t(`stripe_connect.group_${group}`)}</Text>
                        ) : (
                          <TouchableOpacity
                            accessibilityRole="button"
                            accessibilityState={{ expanded: open }}
                            onPress={() => setOpenMethodGroups((current) => ({ ...current, [group]: !open }))}
                            style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}
                          >
                            <Text style={[styles.settingLabel, { fontWeight: '700' }]}>{t(`stripe_connect.group_${group}`)} ({items.length})</Text>
                            <Ionicons name={open ? 'chevron-up-outline' : 'chevron-down-outline'} size={18} color={colors.textMuted} />
                          </TouchableOpacity>
                        )}
                        {open ? items.map(renderMethod) : null}
                      </View>
                    );
                  })}
                </>
              )}
            </View>
          ) : null}

          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm }}>
            {canEdit && view.canOpenDashboard ? (
              <TouchableOpacity
                accessibilityRole="button"
                disabled={Boolean(busy)}
                onPress={() => void openStripePage('dashboard')}
                style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: Spacing.md, borderRadius: BorderRadius.md, borderWidth: 1, borderColor: colors.primary + '55', flexDirection: 'row', alignItems: 'center', gap: Spacing.sm }}
              >
                {busy === 'dashboard'
                  ? <ActivityIndicator color={colors.primary} />
                  : <Ionicons name="open-outline" size={16} color={colors.primary} />}
                <Text style={{ color: colors.primary, fontSize: FontSize.sm, fontWeight: '700' }}>
                  {busy === 'dashboard' ? t('stripe_connect.opening') : status.shop_name ? t('stripe_connect.open_dashboard_shop', { shop: status.shop_name }) : t('stripe_connect.open_dashboard')}
                </Text>
              </TouchableOpacity>
            ) : null}
            {view.canOpenDashboard ? <Text style={[muted, { flexBasis: '100%' }]}>{t('stripe_connect.dashboard_choose_hint')}</Text> : null}
            <TouchableOpacity
              accessibilityRole="button"
              disabled={Boolean(busy)}
              onPress={() => void load(true)}
              style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: Spacing.md, borderRadius: BorderRadius.md, borderWidth: 1, borderColor: colors.divider, flexDirection: 'row', alignItems: 'center', gap: Spacing.sm }}
            >
              <Ionicons name="refresh-outline" size={16} color={colors.textMuted} />
              <Text style={{ color: colors.textMuted, fontSize: FontSize.sm, fontWeight: '600' }}>{t('stripe_connect.refresh')}</Text>
            </TouchableOpacity>
          </View>

          {canEdit && view.canDisconnect ? (
            <TouchableOpacity
              accessibilityRole="button"
              disabled={Boolean(busy)}
              onPress={confirmDisconnect}
              style={{ alignSelf: 'center', minHeight: 44, justifyContent: 'center', paddingHorizontal: Spacing.md }}
            >
              <Text style={{ color: colors.danger, fontSize: FontSize.sm, fontWeight: '600' }}>{t('stripe_connect.disconnect')}</Text>
            </TouchableOpacity>
          ) : null}

          {ttpStatus?.eligible ? (() => {
            const nativeReady = isTapToPayNativeAvailable();
            const badgeColor =
              ttpStatus.ready && nativeReady
                ? colors.success
                : ttpStatus.reason_code === 'store_address_required' || !nativeReady
                  ? colors.warning
                  : colors.primary;
            const badgeLabel =
              ttpStatus.ready && nativeReady
                ? 'Prêt sur ce téléphone'
                : !nativeReady && ttpStatus.ready
                  ? 'Mise à jour app requise'
                  : ttpStatus.reason_code === 'store_address_required'
                    ? 'Adresse boutique requise'
                    : 'À activer via Stripe';
            return (
              <View style={{ marginTop: Spacing.sm, padding: Spacing.md, borderRadius: BorderRadius.md, borderWidth: 1, borderColor: colors.divider, backgroundColor: colors.glass, gap: Spacing.xs }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: Spacing.sm }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}>
                    <Ionicons name="phone-portrait-outline" size={18} color={colors.primary} />
                    <Text style={[styles.settingLabel, { fontWeight: '700', flex: 1 }]}>
                      Paiement sans contact NFC (Tap to Pay)
                    </Text>
                  </View>
                  <Text style={{ color: badgeColor, fontSize: 11, fontWeight: '800' }}>{badgeLabel}</Text>
                </View>
                <Text style={muted}>
                  Encaissez par carte sans contact, Apple Pay et Google Pay directement sur votre smartphone : 0 € d’abonnement, aucun TPE à acheter, seuls les frais Stripe s’appliquent. Android NFC est prêt immédiatement ; iPhone dépend de l’activation gratuite Apple.
                </Text>
                <Text style={muted}>{ttpStatus.reason_message}</Text>
                {canEdit && ttpStatus.charges_enabled ? (
                  <>
                    <TouchableOpacity
                      accessibilityRole="button"
                      onPress={() => setTtpFormOpen((open) => !open)}
                      style={{ alignSelf: 'flex-start', paddingVertical: 6 }}
                    >
                      <Text style={{ color: colors.primary, fontSize: FontSize.sm, fontWeight: '700' }}>
                        {ttpFormOpen
                          ? 'Masquer le formulaire d’adresse'
                          : ttpStatus.address_complete
                            ? 'Modifier l’adresse du terminal'
                            : 'Renseigner l’adresse de la boutique'}
                      </Text>
                    </TouchableOpacity>
                    {ttpFormOpen ? (
                      <View style={{ gap: Spacing.xs }}>
                        <TextInput
                          value={ttpName}
                          onChangeText={setTtpName}
                          placeholder="Nom affiché de la boutique"
                          placeholderTextColor={colors.textMuted}
                          style={{ borderWidth: 1, borderColor: colors.divider, borderRadius: BorderRadius.sm, paddingHorizontal: 10, paddingVertical: 8, color: colors.text }}
                        />
                        <TextInput
                          value={ttpLine1}
                          onChangeText={setTtpLine1}
                          placeholder="Adresse (ex. 12 rue de Rivoli)"
                          placeholderTextColor={colors.textMuted}
                          style={{ borderWidth: 1, borderColor: colors.divider, borderRadius: BorderRadius.sm, paddingHorizontal: 10, paddingVertical: 8, color: colors.text }}
                        />
                        <View style={{ flexDirection: 'row', gap: Spacing.xs }}>
                          <TextInput
                            value={ttpPostal}
                            onChangeText={setTtpPostal}
                            placeholder="Code postal"
                            placeholderTextColor={colors.textMuted}
                            style={{ width: 120, borderWidth: 1, borderColor: colors.divider, borderRadius: BorderRadius.sm, paddingHorizontal: 10, paddingVertical: 8, color: colors.text }}
                          />
                          <TextInput
                            value={ttpCity}
                            onChangeText={setTtpCity}
                            placeholder="Ville"
                            placeholderTextColor={colors.textMuted}
                            style={{ flex: 1, borderWidth: 1, borderColor: colors.divider, borderRadius: BorderRadius.sm, paddingHorizontal: 10, paddingVertical: 8, color: colors.text }}
                          />
                        </View>
                        <TouchableOpacity
                          accessibilityRole="button"
                          disabled={ttpSaving}
                          onPress={() => void saveTtpAddress()}
                          style={{ minHeight: 42, borderRadius: BorderRadius.sm, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' }}
                        >
                          {ttpSaving ? (
                            <ActivityIndicator color="#FFFFFF" size="small" />
                          ) : (
                            <Text style={{ color: '#FFFFFF', fontSize: FontSize.sm, fontWeight: '700' }}>Enregistrer l’adresse</Text>
                          )}
                        </TouchableOpacity>
                      </View>
                    ) : null}
                  </>
                ) : null}
              </View>
            );
          })() : null}
        </>
      ) : null}
    </View>
  );
}
