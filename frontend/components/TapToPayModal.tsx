import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../contexts/ThemeContext';
import { BorderRadius, FontSize, Spacing } from '../constants/theme';
import { tapToPay as tapToPayApi } from '../services/api';
import {
  explainTapToPayError,
  formatCardBrandLabel,
  getStripeTerminalModule,
  isTapToPayNativeAvailable,
} from '../utils/tapToPay';
import { getActiveLocale } from '../utils/activeLocale';
import i18n from '../services/i18n';

export type TapToPaySuccessPayload = {
  paymentIntentId: string;
  cardBrand?: string | null;
  cardLast4?: string | null;
  livemode: boolean;
};

type Props = {
  visible: boolean;
  amount: number;
  storeName?: string | null;
  livemode: boolean | null;
  onClose: () => void;
  onSuccess: (payload: TapToPaySuccessPayload) => void;
};

type Step = 'initializing' | 'waiting_card' | 'authorizing' | 'succeeded' | 'error';

function formatEur(amount: number): string {
  try {
    return new Intl.NumberFormat(getActiveLocale(), {
      style: 'currency',
      currency: 'EUR',
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(amount);
  } catch {
    return `${amount.toFixed(2).replace('.', ',')} €`;
  }
}

function ModalShell({
  visible,
  amount,
  livemode,
  onCancel,
  children,
}: {
  visible: boolean;
  amount: number;
  livemode: boolean | null;
  onCancel: () => void;
  children: React.ReactNode;
}) {
  const { colors } = useTheme();
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel}>
      <View style={localStyles.overlay}>
        <View style={[localStyles.card, { backgroundColor: colors.bgMid, borderColor: colors.divider }]}>
          <View style={localStyles.header}>
            <View style={{ flex: 1 }}>
              <Text style={[localStyles.eyebrow, { color: colors.textMuted }]}>{i18n.t('tap_to_pay_modal.paiement_sans_contact_nfc', { defaultValue: "Paiement sans contact NFC" }) }</Text>
              <Text style={[localStyles.amount, { color: colors.text }]}>{formatEur(amount)}</Text>
            </View>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel={i18n.t('common.close', { defaultValue: "Fermer" })}
              onPress={onCancel}
              style={[localStyles.closeBtn, { backgroundColor: colors.glass }]}
            >
              <Ionicons name="close" size={20} color={colors.text} />
            </TouchableOpacity>
          </View>

          {livemode === false ? (
            <View style={[localStyles.testBadge, { backgroundColor: colors.warning + '20', borderColor: colors.warning + '55' }]}>
              <Ionicons name="flask-outline" size={14} color={colors.warning} />
              <Text style={{ color: colors.warning, fontSize: 12, fontWeight: '700' }}>
                Mode test pilote (aucun débit réel)
              </Text>
            </View>
          ) : null}

          {children}
        </View>
      </View>
    </Modal>
  );
}

function StepRow({ label, state }: { label: string; state: 'done' | 'active' | 'pending' | 'error' }) {
  const { colors } = useTheme();
  const color =
    state === 'done'
      ? colors.success
      : state === 'error'
        ? colors.danger
        : state === 'active'
          ? colors.primary
          : colors.textMuted;
  const icon =
    state === 'done'
      ? 'checkmark-circle'
      : state === 'error'
        ? 'close-circle'
        : state === 'active'
          ? 'radio-button-on'
          : 'ellipse-outline';
  return (
    <View style={localStyles.stepRow}>
      {state === 'active' ? (
        <ActivityIndicator size="small" color={color} style={{ width: 18 }} />
      ) : (
        <Ionicons name={icon} size={18} color={color} />
      )}
      <Text
        style={{
          color: state === 'pending' ? colors.textMuted : colors.text,
          fontSize: FontSize.sm,
          fontWeight: state === 'active' || state === 'done' ? '700' : '500',
        }}
      >
        {label}
      </Text>
    </View>
  );
}

