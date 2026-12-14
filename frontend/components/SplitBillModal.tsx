import React, { useEffect, useMemo, useState } from 'react';
import { Modal, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../contexts/ThemeContext';
import { useAuth } from '../contexts/AuthContext';
import { formatUserCurrency } from '../utils/format';
import { BorderRadius, FontSize, Spacing } from '../constants/theme';
import KeyboardOverlay from './KeyboardOverlay';

export type SplitPaymentEntry = {
  method: string;
  amount: number;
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
  totalAmount: number;
  cart: CartLineLike[];
  loading?: boolean;
  onClose: () => void;
  onConfirm: (payments: SplitPaymentEntry[]) => void;
};

const METHODS = [
  { key: 'cash', label: 'Espèces' },
  { key: 'mobile_money', label: 'Mobile Money' },
  { key: 'card', label: 'Carte' },
];

export default function SplitBillModal({
  visible,
  totalAmount,
  cart,
  loading = false,
  onClose,
  onConfirm,
}: Props) {
  const { colors } = useTheme();
  const { user } = useAuth();
  const [tab, setTab] = useState<'equal' | 'amounts' | 'items'>('equal');
  const [guestCount, setGuestCount] = useState(2);
  const [equalMethods, setEqualMethods] = useState<string[]>(['cash', 'cash']);
  const [manualRows, setManualRows] = useState<{ method: string; amount: string }[]>([
    { method: 'cash', amount: '' },
    { method: 'mobile_money', amount: '' },
  ]);
  const [selectedLines, setSelectedLines] = useState<Record<string, boolean>>({});
  const [guestItemsMethod, setGuestItemsMethod] = useState('cash');
  const [remainderItemsMethod, setRemainderItemsMethod] = useState('mobile_money');

  const roundedTotal = useMemo(() => Math.round(totalAmount * 100) / 100, [totalAmount]);

  useEffect(() => {
    if (!visible) return;
    setTab('equal');
    setGuestCount(2);
    setEqualMethods(['cash', 'cash']);
    const half = Math.round((roundedTotal / 2) * 100) / 100;
    const rest = Math.round((roundedTotal - half) * 100) / 100;
    setManualRows([
      { method: 'cash', amount: String(half) },
      { method: 'mobile_money', amount: String(rest) },
    ]);
    setSelectedLines({});
    setGuestItemsMethod('cash');
    setRemainderItemsMethod('mobile_money');
  }, [visible, roundedTotal]);

  const equalShares = useMemo(() => {
    const count = Math.max(2, Math.min(12, guestCount));
    const baseShare = Math.floor((roundedTotal / count) * 100) / 100;
    return Array.from({ length: count }, (_, idx) => {
      const amount = idx === count - 1
        ? Math.round((roundedTotal - baseShare * (count - 1)) * 100) / 100
        : baseShare;
      return {
        method: equalMethods[idx] || 'cash',
        amount,
      };
    });
  }, [guestCount, roundedTotal, equalMethods]);

  const manualPayments = useMemo(() => {
    return manualRows.map((row) => ({
      method: row.method,
      amount: Math.max(0, Math.round((parseFloat(row.amount.replace(',', '.')) || 0) * 100) / 100),
    }));
  }, [manualRows]);

  const manualSum = useMemo(
    () => Math.round(manualPayments.reduce((s, p) => s + p.amount, 0) * 100) / 100,
    [manualPayments],
  );
  const manualDiff = Math.round((roundedTotal - manualSum) * 100) / 100;

  const lineTotalForItem = (item: CartLineLike) => {
    let unitPrice = item.product.selling_price;
    if (item.discountType === 'percentage' && item.discountValue) {
      unitPrice = unitPrice * (1 - item.discountValue / 100);
    } else if (item.discountType === 'fixed' && item.discountValue) {
      unitPrice = Math.max(0, unitPrice - item.discountValue);
    }
    return Math.round(unitPrice * item.quantity * 100) / 100;
  };

  const selectedItemsTotal = useMemo(() => {
    const raw = cart.reduce((sum, item) => (selectedLines[item.cartKey] ? sum + lineTotalForItem(item) : sum), 0);
    return Math.min(roundedTotal, Math.round(raw * 100) / 100);
  }, [cart, selectedLines, roundedTotal]);

  const remainderItemsTotal = Math.max(0, Math.round((roundedTotal - selectedItemsTotal) * 100) / 100);

  const canConfirm = useMemo(() => {
    if (loading || roundedTotal <= 0) return false;
    if (tab === 'equal') return true;
    if (tab === 'amounts') return Math.abs(manualDiff) < 0.01 && manualPayments.every((p) => p.amount > 0);
    return selectedItemsTotal > 0;
  }, [loading, roundedTotal, tab, manualDiff, manualPayments, selectedItemsTotal]);

  const handleConfirm = () => {
    if (!canConfirm) return;
    if (tab === 'equal') {
      onConfirm(equalShares);
      return;
    }
    if (tab === 'amounts') {
      onConfirm(manualPayments.filter((p) => p.amount > 0));
      return;
    }
    const itemsPayments: SplitPaymentEntry[] = [{ method: guestItemsMethod, amount: selectedItemsTotal }];
    if (remainderItemsTotal > 0) {
      itemsPayments.push({ method: remainderItemsMethod, amount: remainderItemsTotal });
    }
    onConfirm(itemsPayments);
  };

  if (!visible) return null;

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardOverlay style={styles.backdrop}>
        <View style={[styles.card, { backgroundColor: colors.bgMid, borderColor: colors.glassBorder }]}>
          <View style={styles.header}>
            <View>
              <Text style={[styles.title, { color: colors.text }]}>Partager l'addition</Text>
              <Text style={{ color: colors.primary, fontWeight: '800', fontSize: FontSize.md, marginTop: 2 }}>
                Total : {formatUserCurrency(roundedTotal, user)}
              </Text>
            </View>
            <TouchableOpacity onPress={onClose} style={{ padding: 4 }}>
              <Ionicons name="close" size={22} color={colors.text} />
            </TouchableOpacity>
          </View>

          <View style={styles.tabsRow}>
            {[
              { id: 'equal' as const, label: 'Parts égales' },
              { id: 'amounts' as const, label: 'Montants' },
              { id: 'items' as const, label: 'Par plats' },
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
            {tab === 'equal' && (
              <View style={{ gap: Spacing.md }}>
                <View style={styles.rowBetween}>
                  <Text style={{ color: colors.text, fontWeight: '700', fontSize: FontSize.sm }}>Nombre de convives</Text>
                  <View style={styles.stepper}>
                    <TouchableOpacity
                      onPress={() => setGuestCount((c) => Math.max(2, c - 1))}
                      style={[styles.stepBtn, { backgroundColor: colors.glass, borderColor: colors.glassBorder }]}
                    >
                      <Text style={{ color: colors.text, fontWeight: '800', fontSize: 16 }}>−</Text>
                    </TouchableOpacity>
                    <Text style={{ color: colors.text, fontWeight: '800', fontSize: 16, minWidth: 28, textAlign: 'center' }}>{guestCount}</Text>
                    <TouchableOpacity
                      onPress={() => setGuestCount((c) => Math.min(12, c + 1))}
                      style={[styles.stepBtn, { backgroundColor: colors.glass, borderColor: colors.glassBorder }]}
                    >
                      <Text style={{ color: colors.text, fontWeight: '800', fontSize: 16 }}>+</Text>
                    </TouchableOpacity>
                  </View>
                </View>

                {equalShares.map((share, idx) => (
                  <View key={idx} style={[styles.shareRow, { backgroundColor: colors.glass, borderColor: colors.glassBorder }]}>
                    <View style={styles.rowBetween}>
                      <Text style={{ color: colors.text, fontWeight: '700', fontSize: FontSize.sm }}>Part {idx + 1}</Text>
                      <Text style={{ color: colors.primary, fontWeight: '800', fontSize: FontSize.sm }}>
                        {formatUserCurrency(share.amount, user)}
                      </Text>
                    </View>
                    <View style={styles.methodsWrap}>
                      {METHODS.map((m) => {
                        const active = share.method === m.key;
                        return (
                          <TouchableOpacity
                            key={m.key}
                            onPress={() => setEqualMethods((prev) => {
                              const next = [...prev];
                              next[idx] = m.key;
                              return next;
                            })}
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
                  </View>
                ))}
              </View>
            )}

            {tab === 'amounts' && (
              <View style={{ gap: Spacing.sm }}>
                {manualRows.map((row, idx) => (
                  <View key={idx} style={[styles.shareRow, { backgroundColor: colors.glass, borderColor: colors.glassBorder }]}>
                    <View style={styles.rowBetween}>
                      <Text style={{ color: colors.text, fontWeight: '700', fontSize: FontSize.sm }}>Règlement {idx + 1}</Text>
                      {manualRows.length > 2 && (
                        <TouchableOpacity onPress={() => setManualRows((prev) => prev.filter((_, i) => i !== idx))}>
                          <Ionicons name="trash-outline" size={16} color={colors.danger} />
                        </TouchableOpacity>
                      )}
                    </View>
                    <View style={styles.methodsWrap}>
                      {METHODS.map((m) => {
                        const active = row.method === m.key;
                        return (
                          <TouchableOpacity
                            key={m.key}
                            onPress={() => setManualRows((prev) => prev.map((r, i) => (i === idx ? { ...r, method: m.key } : r)))}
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
                    <TextInput
                      value={row.amount}
                      onChangeText={(val) => setManualRows((prev) => prev.map((r, i) => (i === idx ? { ...r, amount: val } : r)))}
                      keyboardType="numeric"
                      placeholder="Montant"
                      placeholderTextColor={colors.textMuted}
                      style={[styles.amountInput, { color: colors.text, borderColor: colors.glassBorder, backgroundColor: colors.inputBg }]}
                    />
                  </View>
                ))}
                <TouchableOpacity
                  onPress={() => setManualRows((prev) => [...prev, { method: 'cash', amount: String(Math.max(0, manualDiff)) }])}
                  style={[styles.addBtn, { borderColor: colors.glassBorder }]}
                >
                  <Ionicons name="add" size={16} color={colors.primary} />
                  <Text style={{ color: colors.primary, fontWeight: '700', fontSize: FontSize.xs }}>Ajouter un moyen de paiement</Text>
                </TouchableOpacity>
                <Text style={{ color: Math.abs(manualDiff) < 0.01 ? colors.success : colors.warning, fontWeight: '700', fontSize: FontSize.xs, textAlign: 'right' }}>
                  {Math.abs(manualDiff) < 0.01
                    ? 'Le total est exact'
                    : manualDiff > 0
                      ? `Reste à répartir : ${formatUserCurrency(manualDiff, user)}`
                      : `Excédent : ${formatUserCurrency(Math.abs(manualDiff), user)}`}
                </Text>
              </View>
            )}

            {tab === 'items' && (
              <View style={{ gap: Spacing.sm }}>
                <Text style={{ color: colors.textSecondary, fontSize: FontSize.xs }}>
                  Touchez les plats payés par le premier convive ; le reste ira sur le second règlement.
                </Text>
                {cart.map((item) => {
                  const checked = Boolean(selectedLines[item.cartKey]);
                  return (
                    <TouchableOpacity
                      key={item.cartKey}
                      onPress={() => setSelectedLines((prev) => ({ ...prev, [item.cartKey]: !checked }))}
                      style={[
                        styles.itemRow,
                        {
                          backgroundColor: checked ? colors.primary + '18' : colors.glass,
                          borderColor: checked ? colors.primary : colors.glassBorder,
                        },
                      ]}
                    >
                      <Ionicons name={checked ? 'checkbox' : 'square-outline'} size={20} color={checked ? colors.primary : colors.textMuted} />
                      <Text style={{ color: colors.text, flex: 1, fontSize: FontSize.sm }} numberOfLines={1}>
                        {item.quantity} × {item.product.name}
                      </Text>
                      <Text style={{ color: colors.text, fontWeight: '700', fontSize: FontSize.sm }}>
                        {formatUserCurrency(lineTotalForItem(item), user)}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
                <View style={[styles.shareRow, { backgroundColor: colors.glass, borderColor: colors.glassBorder }]}>
                  <View style={styles.rowBetween}>
                    <Text style={{ color: colors.text, fontWeight: '700', fontSize: FontSize.xs }}>Plats sélectionnés</Text>
                    <Text style={{ color: colors.primary, fontWeight: '800', fontSize: FontSize.sm }}>{formatUserCurrency(selectedItemsTotal, user)}</Text>
                  </View>
                  <View style={styles.methodsWrap}>
                    {METHODS.map((m) => (
                      <TouchableOpacity
                        key={m.key}
                        onPress={() => setGuestItemsMethod(m.key)}
                        style={[
                          styles.methodChip,
                          {
                            backgroundColor: guestItemsMethod === m.key ? colors.primary + '22' : 'transparent',
                            borderColor: guestItemsMethod === m.key ? colors.primary : colors.glassBorder,
                          },
                        ]}
                      >
                        <Text style={{ color: guestItemsMethod === m.key ? colors.primary : colors.textMuted, fontSize: 11, fontWeight: '700' }}>{m.label}</Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                  {remainderItemsTotal > 0 && (
                    <>
                      <View style={[styles.rowBetween, { marginTop: 6 }]}>
                        <Text style={{ color: colors.text, fontWeight: '700', fontSize: FontSize.xs }}>Reste de la table</Text>
                        <Text style={{ color: colors.text, fontWeight: '800', fontSize: FontSize.sm }}>{formatUserCurrency(remainderItemsTotal, user)}</Text>
                      </View>
                      <View style={styles.methodsWrap}>
                        {METHODS.map((m) => (
                          <TouchableOpacity
                            key={m.key}
                            onPress={() => setRemainderItemsMethod(m.key)}
                            style={[
                              styles.methodChip,
                              {
                                backgroundColor: remainderItemsMethod === m.key ? colors.primary + '22' : 'transparent',
                                borderColor: remainderItemsMethod === m.key ? colors.primary : colors.glassBorder,
                              },
                            ]}
                          >
                            <Text style={{ color: remainderItemsMethod === m.key ? colors.primary : colors.textMuted, fontSize: 11, fontWeight: '700' }}>{m.label}</Text>
                          </TouchableOpacity>
                        ))}
                      </View>
                    </>
                  )}
                </View>
              </View>
            )}
          </ScrollView>

          <TouchableOpacity
            onPress={handleConfirm}
            disabled={!canConfirm}
            style={[styles.confirmBtn, { backgroundColor: colors.success, opacity: canConfirm ? 1 : 0.45 }]}
          >
            <Ionicons name="checkmark-circle-outline" size={20} color="#fff" />
            <Text style={styles.confirmBtnText}>Encaisser {formatUserCurrency(roundedTotal, user)}</Text>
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
