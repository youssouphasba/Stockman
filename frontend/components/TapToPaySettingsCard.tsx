import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../contexts/ThemeContext';
import { BorderRadius, FontSize, Spacing } from '../constants/theme';
import { tapToPay as tapToPayApi, type TapToPayStatus } from '../services/api';
import {
  explainTapToPayError,
  getStripeTerminalModule,
  isTapToPayNativeAvailable,
  isTapToPayRegion,
} from '../utils/tapToPay';

type Props = {
  countryCode?: string | null;
  currency?: string | null;
  canEdit: boolean;
  onFeedback: (message: string, tone?: 'success' | 'error') => void;
  onOpenStripeSettings?: () => void;
};

function NfcReaderDiagnosticButton({
  livemode,
  onResult,
}: {
  livemode: boolean | null;
  onResult: (ok: boolean, message: string) => void;
}) {
  const { colors } = useTheme();
  const sdk = getStripeTerminalModule()!;
  const [testing, setTesting] = useState(false);
  const resolverRef = useRef<((reader: any | null) => void) | null>(null);

  const terminal = sdk.useStripeTerminal({
    onUpdateDiscoveredReaders: (readers: any[]) => {
      if (readers && readers.length > 0 && resolverRef.current) {
        const resolve = resolverRef.current;
        resolverRef.current = null;
        resolve(readers[0]);
      }
    },
  });

  const runTest = useCallback(async () => {
    if (testing) return;
    setTesting(true);
    try {
      if (Platform.OS === 'android' && sdk.requestNeededAndroidPermissions) {
        const perm = await sdk.requestNeededAndroidPermissions({
          accessFineLocation: {
            title: 'Localisation requise pour Tap to Pay',
            message: 'Stripe Terminal vérifie la localisation avant d’activer le lecteur sans contact.',
            buttonPositive: 'Autoriser',
          },
        });
        if (perm?.error) {
          onResult(false, "Autorisation de localisation refusée. Activez-la dans les réglages Android.");
          return;
        }
      }
      const initRes = await terminal.initialize();
      if (initRes?.error) {
        onResult(false, explainTapToPayError(initRes.error));
        return;
      }
      if (terminal.connectedReader && (terminal.connectedReader.deviceType === 'tapToPay' || terminal.connectedReader.deviceType === 'cotsDevice')) {
        onResult(true, 'Lecteur NFC compatible et déjà connecté sur ce téléphone.');
        return;
      }
      const readerPromise = new Promise<any | null>((resolve) => {
        resolverRef.current = resolve;
        setTimeout(() => {
          if (resolverRef.current === resolve) {
            resolverRef.current = null;
            resolve(null);
          }
        }, 10000);
      });
      const discoverRes = await terminal.discoverReaders({
        discoveryMethod: 'tapToPay',
        simulated: livemode === false,
      });
      if (discoverRes?.error) {
        resolverRef.current = null;
        onResult(false, explainTapToPayError(discoverRes.error));
        return;
      }
      const reader = await readerPromise;
      await terminal.cancelDiscovering().catch(() => {});
      if (reader) {
        onResult(true, livemode === false ? 'Lecteur simulé prêt (mode test pilote).' : 'Lecteur NFC détecté et prêt sur ce téléphone.');
      } else {
        onResult(false, "Aucun lecteur NFC détecté. Vérifiez que la puce NFC est activée.");
      }
    } catch (err) {
      onResult(false, explainTapToPayError(err));
    } finally {
      setTesting(false);
    }
  }, [livemode, onResult, sdk, terminal, testing]);

  return (
    <TouchableOpacity
      accessibilityRole="button"
      disabled={testing}
      onPress={() => void runTest()}
      style={{
        minHeight: 42,
        borderRadius: BorderRadius.sm,
        borderWidth: 1,
        borderColor: colors.primary + '55',
        backgroundColor: colors.primary + '14',
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
        paddingHorizontal: 12,
        opacity: testing ? 0.7 : 1,
      }}
    >
      {testing ? (
        <ActivityIndicator size="small" color={colors.primary} />
      ) : (
        <Ionicons name="wifi-outline" size={16} color={colors.primary} style={{ transform: [{ rotate: '90deg' }] }} />
      )}
      <Text style={{ color: colors.primary, fontSize: FontSize.xs, fontWeight: '700' }}>
        {testing ? 'Vérification du lecteur NFC…' : 'Tester le lecteur NFC'}
      </Text>
    </TouchableOpacity>
  );
}