function TapToPayModalInner({
  visible,
  amount,
  storeName,
  livemode,
  onClose,
  onSuccess,
}: Props) {
  const { colors } = useTheme();
  const sdk = getStripeTerminalModule()!;
  const [step, setStep] = useState<Step>('initializing');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [cardLabel, setCardLabel] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);

  const activePiIdRef = useRef<string | null>(null);
  const abortedRef = useRef(false);
  const runIdRef = useRef(0);
  const discoveredReaderResolverRef = useRef<((reader: any | null) => void) | null>(null);
  const collectingRef = useRef(false);
  const completedRef = useRef(false);

  const terminal = sdk.useStripeTerminal({
    onUpdateDiscoveredReaders: (readers: any[]) => {
      if (readers && readers.length > 0 && discoveredReaderResolverRef.current) {
        const resolve = discoveredReaderResolverRef.current;
        discoveredReaderResolverRef.current = null;
        resolve(readers[0]);
      }
    },
  });

  const cleanupActiveIntent = useCallback(async () => {
    const piId = activePiIdRef.current;
    if (!piId || completedRef.current) return;
    activePiIdRef.current = null;
    try {
      await tapToPayApi.cancelPaymentIntent({ payment_intent_id: piId });
    } catch {
      // L'annulation serveur ne bloque jamais la fermeture de la modale.
    }
  }, []);

  const handleCancel = useCallback(async () => {
    if (cancelling) return;
    setCancelling(true);
    abortedRef.current = true;
    runIdRef.current += 1;
    if (discoveredReaderResolverRef.current) {
      discoveredReaderResolverRef.current(null);
      discoveredReaderResolverRef.current = null;
    }
    try {
      if (collectingRef.current) {
        await terminal.cancelCollectPaymentMethod();
      }
      await terminal.cancelDiscovering();
    } catch {
      // Ignorer si aucune opération SDK active.
    }
    await cleanupActiveIntent();
    setCancelling(false);
    onClose();
  }, [cancelling, cleanupActiveIntent, onClose, terminal]);

  const startPayment = useCallback(async () => {
    const runId = ++runIdRef.current;
    abortedRef.current = false;
    completedRef.current = false;
    setErrorMessage(null);
    setCardLabel(null);
    setStep('initializing');

    const isStale = () => abortedRef.current || runIdRef.current !== runId;

    try {
      if (Platform.OS === 'android' && sdk.requestNeededAndroidPermissions) {
        const perm = await sdk.requestNeededAndroidPermissions({
          accessFineLocation: {
            title: i18n.t('tap_to_pay_modal.localisation_requise_pour_tap_to_pay', { defaultValue: "Localisation requise pour Tap to Pay" }),
            message: i18n.t('tap_to_pay_modal.stripe_terminal_utilise_la_localisation_pour_securiser_v', { defaultValue: "Stripe Terminal utilise la localisation pour sécuriser vos encaissements sans contact." }),
            buttonPositive: 'Autoriser',
          },
        });
        if (perm?.error) {
          throw new Error('location_permission_denied');
        }
      }
      if (isStale()) return;

      const initRes = await terminal.initialize();
      if (initRes?.error) {
        throw initRes.error;
      }
      if (isStale()) return;

      const intent = await tapToPayApi.createPaymentIntent({
        amount,
        currency: 'EUR',
        description: storeName ? i18n.t('tap_to_pay_modal.encaissement_caisse', { store: storeName, defaultValue: "Encaissement caisse {{store}}" }) : i18n.t('tap_to_pay_modal.encaissement_caisse_stockman', { defaultValue: "Encaissement caisse Stockman" }),
      });
      activePiIdRef.current = intent.payment_intent_id;
      if (isStale()) {
        await cleanupActiveIntent();
        return;
      }

      const useSimulated = !intent.livemode;
      const hasTapToPayReader =
        terminal.connectedReader &&
        (terminal.connectedReader.deviceType === 'tapToPay' ||
          terminal.connectedReader.deviceType === 'cotsDevice');

      if (!hasTapToPayReader) {
        const readerPromise = new Promise<any | null>((resolve) => {
          discoveredReaderResolverRef.current = resolve;
          setTimeout(() => {
            if (discoveredReaderResolverRef.current === resolve) {
              discoveredReaderResolverRef.current = null;
              resolve(null);
            }
          }, 15000);
        });

        const discoverRes = await terminal.discoverReaders({
          discoveryMethod: 'tapToPay',
          simulated: useSimulated,
        });
        if (discoverRes?.error) {
          discoveredReaderResolverRef.current = null;
          throw discoverRes.error;
        }
        const reader = await readerPromise;
        await terminal.cancelDiscovering().catch(() => {});
        if (isStale()) {
          await cleanupActiveIntent();
          return;
        }
        if (!reader) {
          throw new Error(i18n.t('tap_to_pay_modal.lecteur_nfc_introuvable_sur_ce_telephone', { defaultValue: "Lecteur NFC introuvable sur ce téléphone." }));
        }

        const connectRes = await terminal.connectReader({
          discoveryMethod: 'tapToPay',
          reader,
          locationId: intent.location_id,
          autoReconnectOnUnexpectedDisconnect: true,
          merchantDisplayName: storeName || undefined,
        });
        if (connectRes?.error) {
          throw connectRes.error;
        }
      }
      if (isStale()) {
        await cleanupActiveIntent();
        return;
      }

      const retrieved = await terminal.retrievePaymentIntent(intent.client_secret);
      if (retrieved?.error || !retrieved?.paymentIntent) {
        throw retrieved?.error || new Error(i18n.t('tap_to_pay_modal.impossible_de_charger_le_paiement_stripe', { defaultValue: "Impossible de charger le paiement Stripe." }));
      }
      if (isStale()) {
        await cleanupActiveIntent();
        return;
      }

      setStep('waiting_card');
      collectingRef.current = true;
      const collected = await terminal.collectPaymentMethod({
        paymentIntent: retrieved.paymentIntent,
      });
      collectingRef.current = false;
      if (isStale()) {
        await cleanupActiveIntent();
        return;
      }
      if (collected?.error || !collected?.paymentIntent) {
        throw collected?.error || new Error(i18n.t('tap_to_pay_modal.lecture_de_la_carte_interrompue', { defaultValue: "Lecture de la carte interrompue." }));
      }

      setStep('authorizing');
      const confirmed = await terminal.confirmPaymentIntent({
        paymentIntent: collected.paymentIntent,
      });
      if (confirmed?.error || !confirmed?.paymentIntent) {
        throw confirmed?.error || new Error(i18n.t('tap_to_pay_modal.autorisation_bancaire_refusee', { defaultValue: "Autorisation bancaire refusée." }));
      }
      if (isStale()) return;

      const verified = await tapToPayApi.verifyPaymentIntent({
        payment_intent_id: intent.payment_intent_id,
        expected_amount: amount,
      });
      if (!verified?.verified) {
        throw new Error(i18n.t('tap_to_pay_modal.paiement_non_confirme_par_le_serveur', { defaultValue: "Paiement non confirmé par le serveur." }));
      }

      completedRef.current = true;
      activePiIdRef.current = null;
      const brandLabel = formatCardBrandLabel(verified.card_brand);
      setCardLabel(verified.card_last4 ? `${brandLabel} •••• ${verified.card_last4}` : brandLabel);
      setStep('succeeded');

      setTimeout(() => {
        if (!abortedRef.current) {
          onSuccess({
            paymentIntentId: verified.payment_intent_id,
            cardBrand: verified.card_brand,
            cardLast4: verified.card_last4,
            livemode: verified.livemode,
          });
        }
      }, 650);
    } catch (err) {
      collectingRef.current = false;
      if (isStale()) return;
      await cleanupActiveIntent();
      setErrorMessage(explainTapToPayError(err));
      setStep('error');
    }
  }, [amount, cleanupActiveIntent, onSuccess, sdk, storeName, terminal]);

  useEffect(() => {
    if (!visible) return;
    void startPayment();
    return () => {
      abortedRef.current = true;
      runIdRef.current += 1;
      if (discoveredReaderResolverRef.current) {
        discoveredReaderResolverRef.current(null);
        discoveredReaderResolverRef.current = null;
      }
    };
    // Déclencher uniquement à l'ouverture de la modale.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const stepState = (target: 'init' | 'tap' | 'auth' | 'done'): 'done' | 'active' | 'pending' | 'error' => {
    if (step === 'succeeded') return 'done';
    if (step === 'error') {
      if (target === 'init' && !errorMessage) return 'done';
      return target === 'done' ? 'pending' : 'error';
    }
    const order = { initializing: 0, waiting_card: 1, authorizing: 2, succeeded: 3 };
    const currentIdx = order[step];
    const targetIdx = { init: 0, tap: 1, auth: 2, done: 3 }[target];
    if (currentIdx > targetIdx) return 'done';
    if (currentIdx === targetIdx) return 'active';
    return 'pending';
  };

  return (
    <ModalShell visible={visible} amount={amount} livemode={livemode} onCancel={() => void handleCancel()}>
      <View style={[localStyles.hero, { backgroundColor: colors.glass, borderColor: colors.divider }]}>
        {step === 'succeeded' ? (
          <>
            <Ionicons name="checkmark-circle" size={56} color={colors.success} />
            <Text style={[localStyles.heroTitle, { color: colors.success }]}>{i18n.t('tap_to_pay_modal.paiement_accepte', { defaultValue: "Paiement accepté" }) }</Text>
            {cardLabel ? (
              <Text style={[localStyles.heroSub, { color: colors.textMuted }]}>{cardLabel}</Text>
            ) : null}
          </>
        ) : step === 'error' ? (
          <>
            <Ionicons name="alert-circle" size={52} color={colors.danger} />
            <Text style={[localStyles.heroTitle, { color: colors.danger }]}>{i18n.t('tap_to_pay_modal.encaissement_interrompu', { defaultValue: "Encaissement interrompu" }) }</Text>
            <Text style={[localStyles.heroSub, { color: colors.textMuted }]}>{errorMessage}</Text>
          </>
        ) : step === 'waiting_card' ? (
          <>
            <View style={[localStyles.nfcCircle, { backgroundColor: colors.primary + '20', borderColor: colors.primary }]}>
              <Ionicons name="wifi-outline" size={38} color={colors.primary} style={{ transform: [{ rotate: '90deg' }] }} />
            </View>
            <Text style={[localStyles.heroTitle, { color: colors.text }]}>{i18n.t('tap_to_pay_modal.approchez_la_carte_ou_le_telephone', { defaultValue: "Approchez la carte ou le téléphone" }) }</Text>
            <Text style={[localStyles.heroSub, { color: colors.textMuted }]}>
              CB, Visa, Mastercard, Apple Pay ou Google Pay. Code PIN demandé sur l’écran si nécessaire.
            </Text>
          </>
        ) : (
          <>
            <ActivityIndicator size="large" color={colors.primary} />
            <Text style={[localStyles.heroTitle, { color: colors.text }]}>
              {step === 'initializing' ? i18n.t('tap_to_pay_modal.preparation_du_lecteur_nfc', { defaultValue: "Préparation du lecteur NFC…" }) : 'Autorisation bancaire en cours…'}
            </Text>
            <Text style={[localStyles.heroSub, { color: colors.textMuted }]}>
              {step === 'initializing'
                ? i18n.t('tap_to_pay_modal.connexion_securisee_a_votre_compte_stripe', { defaultValue: "Connexion sécurisée à votre compte Stripe." })
                : i18n.t('tap_to_pay_modal.ne_fermez_pas_lecran_pendant_la_confirmation', { defaultValue: "Ne fermez pas l’écran pendant la confirmation." })}
            </Text>
          </>
        )}
      </View>

      <View style={localStyles.stepsList}>
        <StepRow label={i18n.t('tap_to_pay_modal.initialisation_du_lecteur_nfc', { defaultValue: "Initialisation du lecteur NFC" })} state={stepState('init')} />
        <StepRow label={i18n.t('tap_to_pay_modal.lecture_de_la_carte_sans_contact', { defaultValue: "Lecture de la carte sans contact" })} state={stepState('tap')} />
        <StepRow label="Autorisation bancaire Stripe" state={stepState('auth')} />
        <StepRow label={i18n.t('tap_to_pay_modal.paiement_confirme_et_scelle', { defaultValue: "Paiement confirmé et scellé" })} state={stepState('done')} />
      </View>

      <View style={localStyles.actions}>
        {step === 'error' ? (
          <TouchableOpacity
            accessibilityRole="button"
            onPress={() => void startPayment()}
            style={[localStyles.primaryBtn, { backgroundColor: colors.primary }]}
          >
            <Ionicons name="refresh-outline" size={18} color="#FFFFFF" />
            <Text style={localStyles.primaryBtnText}>{i18n.t('common.retry', { defaultValue: "Réessayer" }) }</Text>
          </TouchableOpacity>
        ) : null}
        {step !== 'succeeded' ? (
          <TouchableOpacity
            accessibilityRole="button"
            disabled={cancelling || step === 'authorizing'}
            onPress={() => void handleCancel()}
            style={[
              localStyles.secondaryBtn,
              { borderColor: colors.divider, opacity: cancelling || step === 'authorizing' ? 0.5 : 1 },
            ]}
          >
            <Text style={{ color: colors.text, fontSize: FontSize.sm, fontWeight: '700' }}>
              {cancelling ? 'Annulation…' : i18n.t('common.cancel', { defaultValue: "Annuler" })}
            </Text>
          </TouchableOpacity>
        ) : null}
      </View>
    </ModalShell>
  );
}

