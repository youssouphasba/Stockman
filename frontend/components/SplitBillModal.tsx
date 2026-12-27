import React, { useEffect, useMemo, useState } from 'react';
import { Linking, Modal, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../contexts/ThemeContext';
import { useAuth } from '../contexts/AuthContext';
import { formatUserCurrency } from '../utils/format';
import { BorderRadius, FontSize, Spacing } from '../constants/theme';
import KeyboardOverlay from './KeyboardOverlay';
import {
  initialGuestCount,
  splitMethodChoices,
  type RestaurantPaymentMethod,
  type RestaurantPaymentOptions,
} from '../../shared/restaurant';
import i18n from '../services/i18n';

export type SplitPaymentEntry = {
  method: RestaurantPaymentMethod;
  amount: number;
  client_payment_id?: string;
  reference?: string;
  guest_index?: number;
};

type CartLineLike = {
  cartKey: string;
  product: { name: string; selling_price: number };
  quantity: number;
  discountType?: 'percentage' | 'fixed';
  discountValue?: number;
};

type Props = {
  visible: boolean;
  /** Total de l'addition. */
  totalAmount: number;
  /** Déjà encaissé en règlements partiels (table encore ouverte). */
  paidAmount?: number;
  /** Couverts de la table : les parts sont initialisées à ce nombre. */
  covers?: number;
  cart: CartLineLike[];
  loading?: boolean;
  /** Wave/Orange Money seulement si Sénégal + configurés (décision serveur). */
  paymentOptions?: RestaurantPaymentOptions | null;
  onClose: () => void;
  /** Encaisser les parts cochées ; si le reste dû tombe à zéro, la table se clôture. */
  onConfirm: (payments: SplitPaymentEntry[]) => void;
  /** QR Orange Money pour le montant exact d'une part (code marchand configuré). */
  onOrangeMoneyQr?: (payments: SplitPaymentEntry[]) => void;
  /** QR Wave pour le montant exact des parts Wave cochées (clé Wave Business connectée). */
  onWaveQr?: (payments: SplitPaymentEntry[]) => void;
};

const round2 = (value: number) => Math.round(value * 100) / 100;

export default function SplitBillModal({
  visible,
  totalAmount,
  paidAmount = 0,
  covers,
  cart,
  loading = false,
  paymentOptions,
  onClose,
  onConfirm,
  onOrangeMoneyQr,
  onWaveQr,
}: Props) {
  const { colors } = useTheme();
  const { user } = useAuth();
  const methods = useMemo(() => splitMethodChoices(paymentOptions), [paymentOptions]);
  const [tab, setTab] = useState<'equal' | 'amounts' | 'items'>('equal');
  const [guestCount, setGuestCount] = useState(2);
  const [shareMethods, setShareMethods] = useState<RestaurantPaymentMethod[]>([]);
  // Parts cochées = encaissées maintenant ; les autres restent dues, table ouverte.
  const [payNow, setPayNow] = useState<boolean[]>([]);
  const [manualRows, setManualRows] = useState<{ method: RestaurantPaymentMethod; amount: string; payNow: boolean }[]>([]);
  // Par plats : chaque ligne est attribuée à un convive (toucher pour changer).
  const [lineGuest, setLineGuest] = useState<Record<string, number>>({});
  const [reference, setReference] = useState('');

  const roundedTotal = useMemo(() => round2(totalAmount), [totalAmount]);
  const alreadyPaid = useMemo(() => round2(paidAmount), [paidAmount]);
  const remaining = useMemo(() => Math.max(0, round2(roundedTotal - alreadyPaid)), [roundedTotal, alreadyPaid]);

  useEffect(() => {
    if (!visible) return;
    const count = initialGuestCount(covers);
    setTab('equal');
    setGuestCount(count);
    setShareMethods(Array.from({ length: count }, () => 'cash' as RestaurantPaymentMethod));
    setPayNow(Array.from({ length: count }, (_, idx) => idx === 0));
    const half = round2(remaining / 2);
    setManualRows([
      { method: 'cash', amount: String(half), payNow: true },
      { method: 'cash', amount: String(round2(remaining - half)), payNow: false },
    ]);
    setLineGuest(Object.fromEntries(cart.map((item, idx) => [item.cartKey, idx % count])));
    setReference('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const ensureShareState = (count: number) => {
    setShareMethods((prev) => Array.from({ length: count }, (_, idx) => prev[idx] || 'cash'));
    setPayNow((prev) => Array.from({ length: count }, (_, idx) => prev[idx] ?? idx === 0));
  };

  const changeGuestCount = (count: number) => {
    const next = Math.max(2, Math.min(12, count));
    setGuestCount(next);
    ensureShareState(next);
  };

  const equalShares = useMemo(() => {
    const baseShare = Math.floor((remaining / guestCount) * 100) / 100;
    return Array.from({ length: guestCount }, (_, idx) => ({
      method: shareMethods[idx] || 'cash',
      amount: idx === guestCount - 1 ? round2(remaining - baseShare * (guestCount - 1)) : baseShare,
      payNow: Boolean(payNow[idx]),
      guest_index: idx,
    }));
  }, [guestCount, remaining, shareMethods, payNow]);

  const lineTotalForItem = (item: CartLineLike) => {
    let unitPrice = item.product.selling_price;
    if (item.discountType === 'percentage' && item.discountValue) {
      unitPrice = unitPrice * (1 - item.discountValue / 100);
    } else if (item.discountType === 'fixed' && item.discountValue) {
      unitPrice = Math.max(0, unitPrice - item.discountValue);
    }
    return round2(unitPrice * item.quantity);
  };

  const itemShares = useMemo(() => {
    const totals = Array.from({ length: guestCount }, () => 0);
    cart.forEach((item) => {
      const guest = Math.max(0, Math.min(guestCount - 1, lineGuest[item.cartKey] ?? 0));
      totals[guest] = round2(totals[guest] + lineTotalForItem(item));
    });
    // Frais/service/pourboire et déjà-encaissé : l'écart va sur la première part
    // pour que la somme des parts égale exactement le reste dû.
    const diff = round2(remaining - totals.reduce((sum, value) => sum + value, 0));
    if (totals.length > 0 && Math.abs(diff) > 0.01) totals[0] = Math.max(0, round2(totals[0] + diff));
    return totals.map((amount, idx) => ({
      method: shareMethods[idx] || 'cash',
      amount,
      payNow: Boolean(payNow[idx]),
      guest_index: idx,
    }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cart, guestCount, lineGuest, remaining, shareMethods, payNow]);

  const manualShares = useMemo(
    () =>
      manualRows.map((row, idx) => ({
        method: row.method,
        amount: Math.max(0, round2(parseFloat(row.amount.replace(',', '.')) || 0)),
        payNow: row.payNow,
        guest_index: idx,
      })),
    [manualRows],
  );

  const shares = tab === 'equal' ? equalShares : tab === 'items' ? itemShares : manualShares;
  const selected = shares.filter((share) => share.payNow && share.amount > 0);
  const selectedSum = round2(selected.reduce((sum, share) => sum + share.amount, 0));
  const remainingAfter = Math.max(0, round2(remaining - selectedSum));
  const manualSum = round2(manualShares.reduce((sum, share) => sum + share.amount, 0));
  const manualDiff = round2(remaining - manualSum);
  const canConfirm =
    !loading &&
    remaining > 0 &&
    selected.length > 0 &&
    selectedSum <= remaining + 0.01 &&
    (tab !== 'amounts' || Math.abs(manualDiff) < 0.01);

  const buildPayments = (): SplitPaymentEntry[] =>
    selected.map((share) => ({
      method: share.method,
      amount: share.amount,
      guest_index: share.guest_index,
      client_payment_id: `split-${Date.now()}-${share.guest_index}-${Math.random().toString(36).slice(2, 8)}`,
      reference: reference.trim() || undefined,
    }));

  const handleConfirm = () => {
    if (!canConfirm) return;
    onConfirm(buildPayments());
  };

  const wave = paymentOptions?.wave;
  const orangeMoney = paymentOptions?.orange_money;
  const selectedHasOrangeMoney = selected.some((share) => share.method === 'orange_money');
  const selectedHasWave = selected.some((share) => share.method === 'wave');
  // Le QR Wave encaisse exactement les parts cochées : elles doivent toutes être Wave.
  const selectedAllWave = selected.length > 0 && selected.every((share) => share.method === 'wave');

  if (!visible) return null;

  const renderMethodChips = (value: RestaurantPaymentMethod, onPick: (method: RestaurantPaymentMethod) => void) => (
    <View style={styles.methodsWrap}>
      {methods.map((m) => {
        const active = value === m.key;
        return (
          <TouchableOpacity
            key={m.key}
            onPress={() => onPick(m.key)}
            style={[
              styles.methodChip,
              {
                backgroundColor: active ? colors.primary + '22' : 'transparent',
                borderColor: active ? colors.primary : colors.glassBorder,
              },
            ]}
          >
            <Text style={{ color: active ? colors.primary : colors.textMuted, fontSize: 11, fontWeight: '700' }}>{m.label}</Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );

  const renderShareRow = (
    share: { method: RestaurantPaymentMethod; amount: number; payNow: boolean; guest_index: number },
    onMethod: (method: RestaurantPaymentMethod) => void,
    onTogglePayNow: () => void,
  ) => (
    <View
      key={share.guest_index}
      style={[
        styles.shareRow,
        {
          backgroundColor: share.payNow ? colors.primary + '14' : colors.glass,
          borderColor: share.payNow ? colors.primary : colors.glassBorder,
        },
      ]}
    >
      <View style={styles.rowBetween}>
        <TouchableOpacity onPress={onTogglePayNow} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Ionicons
            name={share.payNow ? 'checkbox' : 'square-outline'}
            size={20}
            color={share.payNow ? colors.primary : colors.textMuted}
          />
          <Text style={{ color: colors.text, fontWeight: '700', fontSize: FontSize.sm }}>
            Convive {share.guest_index + 1}
          </Text>
        </TouchableOpacity>
        <Text style={{ color: colors.primary, fontWeight: '800', fontSize: FontSize.sm }}>
          {formatUserCurrency(share.amount, user)}
        </Text>
      </View>
      {renderMethodChips(share.method, onMethod)}
    </View>
  );

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardOverlay style={styles.backdrop}>
        <View style={[styles.card, { backgroundColor: colors.bgMid, borderColor: colors.glassBorder }]}>
          <View style={styles.header}>
            <View>
              <Text style={[styles.title, { color: colors.text }]}>{i18n.t('split_bill.partager_l_addition', { defaultValue: "Partager l'addition" }) }</Text>
              <Text style={{ color: colors.primary, fontWeight: '800', fontSize: FontSize.md, marginTop: 2 }}>
                Reste dû : {formatUserCurrency(remaining, user)}
              </Text>
              <Text style={{ color: colors.textMuted, fontSize: FontSize.xs, marginTop: 2 }}>
                Addition {formatUserCurrency(roundedTotal, user)}
                {alreadyPaid > 0 ? i18n.t('split_bill.deja_encaisse', { amount: formatUserCurrency(alreadyPaid, user), defaultValue: " · déjà encaissé {{amount}}" }) : ''}
                {i18n.t('split_bill.cochez_les_parts_a_encaisser_maintenant_la_table_reste_o', { defaultValue: "· cochez les parts à encaisser maintenant, la table reste ouverte" })}
              </Text>
            </View>
            <TouchableOpacity onPress={onClose} style={{ padding: 4 }}>
              <Ionicons name="close" size={22} color={colors.text} />
            </TouchableOpacity>
          </View>

          <View style={styles.tabsRow}>
            {[
              { id: 'equal' as const, label: i18n.t('split_bill.parts_egales', { defaultValue: "Parts égales" }) },
              { id: 'amounts' as const, label: 'Montants' },
              { id: 'items' as const, label: i18n.t('split_bill.par_plats', { defaultValue: "Par plats" }) },
            ].map((item) => {
              const active = tab === item.id;
              return (
                <TouchableOpacity
                  key={item.id}
                  onPress={() => setTab(item.id)}
                  style={[
                    styles.tabBtn,
                    {
                      backgroundColor: active ? colors.primary : colors.glass,
                      borderColor: active ? colors.primary : colors.glassBorder,
                    },
                  ]}
                >
                  <Text style={{ color: active ? '#fff' : colors.text, fontWeight: '700', fontSize: FontSize.xs }}>
                    {item.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          <ScrollView style={{ maxHeight: 380 }} contentContainerStyle={{ gap: Spacing.md, paddingBottom: Spacing.sm }}>
            {tab !== 'amounts' && (
              <View style={styles.rowBetween}>
                <Text style={{ color: colors.text, fontWeight: '700', fontSize: FontSize.sm }}>{i18n.t('split_bill.nombre_de_convives', { defaultValue: "Nombre de convives" }) }</Text>
                <View style={styles.stepper}>
                  <TouchableOpacity
                    onPress={() => changeGuestCount(guestCount - 1)}
                    style={[styles.stepBtn, { backgroundColor: colors.glass, borderColor: colors.glassBorder }]}
                  >
                    <Text style={{ color: colors.text, fontWeight: '800', fontSize: 16 }}>−</Text>
                  </TouchableOpacity>
                  <Text style={{ color: colors.text, fontWeight: '800', fontSize: 16, minWidth: 28, textAlign: 'center' }}>{guestCount}</Text>
                  <TouchableOpacity
                    onPress={() => changeGuestCount(guestCount + 1)}
                    style={[styles.stepBtn, { backgroundColor: colors.glass, borderColor: colors.glassBorder }]}
                  >
                    <Text style={{ color: colors.text, fontWeight: '800', fontSize: 16 }}>+</Text>
                  </TouchableOpacity>
                </View>
              </View>
            )}

            {tab === 'equal' &&
              equalShares.map((share) =>
                renderShareRow(
                  share,
                  (method) =>
                    setShareMethods((prev) => {
                      const next = [...prev];
                      next[share.guest_index] = method;
                      return next;
                    }),
                  () =>
                    setPayNow((prev) => {
                      const next = [...prev];
                      next[share.guest_index] = !next[share.guest_index];
                      return next;
                    }),
                ),
              )}

            {tab === 'amounts' && (
              <View style={{ gap: Spacing.sm }}>
                {manualRows.map((row, idx) => (
                  <View key={idx} style={[styles.shareRow, { backgroundColor: colors.glass, borderColor: colors.glassBorder }]}>
                    <View style={styles.rowBetween}>
                      <TouchableOpacity
                        onPress={() => setManualRows((prev) => prev.map((r, i) => (i === idx ? { ...r, payNow: !r.payNow } : r)))}
                        style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}
                      >
                        <Ionicons name={row.payNow ? 'checkbox' : 'square-outline'} size={20} color={row.payNow ? colors.primary : colors.textMuted} />
                        <Text style={{ color: colors.text, fontWeight: '700', fontSize: FontSize.sm }}>Règlement {idx + 1}</Text>
                      </TouchableOpacity>
                      {manualRows.length > 2 && (
                        <TouchableOpacity onPress={() => setManualRows((prev) => prev.filter((_, i) => i !== idx))}>
                          <Ionicons name="trash-outline" size={16} color={colors.danger} />
                        </TouchableOpacity>
                      )}
                    </View>
                    {renderMethodChips(row.method, (method) =>
                      setManualRows((prev) => prev.map((r, i) => (i === idx ? { ...r, method } : r))),
                    )}
                    <TextInput
                      value={row.amount}
                      onChangeText={(val) => setManualRows((prev) => prev.map((r, i) => (i === idx ? { ...r, amount: val } : r)))}
                      keyboardType="numeric"
                      placeholder={i18n.t('common.amount', { defaultValue: "Montant" })}
                      placeholderTextColor={colors.textMuted}
                      style={[styles.amountInput, { color: colors.text, borderColor: colors.glassBorder, backgroundColor: colors.inputBg }]}
                    />
                  </View>
                ))}
                <TouchableOpacity
                  onPress={() => setManualRows((prev) => [...prev, { method: 'cash', amount: String(Math.max(0, manualDiff)), payNow: false }])}
                  style={[styles.addBtn, { borderColor: colors.glassBorder }]}
                >
                  <Ionicons name="add" size={16} color={colors.primary} />
                  <Text style={{ color: colors.primary, fontWeight: '700', fontSize: FontSize.xs }}>{i18n.t('split_bill.ajouter_un_reglement', { defaultValue: "Ajouter un règlement" }) }</Text>
                </TouchableOpacity>
                <Text style={{ color: Math.abs(manualDiff) < 0.01 ? colors.success : colors.warning, fontWeight: '700', fontSize: FontSize.xs, textAlign: 'right' }}>
                  {Math.abs(manualDiff) < 0.01
                    ? i18n.t('split_bill.les_reglements_couvrent_le_reste_du', { defaultValue: "Les règlements couvrent le reste dû" })
                    : manualDiff > 0
                      ? i18n.t('split_bill.reste_a_repartir', { amount: formatUserCurrency(manualDiff, user), defaultValue: "Reste à répartir : {{amount}}" })
                      : i18n.t('split_bill.excedent', { amount: formatUserCurrency(Math.abs(manualDiff), user), defaultValue: "Excédent : {{amount}}" })}
                </Text>
              </View>
            )}

            {tab === 'items' && (
              <View style={{ gap: Spacing.sm }}>
                <Text style={{ color: colors.textSecondary, fontSize: FontSize.xs }}>
                  Touchez un plat pour l'attribuer au convive suivant.
                </Text>
                {cart.map((item) => {
                  const guest = lineGuest[item.cartKey] ?? 0;
                  return (
                    <TouchableOpacity
                      key={item.cartKey}
                      onPress={() => setLineGuest((prev) => ({ ...prev, [item.cartKey]: (guest + 1) % guestCount }))}
                      style={[styles.itemRow, { backgroundColor: colors.glass, borderColor: colors.glassBorder }]}
                    >
                      <Text style={{ color: colors.primary, fontWeight: '800', fontSize: FontSize.xs }}>C{guest + 1}</Text>
                      <Text style={{ color: colors.text, flex: 1, fontSize: FontSize.sm }} numberOfLines={1}>
                        {item.quantity} × {item.product.name}
                      </Text>
                      <Text style={{ color: colors.text, fontWeight: '700', fontSize: FontSize.sm }}>
                        {formatUserCurrency(lineTotalForItem(item), user)}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
                {itemShares.map((share) =>
                  renderShareRow(
                    share,
                    (method) =>
                      setShareMethods((prev) => {
                        const next = [...prev];
                        next[share.guest_index] = method;
                        return next;
                      }),
                    () =>
                      setPayNow((prev) => {
                        const next = [...prev];
                        next[share.guest_index] = !next[share.guest_index];
                        return next;
                      }),
                  ),
                )}
              </View>
            )}

            {(selectedHasWave || selectedHasOrangeMoney) && (
              <View style={{ gap: 6 }}>
                {selectedHasWave && wave?.available && (
                  <Text style={{ color: colors.textSecondary, fontSize: FontSize.xs }}>
                    Wave{wave.phone ? ` · ${wave.phone}` : ''}
                    {wave.link ? i18n.t('split_bill.lien_de_paiement_configure', { defaultValue: "· lien de paiement configuré" }) : ''}
                  </Text>
                )}
                {selectedHasWave && wave?.qr_available && !selectedAllWave ? (
                  <Text style={{ color: colors.textSecondary, fontSize: FontSize.xs }}>
                    QR Wave : cochez uniquement des parts Wave pour générer le QR code du montant exact.
                  </Text>
                ) : null}
                {selectedHasWave && wave?.link && !wave?.qr_available ? (
                  <TouchableOpacity onPress={() => void Linking.openURL(wave.link as string)} style={[styles.addBtn, { borderColor: colors.glassBorder }]}>
                    <Text style={{ color: colors.primary, fontWeight: '700', fontSize: FontSize.xs }}>{i18n.t('split_bill.ouvrir_le_lien_wave', { defaultValue: "Ouvrir le lien Wave" }) }</Text>
                  </TouchableOpacity>
                ) : null}
                {selectedHasOrangeMoney && orangeMoney?.available && (
                  <Text style={{ color: colors.textSecondary, fontSize: FontSize.xs }}>
                    Orange Money
                    {orangeMoney.merchant_code ? i18n.t('split_bill.code_marchand', { code: orangeMoney.merchant_code, defaultValue: " · code marchand {{code}}" }) : orangeMoney.phone ? ` · ${orangeMoney.phone}` : ''}
                  </Text>
                )}
                <TextInput
                  value={reference}
                  onChangeText={setReference}
                  placeholder={i18n.t('split_bill.reference_wave_orange_money_optionnel', { defaultValue: "Référence Wave / Orange Money (optionnel)" })}
                  placeholderTextColor={colors.textMuted}
                  style={[styles.amountInput, { color: colors.text, borderColor: colors.glassBorder, backgroundColor: colors.inputBg }]}
                />
              </View>
            )}
          </ScrollView>

          {selectedAllWave && wave?.qr_available && onWaveQr ? (
            <TouchableOpacity
              onPress={() => canConfirm && onWaveQr(buildPayments())}
              disabled={!canConfirm}
              style={[styles.confirmBtn, { backgroundColor: '#1DC3FF', opacity: canConfirm ? 1 : 0.45 }]}
            >
              <Ionicons name="qr-code-outline" size={20} color="#06202E" />
              <Text style={[styles.confirmBtnText, { color: '#06202E' }]}>
                QR Wave · {formatUserCurrency(selectedSum, user)}
              </Text>
            </TouchableOpacity>
          ) : null}

          {selectedHasOrangeMoney && orangeMoney?.qr_available && onOrangeMoneyQr ? (
            <TouchableOpacity
              onPress={() => canConfirm && onOrangeMoneyQr(buildPayments())}
              disabled={!canConfirm}
              style={[styles.confirmBtn, { backgroundColor: '#FF7900', opacity: canConfirm ? 1 : 0.45 }]}
            >
              <Ionicons name="qr-code-outline" size={20} color="#fff" />
              <Text style={styles.confirmBtnText}>
                QR Orange Money · {formatUserCurrency(selectedSum, user)}
              </Text>
            </TouchableOpacity>
          ) : null}

          <TouchableOpacity
            onPress={handleConfirm}
            disabled={!canConfirm}
            style={[styles.confirmBtn, { backgroundColor: colors.success, opacity: canConfirm ? 1 : 0.45 }]}
          >
            <Ionicons name="checkmark-circle-outline" size={20} color="#fff" />
            <Text style={styles.confirmBtnText}>
              {remainingAfter > 0
                ? i18n.t('split_bill.encaisser_reste_du', { amount: formatUserCurrency(selectedSum, user), remaining: formatUserCurrency(remainingAfter, user), defaultValue: "Encaisser {{amount}} · reste dû {{remaining}}" })
                : i18n.t('split_bill.encaisser_et_cloturer', { amount: formatUserCurrency(selectedSum, user), defaultValue: "Encaisser {{amount}} et clôturer" })}
            </Text>
          </TouchableOpacity>
        </View>
      </KeyboardOverlay>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'flex-end' },
  card: { borderTopLeftRadius: BorderRadius.xl, borderTopRightRadius: BorderRadius.xl, borderWidth: 1, padding: Spacing.lg, gap: Spacing.md, maxHeight: '88%' },
  header: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between' },
  title: { fontSize: FontSize.lg, fontWeight: '800' },
  tabsRow: { flexDirection: 'row', gap: 8 },
  tabBtn: { flex: 1, paddingVertical: 8, borderRadius: BorderRadius.md, borderWidth: 1, alignItems: 'center' },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  stepBtn: { width: 32, height: 32, borderRadius: 10, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  shareRow: { borderRadius: BorderRadius.md, borderWidth: 1, padding: Spacing.sm, gap: 8 },
  methodsWrap: { flexDirection: 'row', gap: 6, flexWrap: 'wrap' },
  methodChip: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: BorderRadius.full, borderWidth: 1 },
  amountInput: { borderWidth: 1, borderRadius: BorderRadius.sm, paddingHorizontal: 10, paddingVertical: 8, fontSize: FontSize.sm, fontWeight: '700' },
  addBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, borderWidth: 1, borderStyle: 'dashed', borderRadius: BorderRadius.md, paddingVertical: 10 },
  itemRow: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: Spacing.sm, borderRadius: BorderRadius.md, borderWidth: 1 },
  confirmBtn: { borderRadius: BorderRadius.lg, paddingVertical: 14, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8 },
  confirmBtnText: { color: '#fff', fontSize: FontSize.md, fontWeight: '800' },
});