export default function TapToPaySettingsCard({
  countryCode,
  currency,
  canEdit,
  onFeedback,
  onOpenStripeSettings,
}: Props) {
  const { colors } = useTheme();
  const eligibleRegion = isTapToPayRegion(countryCode, currency);
  const [status, setStatus] = useState<TapToPayStatus | null>(null);
  const [loading, setLoading] = useState(eligibleRegion);
  const [toggling, setToggling] = useState(false);
  const [savingAddr, setSavingAddr] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [displayName, setDisplayName] = useState('');
  const [line1, setLine1] = useState('');
  const [postalCode, setPostalCode] = useState('');
  const [city, setCity] = useState('');
  const [diag, setDiag] = useState<{ ok: boolean; message: string } | null>(null);

  const load = useCallback(async () => {
    if (!eligibleRegion) {
      setStatus(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const next = await tapToPayApi.getStatus();
      setStatus(next);
      if (next.store_address) {
        setDisplayName(next.store_address.display_name || '');
        setLine1(next.store_address.line1 || '');
        setPostalCode(next.store_address.postal_code || '');
        setCity(next.store_address.city || '');
      }
    } catch {
      setStatus(null);
    } finally {
      setLoading(false);
    }
  }, [eligibleRegion]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!eligibleRegion) return null;
  if (loading) {
    return (
      <View style={{ paddingVertical: 10, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <ActivityIndicator size="small" color={colors.primary} />
        <Text style={{ color: colors.textMuted, fontSize: 12 }}>Chargement de Tap to Pay NFC…</Text>
      </View>
    );
  }
  if (!status || !status.eligible || status.module_enabled === false) return null;

  const nativeReady = isTapToPayNativeAvailable();
  const merchantEnabled = status.merchant_enabled !== false;
  const badgeColor =
    status.ready && nativeReady
      ? colors.success
      : !merchantEnabled
        ? colors.textMuted
        : status.reason_code === 'store_address_required' || !nativeReady
          ? colors.warning
          : colors.primary;
  const badgeLabel =
    status.ready && nativeReady
      ? 'Prêt sur ce téléphone'
      : !merchantEnabled
        ? 'Désactivé'
        : !nativeReady && status.ready
          ? 'Mise à jour app requise'
          : status.reason_code === 'store_address_required'
            ? 'Adresse requise'
            : status.reason_code === 'tap_to_pay_platform_disabled'
              ? 'Suspendu plateforme'
              : 'Stripe à finaliser';

  const toggleEnabled = async (nextValue: boolean) => {
    if (toggling) return;
    setToggling(true);
    try {
      const updated = await tapToPayApi.setEnabled(nextValue);
      setStatus(updated);
      onFeedback(
        nextValue
          ? 'Tap to Pay NFC activé pour cette boutique.'
          : 'Tap to Pay NFC désactivé (paiement e-commerce conservé).',
        'success',
      );
    } catch (err: any) {
      onFeedback(err?.message || "Impossible de modifier Tap to Pay NFC.", 'error');
    } finally {
      setToggling(false);
    }
  };

  const saveAddress = async () => {
    if (savingAddr) return;
    if (line1.trim().length < 3 || postalCode.trim().length < 4 || city.trim().length < 2) {
      onFeedback('Renseignez la rue, le code postal et la ville de la boutique.', 'error');
      return;
    }
    setSavingAddr(true);
    try {
      const updated = await tapToPayApi.saveLocation({
        display_name: displayName.trim() || undefined,
        line1: line1.trim(),
        postal_code: postalCode.trim(),
        city: city.trim(),
      });
      setStatus(updated);
      setFormOpen(false);
      onFeedback('Adresse enregistrée pour Tap to Pay NFC.', 'success');
    } catch (err: any) {
      onFeedback(err?.message || "Impossible d'enregistrer l'adresse.", 'error');
    } finally {
      setSavingAddr(false);
    }
  };

  return (
    <View
      style={{
        gap: 10,
        padding: Spacing.md,
        borderRadius: BorderRadius.md,
        borderWidth: 1,
        borderColor: colors.divider,
        backgroundColor: colors.glass,
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
        <View style={{ flex: 1 }}>
          <Text style={{ color: colors.text, fontSize: 14, fontWeight: '700' }}>
            Paiement sans contact sur smartphone (Tap to Pay)
          </Text>
          <Text style={{ color: badgeColor, fontSize: 11, fontWeight: '800', marginTop: 2 }}>
            {badgeLabel}
          </Text>
        </View>
        <Switch
          value={merchantEnabled}
          disabled={!canEdit || toggling}
          onValueChange={(value) => void toggleEnabled(value)}
          trackColor={{ false: colors.divider, true: colors.primary + '66' }}
          thumbColor={merchantEnabled ? colors.primary : colors.textMuted}
        />
      </View>

      <Text style={{ color: colors.textMuted, fontSize: 12, lineHeight: 17 }}>
        Encaissez CB, Visa, Mastercard, Apple Pay et Google Pay sur votre smartphone sans TPE physique (0 €/mois, 0 % commission Stockman). Désactiver cet interrupteur ne coupe pas votre boutique en ligne.
      </Text>
      <Text style={{ color: colors.textSecondary, fontSize: 12 }}>{status.reason_message}</Text>

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {nativeReady ? (
          status.ready ? (
            <NfcReaderDiagnosticButton
              livemode={status.livemode}
              onResult={(ok, message) => setDiag({ ok, message })}
            />
          ) : null
        ) : (
          <Text style={{ color: colors.warning, fontSize: 11, fontWeight: '600' }}>
            {Platform.OS === 'web'
              ? 'Le test NFC fonctionne uniquement dans l’application mobile.'
              : 'Installez la dernière version native de Stockman pour tester le lecteur NFC.'}
          </Text>
        )}

        {!status.charges_enabled && onOpenStripeSettings ? (
          <TouchableOpacity
            accessibilityRole="button"
            onPress={onOpenStripeSettings}
            style={{
              minHeight: 42,
              borderRadius: BorderRadius.sm,
              backgroundColor: colors.primary,
              paddingHorizontal: 12,
              justifyContent: 'center',
            }}
          >
            <Text style={{ color: '#FFFFFF', fontSize: FontSize.xs, fontWeight: '700' }}>
              Configurer Stripe
            </Text>
          </TouchableOpacity>
        ) : null}
      </View>

      {diag ? (
        <View
          style={{
            borderRadius: BorderRadius.sm,
            borderWidth: 1,
            borderColor: (diag.ok ? colors.success : colors.warning) + '55',
            backgroundColor: (diag.ok ? colors.success : colors.warning) + '15',
            paddingHorizontal: 10,
            paddingVertical: 8,
          }}
        >
          <Text style={{ color: diag.ok ? colors.success : colors.warning, fontSize: 12, fontWeight: '600' }}>
            {diag.message}
          </Text>
        </View>
      ) : null}

      {canEdit ? (
        <>
          <TouchableOpacity
            accessibilityRole="button"
            onPress={() => setFormOpen((open) => !open)}
            style={{ alignSelf: 'flex-start', paddingVertical: 4 }}
          >
            <Text style={{ color: colors.primary, fontSize: FontSize.xs, fontWeight: '700' }}>
              {formOpen
                ? 'Masquer le formulaire d’adresse'
                : status.address_complete
                  ? 'Modifier l’adresse du terminal'
                  : 'Renseigner l’adresse de la boutique'}
            </Text>
          </TouchableOpacity>
          {formOpen ? (
            <View style={{ gap: 8 }}>
              <TextInput
                value={displayName}
                onChangeText={setDisplayName}
                placeholder="Nom affiché de la boutique"
                placeholderTextColor={colors.textMuted}
                style={{ borderWidth: 1, borderColor: colors.divider, borderRadius: BorderRadius.sm, paddingHorizontal: 10, paddingVertical: 8, color: colors.text }}
              />
              <TextInput
                value={line1}
                onChangeText={setLine1}
                placeholder="Adresse (ex. 12 rue de Rivoli)"
                placeholderTextColor={colors.textMuted}
                style={{ borderWidth: 1, borderColor: colors.divider, borderRadius: BorderRadius.sm, paddingHorizontal: 10, paddingVertical: 8, color: colors.text }}
              />
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <TextInput
                  value={postalCode}
                  onChangeText={setPostalCode}
                  placeholder="Code postal"
                  placeholderTextColor={colors.textMuted}
                  style={{ width: 112, borderWidth: 1, borderColor: colors.divider, borderRadius: BorderRadius.sm, paddingHorizontal: 10, paddingVertical: 8, color: colors.text }}
                />
                <TextInput
                  value={city}
                  onChangeText={setCity}
                  placeholder="Ville"
                  placeholderTextColor={colors.textMuted}
                  style={{ flex: 1, borderWidth: 1, borderColor: colors.divider, borderRadius: BorderRadius.sm, paddingHorizontal: 10, paddingVertical: 8, color: colors.text }}
                />
              </View>
              <TouchableOpacity
                accessibilityRole="button"
                disabled={savingAddr}
                onPress={() => void saveAddress()}
                style={{ minHeight: 42, borderRadius: BorderRadius.sm, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' }}
              >
                {savingAddr ? (
                  <ActivityIndicator color="#FFFFFF" size="small" />
                ) : (
                  <Text style={{ color: '#FFFFFF', fontSize: FontSize.xs, fontWeight: '700' }}>Enregistrer l’adresse</Text>
                )}
              </TouchableOpacity>
            </View>
          ) : null}
        </>
      ) : null}
    </View>
  );
}