export default function TapToPayModal(props: Props) {
  const { colors } = useTheme();
  if (!props.visible) return null;

  if (!isTapToPayNativeAvailable()) {
    return (
      <ModalShell visible={props.visible} amount={props.amount} livemode={props.livemode} onCancel={props.onClose}>
        <View style={[localStyles.hero, { backgroundColor: colors.glass, borderColor: colors.divider }]}>
          <Ionicons name="download-outline" size={44} color={colors.warning} />
          <Text style={[localStyles.heroTitle, { color: colors.text }]}>{i18n.t('tap_to_pay_modal.mise_a_jour_de_lapplication_requise', { defaultValue: "Mise à jour de l’application requise" }) }</Text>
          <Text style={[localStyles.heroSub, { color: colors.textMuted }]}>
            {Platform.OS === 'web'
              ? i18n.t('tap_to_pay_modal.le_paiement_sans_contact_nfc_fonctionne_uniquement_depui', { defaultValue: "Le paiement sans contact NFC fonctionne uniquement depuis l’application mobile Stockman." })
              : i18n.t('tap_to_pay_modal.installez_la_derniere_version_native_de_stockman_sur_vot', { defaultValue: "Installez la dernière version native de Stockman sur votre smartphone pour activer le lecteur NFC sans contact." })}
          </Text>
        </View>
        <TouchableOpacity
          accessibilityRole="button"
          onPress={props.onClose}
          style={[localStyles.secondaryBtn, { borderColor: colors.divider }]}
        >
          <Text style={{ color: colors.text, fontSize: FontSize.sm, fontWeight: '700' }}>{i18n.t('common.close', { defaultValue: "Fermer" }) }</Text>
        </TouchableOpacity>
      </ModalShell>
    );
  }

  return <TapToPayModalInner {...props} />;
}

