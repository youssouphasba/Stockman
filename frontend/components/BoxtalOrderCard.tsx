import React, { useState } from 'react';
import { ActivityIndicator, Alert, Linking, Modal, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { useTheme } from '../contexts/ThemeContext';
import { BorderRadius, FontSize, Spacing } from '../constants/theme';
import { ecommerce } from '../services/api';
import {
  boxtalDelivery,
  boxtalDestination,
  boxtalState,
  canCancelBoxtal,
  canCreateBoxtalReturn,
  canShipWithBoxtal,
  decimalInput,
  parseDecimal,
} from '../utils/boxtalShipping';
import { OrderActionButton } from './EcommerceOrderUi';
import KeyboardOverlay from './KeyboardOverlay';

type Props = {
  order: any;
  styles: Record<string, any>;
  formatAmount: (amount: number) => string;
  onUpdated: (order: any) => void;
};

// Carte livraison Boxtal d'une commande : offre choisie par le client, destination, frais,
// état, suivi et étiquette. Les gestes créent l'étiquette (ou le retour) sur le compte
// Boxtal du commerçant, actualisent le suivi ou annulent l'expédition avant le départ.
export default function BoxtalOrderCard({ order, styles, formatAmount, onUpdated }: Props) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const delivery = boxtalDelivery(order);
  const [modalKind, setModalKind] = useState<'ship' | 'return' | null>(null);
  const [dims, setDims] = useState({ weight_kg: '', length_cm: '', width_cm: '', height_cm: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!delivery) return null;
  const state = boxtalState(delivery);
  const fee = order.delivery_fee ?? delivery.fee ?? 0;
  const lastEvent = (delivery.events || []).filter((event) => event.label || event.message).slice(-1)[0];

  // Les actions renvoient la commande mise à jour, parfois enveloppée ; sinon elle est relue.
  async function applyResult(result: any) {
    const updated = result?.order?.order_id ? result.order : result?.order_id ? result : await ecommerce.getOrder(order.order_id);
    onUpdated(updated);
    return updated;
  }

  async function openUrl(url?: string | null) {
    if (!url) throw new Error(t('boxtal_ship.label_error'));
    await Linking.openURL(url);
  }

  async function openLabel() {
    try {
      if (delivery?.label_url) await openUrl(delivery.label_url);
      else await openUrl((await ecommerce.getBoxtalLabel(order.order_id)).label_url);
    } catch (err: any) {
      Alert.alert(t('boxtal_ship.title'), err?.message || t('boxtal_ship.label_error'));
    }
  }

  async function refresh() {
    try {
      await applyResult(await ecommerce.refreshBoxtal(order.order_id));
    } catch (err: any) {
      Alert.alert(t('boxtal_ship.title'), err?.message || t('boxtal_ship.refresh_error'));
    }
  }

  function confirmCancel() {
    Alert.alert(t('boxtal_ship.cancel_title'), t('boxtal_ship.cancel_desc'), [
      { text: t('boxtal_ship.cancel'), style: 'cancel' },
      {
        text: t('boxtal_ship.cancel_confirm'),
        style: 'destructive',
        onPress: async () => {
          try {
            await applyResult(await ecommerce.cancelBoxtal(order.order_id));
            Alert.alert(t('boxtal_ship.title'), t('boxtal_ship.cancelled'));
          } catch (err: any) {
            Alert.alert(t('boxtal_ship.title'), err?.message || t('boxtal_ship.cancel_error'));
          }
        },
      },
    ]);
  }

  function openModal(kind: 'ship' | 'return') {
    setDims({
      weight_kg: decimalInput(delivery?.parcel?.weight_kg),
      length_cm: decimalInput(delivery?.parcel?.length_cm),
      width_cm: decimalInput(delivery?.parcel?.width_cm),
      height_cm: decimalInput(delivery?.parcel?.height_cm),
    });
    setError(null);
    setModalKind(kind);
  }

  async function submitModal() {
    if (!modalKind || busy) return;
    const payload = {
      weight_kg: parseDecimal(dims.weight_kg),
      length_cm: parseDecimal(dims.length_cm),
      width_cm: parseDecimal(dims.width_cm),
      height_cm: parseDecimal(dims.height_cm),
    };
    if (Object.values(payload).some((value) => value === null || value <= 0)) {
      setError(t('boxtal_ship.invalid_dimensions'));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const data = payload as { weight_kg: number; length_cm: number; width_cm: number; height_cm: number };
      const result = modalKind === 'ship'
        ? await ecommerce.shipWithBoxtal(order.order_id, data)
        : await ecommerce.returnWithBoxtal(order.order_id, data);
      await applyResult(result);
      setModalKind(null);
      Alert.alert(t('boxtal_ship.title'), t(modalKind === 'ship' ? 'boxtal_ship.label_created' : 'boxtal_ship.return_created'));
    } catch (err: any) {
      setError(err?.message || t(modalKind === 'ship' ? 'boxtal_ship.ship_error' : 'boxtal_ship.return_error'));
    } finally {
      setBusy(false);
    }
  }

  const dimField = (label: string, field: keyof typeof dims) => (
    <View style={{ flex: 1, minWidth: 120 }}>
      <Text style={[styles.infoCardText, { fontWeight: '600', marginBottom: 4 }]}>{label}</Text>
      <TextInput
        style={[styles.formInput || styles.input, { marginBottom: 0 }]}
        value={dims[field]}
        onChangeText={(value) => setDims((current) => ({ ...current, [field]: value }))}
        keyboardType="decimal-pad"
        accessibilityLabel={label}
        placeholderTextColor={colors.textMuted}
      />
    </View>
  );

  return (
    <View style={[styles.infoCard, { marginTop: Spacing.md }]}>
      <Text style={styles.infoCardTitle}>{t('boxtal_ship.title')}</Text>
      {delivery.offer_label ? <Text style={styles.infoCardText}>{t('boxtal_ship.offer', { offer: delivery.offer_label })}</Text> : null}
      <Text style={styles.infoCardText}>{boxtalDestination(delivery)}</Text>
      <Text style={styles.infoCardText}>{fee > 0 ? t('boxtal_ship.fee', { amount: formatAmount(fee) }) : t('boxtal_ship.fee_free')}</Text>
      <Text style={[styles.infoCardText, { fontWeight: '700', color: state.tone === 'success' ? colors.success : state.tone === 'warning' ? colors.warning : colors.text }]}>{state.label}</Text>
      {delivery.tracking_code ? <Text style={styles.infoCardText}>{t('boxtal_ship.tracking', { code: delivery.tracking_code })}</Text> : null}
      {delivery.tracking_code || delivery.tracking_url ? <Text style={styles.infoCardText}>{t('boxtal_ship.customer_tracking_email')}</Text> : null}
      {lastEvent ? <Text style={styles.infoCardText}>{lastEvent.label || lastEvent.message}</Text> : null}
      {delivery.return?.tracking_code ? <Text style={styles.infoCardText}>{t('boxtal_ship.return_tracking', { code: delivery.return.tracking_code })}</Text> : null}
      {delivery.error ? <Text style={[styles.infoCardText, { color: colors.danger }]}>{delivery.error}</Text> : null}
      {delivery.return?.error ? <Text style={[styles.infoCardText, { color: colors.danger }]}>{delivery.return.error}</Text> : null}

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm, marginTop: Spacing.sm }}>
        {canShipWithBoxtal(order) ? (
          <OrderActionButton color={colors.primary} variant="primary" icon="cube-outline" label={t('boxtal_ship.create_label')} onPress={() => openModal('ship')} />
        ) : null}
        {delivery.status !== 'cancelled' && (delivery.label_url || delivery.status === 'label_created' || delivery.boxtal_order_id) ? (
          <OrderActionButton color={colors.primary} icon="document-text-outline" label={t('boxtal_ship.open_label')} onPress={openLabel} />
        ) : null}
        {delivery.status !== 'cancelled' && delivery.tracking_url ? (
          <OrderActionButton
            color={colors.primary}
            icon="open-outline"
            label={t('boxtal_ship.tracking_link')}
            onPress={async () => {
              try { await openUrl(delivery.tracking_url); } catch { Alert.alert(t('boxtal_ship.title'), t('boxtal_ship.open_link_error')); }
            }}
          />
        ) : null}
        {delivery.status !== 'cancelled' ? (
          <OrderActionButton color={colors.primary} icon="refresh-outline" label={t('boxtal_ship.refresh')} onPress={refresh} />
        ) : null}
        {canCreateBoxtalReturn(order) ? (
          <OrderActionButton color={colors.primary} icon="arrow-undo-outline" label={t('boxtal_ship.create_return')} onPress={() => openModal('return')} />
        ) : null}
        {delivery.return?.tracking_url ? (
          <OrderActionButton
            color={colors.primary}
            icon="open-outline"
            label={t('boxtal_ship.tracking_link')}
            onPress={async () => {
              try { await openUrl(delivery.return?.tracking_url); } catch { Alert.alert(t('boxtal_ship.title'), t('boxtal_ship.open_link_error')); }
            }}
          />
        ) : null}
        {delivery.return?.label_url ? (
          <OrderActionButton
            color={colors.primary}
            icon="document-text-outline"
            label={t('boxtal_ship.open_return')}
            onPress={async () => {
              try { await openUrl(delivery.return?.label_url); } catch { Alert.alert(t('boxtal_ship.title'), t('boxtal_ship.label_error')); }
            }}
          />
        ) : null}
        {canCancelBoxtal(order) ? (
          <OrderActionButton color={colors.danger} variant="subtle" icon="close-circle-outline" label={t('boxtal_ship.cancel_shipment')} onPress={confirmCancel} />
        ) : null}
      </View>

      {modalKind ? (
        <Modal visible animationType="slide" transparent onRequestClose={() => setModalKind(null)}>
          <KeyboardOverlay style={styles.modalOverlay}>
            <View style={styles.modalContent}>
              <View style={styles.modalHeader}>
                <View>
                  <Text style={styles.modalTitle}>{t(modalKind === 'ship' ? 'boxtal_ship.ship_title' : 'boxtal_ship.return_title')}</Text>
                  <Text style={styles.modalSubtitle}>{order.order_number}</Text>
                </View>
                <TouchableOpacity onPress={() => setModalKind(null)} accessibilityLabel={t('boxtal_ship.cancel')}>
                  <Ionicons name="close" size={24} color={colors.text} />
                </TouchableOpacity>
              </View>
              <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
                <Text style={styles.infoCardText}>{t(modalKind === 'ship' ? 'boxtal_ship.ship_desc' : 'boxtal_ship.return_desc')}</Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm, marginTop: Spacing.md }}>
                  {dimField(t('boxtal_ship.weight_kg'), 'weight_kg')}
                  {dimField(t('boxtal_ship.length_cm'), 'length_cm')}
                  {dimField(t('boxtal_ship.width_cm'), 'width_cm')}
                  {dimField(t('boxtal_ship.height_cm'), 'height_cm')}
                </View>
                {error ? <Text style={[styles.infoCardText, { color: colors.danger, marginTop: Spacing.md }]}>{error}</Text> : null}
                <TouchableOpacity
                  accessibilityRole="button"
                  disabled={busy}
                  onPress={() => void submitModal()}
                  style={{ minHeight: 48, marginTop: Spacing.lg, borderRadius: BorderRadius.md, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: Spacing.sm }}
                >
                  {busy ? <ActivityIndicator color="#FFFFFF" /> : <Ionicons name="cube-outline" size={18} color="#FFFFFF" />}
                  <Text style={{ color: '#FFFFFF', fontSize: FontSize.sm, fontWeight: '700' }}>{t(modalKind === 'ship' ? 'boxtal_ship.confirm_ship' : 'boxtal_ship.confirm_return')}</Text>
                </TouchableOpacity>
              </ScrollView>
            </View>
          </KeyboardOverlay>
        </Modal>
      ) : null}
    </View>
  );
}