const localStyles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(2, 6, 23, 0.72)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: Spacing.md,
  },
  card: {
    width: '100%',
    maxWidth: 420,
    borderRadius: BorderRadius.lg,
    borderWidth: 1,
    padding: Spacing.lg,
    gap: Spacing.md,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  eyebrow: {
    fontSize: 12,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  amount: {
    fontSize: 30,
    fontWeight: '800',
    marginTop: 2,
  },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  testBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: Spacing.sm,
    paddingVertical: 6,
    borderRadius: BorderRadius.md,
    borderWidth: 1,
  },
  hero: {
    borderRadius: BorderRadius.md,
    borderWidth: 1,
    padding: Spacing.lg,
    alignItems: 'center',
    gap: Spacing.sm,
  },
  nfcCircle: {
    width: 78,
    height: 78,
    borderRadius: 39,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroTitle: {
    fontSize: FontSize.md,
    fontWeight: '800',
    textAlign: 'center',
  },
  heroSub: {
    fontSize: FontSize.sm,
    lineHeight: 20,
    textAlign: 'center',
  },
  stepsList: {
    gap: 8,
    paddingHorizontal: 2,
  },
  stepRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  actions: {
    gap: Spacing.sm,
  },
  primaryBtn: {
    minHeight: 48,
    borderRadius: BorderRadius.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  primaryBtnText: {
    color: '#FFFFFF',
    fontSize: FontSize.sm,
    fontWeight: '800',
  },
  secondaryBtn: {
    minHeight: 46,
    borderRadius: BorderRadius.md,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
