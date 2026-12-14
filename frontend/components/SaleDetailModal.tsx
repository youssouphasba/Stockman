import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, StyleSheet, Switch, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import KeyboardAwareModal from './KeyboardAwareModal';
import { useTheme } from '../contexts/ThemeContext';
import { useAuth } from '../contexts/AuthContext';
import { AccountingSaleHistoryItem, Sale, sales as salesApi } from '../services/api';
import { BorderRadius, FontSize, Spacing } from '../constants/theme';
import { formatUserCurrency } from '../utils/format';

type Props = {
  sale: Sale | AccountingSaleHistoryItem | null;
  onClose: () => void;
  formatDate: (value: string) => string;
  onReceipt?: () => void;
  onInvoice?: () => void;
  invoiceActionLabel?: string;
  onSaleUpdated?: (updatedSale: Sale) => void;
};

const PAYMENT_KEYS: Record<string, string> = {
  cash: 'accounting.cash',
  mobile_money: 'accounting.mobile_money',
  orange_money: 'Orange Money',
  wave: 'Wave',
  card: 'accounting.card',
  transfer: 'Virement',
  credit: 'accounting.credit',
  mixed: 'Mixte',
};

const RETURN_REASONS = ['Défectueux', "Erreur d'article", "Changement d'avis", 'Autre'];

export default function SaleDetailModal({
  sale,
  onClose,
  formatDate,
  onReceipt,
  onInvoice,
  invoiceActionLabel,
  onSaleUpdated,
}: Props) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const { user } = useAuth();
  const styles = getStyles(colors);

  const [returnMode, setReturnMode] = useState(false);
  const [returnQtys, setReturnQtys] = useState<Record<number, number>>({});
  const [restock, setRestock] = useState(true);
  const [reasonChip, setReasonChip] = useState<string>('Défectueux');
  const [reasonNote, setReasonNote] = useState('');
  const [submittingReturn, setSubmittingReturn] = useState(false);

  useEffect(() => {
    setReturnMode(false);
    setReturnQtys({});
    setRestock(true);
    setReasonChip('Défectueux');
    setReasonNote('');
    setSubmittingReturn(false);
  }, [sale?.sale_id]);

  if (!sale) return null;

  const isCancelled = sale.status === 'cancelled';
  const money = (value?: number) => formatUserCurrency(value || 0, user);
  const paymentLabel = (method?: string) => {
    if (!method) return '—';
    const key = PAYMENT_KEYS[method];
    if (!key) return method.replace(/_/g, ' ');
    return key.startsWith('accounting.') ? t(key, { defaultValue: method }) : key;
  };
  const payments = Array.isArray((sale as any).payments) ? (sale as any).payments : [];
  const discountAmount = Number((sale as any).discount_amount || 0);
  const returnedTotal = Number((sale as any).returned_total || 0);
  const returnsHistory = Array.isArray((sale as any).returns) ? (sale as any).returns : [];
  const refCode = sale.sale_id ? `#${sale.sale_id.slice(-4).toUpperCase()}` : '';
  const items = Array.isArray(sale.items) ? sale.items : [];
  const canReturn = !isCancelled && sale.source !== 'import' && items.some((i) => Number(i.quantity || 0) > 0);

  const estimatedRefund = items.reduce((sum, item, idx) => {
    const qty = returnQtys[idx] || 0;
    const rem = Number(item.quantity || 0);
    if (qty <= 0 || rem <= 0) return sum;
    const itemTotal = Number(item.total || 0);
    const part = Math.abs(qty - rem) <= 1e-6 ? itemTotal : (itemTotal / rem) * qty;
    return sum + part;
  }, 0);
  const roundedEstimatedRefund = Math.min(Number(sale.total_amount || 0), Math.round(estimatedRefund * 100) / 100);
  const selectedCount = Object.values(returnQtys).filter((q) => q > 0).length;

  const setItemReturnQty = (idx: number, nextQty: number, maxQty: number) => {
    const clamped = Math.max(0, Math.min(maxQty, Math.round(nextQty * 1000) / 1000));
    setReturnQtys((prev) => ({ ...prev, [idx]: clamped }));
  };

  const handleSubmitReturn = async () => {
    const selectedItems = Object.entries(returnQtys)
      .filter(([, qty]) => qty > 0)
      .map(([idx, qty]) => ({ item_index: Number(idx), quantity: qty }));
    if (selectedItems.length === 0) {
      Alert.alert(t('common.error'), 'Sélectionnez au moins un article à retourner.');
      return;
    }
    const finalReason = reasonNote.trim()
      ? `${reasonChip} — ${reasonNote.trim()}`
      : reasonChip;

    setSubmittingReturn(true);
    try {
      const updated = await salesApi.returnItems(sale.sale_id, {
        items: selectedItems,
        restock,
        reason: finalReason,
      });
      setReturnMode(false);
      setReturnQtys({});
      onSaleUpdated?.(updated);
      Alert.alert(
        t('common.success', 'Succès'),
        `Retour enregistré (-${money(roundedEstimatedRefund)}).`,
      );
    } catch (error: any) {
      Alert.alert(t('common.error'), error?.message || "Impossible d'enregistrer le retour.");
    } finally {
      setSubmittingReturn(false);
    }
  };

  return (
    <KeyboardAwareModal visible={!!sale} onClose={onClose} backgroundColor={colors.bgMid} maxHeightRatio={0.9}>
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <Text style={styles.title}>Détail de la vente {refCode}</Text>
          <Text style={styles.subtitle}>{formatDate(sale.created_at)}</Text>
        </View>
        <TouchableOpacity onPress={onClose} accessibilityLabel={t('common.close')}>
          <Ionicons name="close" size={24} color={colors.text} />
        </TouchableOpacity>
      </View>

      <View style={styles.badgeRow}>
        <View
          style={[
            styles.badge,
            {
              backgroundColor: (isCancelled ? colors.danger : colors.success) + '1A',
              borderColor: (isCancelled ? colors.danger : colors.success) + '45',
            },
          ]}
        >
          <Text style={[styles.badgeText, { color: isCancelled ? colors.danger : colors.success }]}>
            {isCancelled ? 'Annulée' : 'Validée'}
          </Text>
        </View>
        {returnedTotal > 0 && !isCancelled && (
          <View style={[styles.badge, { backgroundColor: colors.warning + '1A', borderColor: colors.warning + '45' }]}>
            <Text style={[styles.badgeText, { color: colors.warning }]}>
              Retour partiel (-{money(returnedTotal)})
            </Text>
          </View>
        )}
        {sale.source === 'ecommerce' && (
          <View style={[styles.badge, { backgroundColor: colors.info + '1A', borderColor: colors.info + '45' }]}>
            <Text style={[styles.badgeText, { color: colors.info }]}>E-com</Text>
          </View>
        )}
        {sale.source === 'import' && (
          <View style={[styles.badge, { backgroundColor: colors.primary + '1A', borderColor: colors.primary + '45' }]}>
            <Text style={[styles.badgeText, { color: colors.primary }]}>
              {t('data_migration.imported_badge', { defaultValue: 'Reprise' })}
            </Text>
          </View>
        )}
      </View>

      <View style={styles.metaCard}>
        <View style={styles.metaRow}>
          <Text style={styles.metaLabel}>Client</Text>
          <Text style={styles.metaValue} numberOfLines={1}>
            {sale.customer_name || t('accounting.client_diverse', { defaultValue: 'Client divers' })}
          </Text>
        </View>
        <View style={styles.metaRow}>
          <Text style={styles.metaLabel}>Paiement</Text>
          <Text style={styles.metaValue} numberOfLines={1}>
            {paymentLabel(sale.payment_method)}
          </Text>
        </View>
        {payments.length > 1 && (
          <View style={styles.splitBox}>
            {payments.map((p: { method: string; amount: number }, idx: number) => (
              <Text key={idx} style={styles.splitLine}>
                • {paymentLabel(p.method)} : {money(p.amount)}
              </Text>
            ))}
          </View>
        )}
      </View>

      <Text style={styles.sectionLabel}>
        {returnMode ? 'Sélectionnez les articles retournés' : `Articles vendus (${items.length})`}
      </Text>

      <View style={styles.itemsCard}>
        {items.length === 0 ? (
          <Text style={styles.emptyText}>{"Aucun détail d'article disponible pour cette vente."}</Text>
        ) : (
          items.map((item, idx) => {
            const qtyRemaining = Number(item.quantity || 0);
            const qtyText = item.sold_quantity_input != null && item.sold_unit
              ? `${item.sold_quantity_input} ${item.sold_unit}`
              : `${qtyRemaining}`;
            const lineDiscount = Number(item.discount_amount || 0);
            const returnedQty = Number((item as any).returned_quantity || 0);
            const selectedQty = returnQtys[idx] || 0;
            const step = Number.isInteger(qtyRemaining) ? 1 : 0.5;

            return (
              <View
                key={`${item.product_id || 'item'}-${idx}`}
                style={[styles.itemRowWrap, idx > 0 && styles.itemRowBorder]}
              >
                <View style={styles.itemRow}>
                  <View style={styles.itemLeft}>
                    <Text style={styles.itemName}>{item.product_name || 'Article'}</Text>
                    <Text style={styles.itemSub}>
                      {qtyText} × {money(item.selling_price)}
                      {lineDiscount > 0 ? ` · Remise -${money(lineDiscount)}` : ''}
                    </Text>
                    {returnedQty > 0 && (
                      <Text style={[styles.itemSub, { color: colors.warning, fontWeight: '600' }]}>
                        Déjà retourné : {returnedQty}
                      </Text>
                    )}
                  </View>
                  <Text style={styles.itemTotal} numberOfLines={1}>
                    {money(item.total)}
                  </Text>
                </View>

                {returnMode && qtyRemaining > 0 && (
                  <View style={styles.returnStepperRow}>
                    <Text style={styles.returnStepperLabel}>Quantité à retourner :</Text>
                    <View style={styles.stepperControls}>
                      <TouchableOpacity
                        style={styles.stepperBtn}
                        onPress={() => setItemReturnQty(idx, selectedQty - step, qtyRemaining)}
                      >
                        <Ionicons name="remove" size={16} color={colors.text} />
                      </TouchableOpacity>
                      <Text style={styles.stepperValue}>{selectedQty}</Text>
                      <TouchableOpacity
                        style={styles.stepperBtn}
                        onPress={() => setItemReturnQty(idx, selectedQty + step, qtyRemaining)}
                      >
                        <Ionicons name="add" size={16} color={colors.text} />
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={[
                          styles.allChip,
                          Math.abs(selectedQty - qtyRemaining) <= 1e-6 && { backgroundColor: colors.warning + '25', borderColor: colors.warning },
                        ]}
                        onPress={() => setItemReturnQty(idx, Math.abs(selectedQty - qtyRemaining) <= 1e-6 ? 0 : qtyRemaining, qtyRemaining)}
                      >
                        <Text style={[styles.allChipText, Math.abs(selectedQty - qtyRemaining) <= 1e-6 && { color: colors.warning }]}>
                          Tout ({qtyRemaining})
                        </Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                )}
              </View>
            );
          })
        )}
      </View>

      {returnMode && (
        <View style={styles.returnPanel}>
          <View style={styles.switchRow}>
            <View style={{ flex: 1, marginRight: Spacing.sm }}>
              <Text style={styles.switchTitle}>Remettre en stock</Text>
              <Text style={styles.switchHint}>
                {restock
                  ? 'Les quantités retournées reviendront dans votre stock.'
                  : 'Produit abîmé / non revendable : compté en perte sans remettre en stock.'}
              </Text>
            </View>
            <Switch value={restock} onValueChange={setRestock} trackColor={{ true: colors.primary }} />
          </View>

          <Text style={styles.metaLabel}>Motif du retour</Text>
          <View style={styles.reasonWrap}>
            {RETURN_REASONS.map((r) => (
              <TouchableOpacity
                key={r}
                onPress={() => setReasonChip(r)}
                style={[styles.reasonChip, reasonChip === r && styles.reasonChipActive]}
              >
                <Text style={[styles.reasonChipText, reasonChip === r && styles.reasonChipTextActive]}>{r}</Text>
              </TouchableOpacity>
            ))}
          </View>
          <TextInput
            style={styles.reasonInput}
            value={reasonNote}
            onChangeText={setReasonNote}
            placeholder="Précision optionnelle (ex. emballage ouvert)..."
            placeholderTextColor={colors.textMuted}
          />

          <View style={styles.refundSummaryRow}>
            <Text style={styles.metaLabel}>
              {sale.payment_method === 'credit' ? 'Réduction dette / remboursement' : 'Montant du retour'}
            </Text>
            <Text style={styles.refundValue}>-{money(roundedEstimatedRefund)}</Text>
          </View>

          <View style={styles.actionsRow}>
            <TouchableOpacity
              style={styles.cancelReturnBtn}
              onPress={() => { setReturnMode(false); setReturnQtys({}); }}
              disabled={submittingReturn}
            >
              <Text style={styles.cancelReturnText}>{t('common.cancel')}</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.confirmReturnBtn, (selectedCount === 0 || submittingReturn) && { opacity: 0.5 }]}
              onPress={() => void handleSubmitReturn()}
              disabled={selectedCount === 0 || submittingReturn}
            >
              {submittingReturn ? (
                <ActivityIndicator color="#fff" size="small" />
              ) : (
                <Text style={styles.confirmReturnText}>Valider le retour</Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      )}

      <View style={styles.totalCard}>
        {discountAmount > 0 && (
          <View style={styles.metaRow}>
            <Text style={styles.metaLabel}>Remise</Text>
            <Text style={[styles.metaValue, { color: colors.warning }]}>-{money(discountAmount)}</Text>
          </View>
        )}
        {returnedTotal > 0 && (
          <View style={styles.metaRow}>
            <Text style={styles.metaLabel}>Total déjà retourné</Text>
            <Text style={[styles.metaValue, { color: colors.warning }]}>-{money(returnedTotal)}</Text>
          </View>
        )}
        <View style={styles.metaRow}>
          <Text style={styles.totalLabel}>{returnedTotal > 0 ? 'Total net' : 'Total'}</Text>
          <Text style={styles.totalValue}>{money(sale.total_amount)}</Text>
        </View>
      </View>

      {returnsHistory.length > 0 && (
        <View style={styles.noteCard}>
          <Text style={styles.metaLabel}>Retours effectués ({returnsHistory.length})</Text>
          {returnsHistory.map((ret: any, idx: number) => (
            <View key={ret.return_id || idx} style={{ marginTop: idx > 0 ? 6 : 2, paddingTop: idx > 0 ? 6 : 0, borderTopWidth: idx > 0 ? 1 : 0, borderTopColor: colors.divider }}>
              <Text style={[styles.noteText, { fontWeight: '700' }]}>
                {formatDate(ret.created_at)} · -{money(ret.total_refund)} · {ret.restock ? 'Remis en stock' : 'Perte (abîmé)'}
              </Text>
              <Text style={[styles.noteText, { color: colors.textMuted }]}>
                {(ret.items || []).map((ri: any) => `${ri.product_name} (×${ri.quantity})`).join(', ')}
                {ret.reason ? ` — ${ret.reason}` : ''}
              </Text>
            </View>
          ))}
        </View>
      )}

      {!!(sale as any).notes && (
        <View style={styles.noteCard}>
          <Text style={styles.metaLabel}>Note</Text>
          <Text style={styles.noteText}>{(sale as any).notes}</Text>
        </View>
      )}

      {isCancelled && (
        <View style={[styles.noteCard, { borderColor: colors.danger + '45', backgroundColor: colors.danger + '12' }]}>
          <Text style={[styles.metaLabel, { color: colors.danger }]}>Vente annulée</Text>
          {sale.cancelled_at && (
            <Text style={[styles.noteText, { color: colors.danger }]}>Le {formatDate(sale.cancelled_at)}</Text>
          )}
          {sale.cancellation_reason && (
            <Text style={[styles.noteText, { color: colors.text }]}>{sale.cancellation_reason}</Text>
          )}
        </View>
      )}

      {!returnMode && (onReceipt || onInvoice || canReturn) && (
        <View style={styles.actionsRow}>
          {canReturn && (
            <TouchableOpacity
              style={[styles.actionBtn, { borderColor: colors.warning, backgroundColor: colors.warning + '14' }]}
              onPress={() => setReturnMode(true)}
            >
              <Ionicons name="return-up-back-outline" size={18} color={colors.warning} />
              <Text style={[styles.actionText, { color: colors.warning }]}>Retour produit</Text>
            </TouchableOpacity>
          )}
          {onReceipt && (
            <TouchableOpacity style={styles.actionBtn} onPress={onReceipt}>
              <Ionicons name="receipt-outline" size={18} color={colors.primary} />
              <Text style={styles.actionText}>Reçu PDF</Text>
            </TouchableOpacity>
          )}
          {onInvoice && (
            <TouchableOpacity style={styles.actionBtn} onPress={onInvoice}>
              <Ionicons name="document-text-outline" size={18} color={colors.primary} />
              <Text style={styles.actionText}>{invoiceActionLabel || 'Facture'}</Text>
            </TouchableOpacity>
          )}
        </View>
      )}
    </KeyboardAwareModal>
  );
}

const getStyles = (colors: any) =>
  StyleSheet.create({
    header: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'flex-start',
      marginBottom: Spacing.sm,
    },
    headerLeft: { flex: 1, marginRight: Spacing.sm },
    title: { fontSize: FontSize.lg, fontWeight: '700', color: colors.text },
    subtitle: { fontSize: FontSize.xs, color: colors.textMuted, marginTop: 2 },
    badgeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: Spacing.md },
    badge: {
      paddingHorizontal: 10,
      paddingVertical: 4,
      borderRadius: BorderRadius.full,
      borderWidth: 1,
    },
    badgeText: { fontSize: FontSize.xs, fontWeight: '700' },
    metaCard: {
      padding: Spacing.md,
      borderRadius: BorderRadius.md,
      backgroundColor: colors.bgLight,
      borderWidth: 1,
      borderColor: colors.divider,
      gap: 6,
      marginBottom: Spacing.md,
    },
    metaRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: Spacing.sm },
    metaLabel: { fontSize: FontSize.xs, color: colors.textMuted, fontWeight: '600' },
    metaValue: { fontSize: FontSize.sm, color: colors.text, fontWeight: '700', flexShrink: 1, textAlign: 'right' },
    splitBox: { marginTop: 4, paddingTop: 6, borderTopWidth: 1, borderTopColor: colors.divider, gap: 2 },
    splitLine: { fontSize: FontSize.xs, color: colors.textMuted },
    sectionLabel: {
      fontSize: FontSize.xs,
      fontWeight: '700',
      textTransform: 'uppercase',
      letterSpacing: 0.6,
      color: colors.textMuted,
      marginBottom: Spacing.xs,
    },
    itemsCard: {
      borderRadius: BorderRadius.md,
      backgroundColor: colors.bgLight,
      borderWidth: 1,
      borderColor: colors.divider,
      paddingHorizontal: Spacing.md,
      marginBottom: Spacing.md,
    },
    itemRowWrap: { paddingVertical: Spacing.sm + 2, gap: 8 },
    itemRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      gap: Spacing.sm,
    },
    itemRowBorder: { borderTopWidth: 1, borderTopColor: colors.divider },
    itemLeft: { flex: 1, gap: 2 },
    itemName: { fontSize: FontSize.sm, fontWeight: '700', color: colors.text },
    itemSub: { fontSize: FontSize.xs, color: colors.textMuted },
    itemTotal: { fontSize: FontSize.sm, fontWeight: '700', color: colors.primary, flexShrink: 0, textAlign: 'right' },
    emptyText: { fontSize: FontSize.xs, color: colors.textMuted, paddingVertical: Spacing.md, textAlign: 'center' },
    returnStepperRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: Spacing.sm,
      paddingTop: 6,
      borderTopWidth: 1,
      borderTopColor: colors.divider,
    },
    returnStepperLabel: { fontSize: FontSize.xs, color: colors.textMuted, fontWeight: '600' },
    stepperControls: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    stepperBtn: {
      width: 28,
      height: 28,
      borderRadius: BorderRadius.sm,
      borderWidth: 1,
      borderColor: colors.divider,
      backgroundColor: colors.bgMid,
      alignItems: 'center',
      justifyContent: 'center',
    },
    stepperValue: { minWidth: 22, textAlign: 'center', fontSize: FontSize.sm, fontWeight: '700', color: colors.text },
    allChip: {
      paddingHorizontal: 8,
      paddingVertical: 4,
      borderRadius: BorderRadius.full,
      borderWidth: 1,
      borderColor: colors.divider,
    },
    allChipText: { fontSize: FontSize.xs, fontWeight: '600', color: colors.textMuted },
    returnPanel: {
      padding: Spacing.md,
      borderRadius: BorderRadius.md,
      borderWidth: 1,
      borderColor: colors.warning + '50',
      backgroundColor: colors.warning + '10',
      gap: Spacing.sm,
      marginBottom: Spacing.md,
    },
    switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    switchTitle: { fontSize: FontSize.sm, fontWeight: '700', color: colors.text },
    switchHint: { fontSize: FontSize.xs, color: colors.textMuted, marginTop: 2 },
    reasonWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
    reasonChip: {
      paddingHorizontal: 10,
      paddingVertical: 5,
      borderRadius: BorderRadius.full,
      borderWidth: 1,
      borderColor: colors.divider,
      backgroundColor: colors.bgMid,
    },
    reasonChipActive: { borderColor: colors.warning, backgroundColor: colors.warning + '22' },
    reasonChipText: { fontSize: FontSize.xs, color: colors.text },
    reasonChipTextActive: { color: colors.warning, fontWeight: '700' },
    reasonInput: {
      backgroundColor: colors.bgMid,
      borderWidth: 1,
      borderColor: colors.divider,
      borderRadius: BorderRadius.sm,
      paddingHorizontal: Spacing.sm,
      paddingVertical: 8,
      fontSize: FontSize.sm,
      color: colors.text,
    },
    refundSummaryRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingTop: 4 },
    refundValue: { fontSize: FontSize.md, fontWeight: '800', color: colors.warning },
    cancelReturnBtn: {
      flex: 1,
      paddingVertical: 10,
      borderRadius: BorderRadius.md,
      borderWidth: 1,
      borderColor: colors.divider,
      alignItems: 'center',
    },
    cancelReturnText: { fontSize: FontSize.sm, fontWeight: '600', color: colors.text },
    confirmReturnBtn: {
      flex: 1,
      paddingVertical: 10,
      borderRadius: BorderRadius.md,
      backgroundColor: colors.warning,
      alignItems: 'center',
    },
    confirmReturnText: { fontSize: FontSize.sm, fontWeight: '700', color: '#fff' },
    totalCard: {
      padding: Spacing.md,
      borderRadius: BorderRadius.md,
      backgroundColor: colors.primary + '14',
      borderWidth: 1,
      borderColor: colors.primary + '35',
      gap: 6,
      marginBottom: Spacing.md,
    },
    totalLabel: { fontSize: FontSize.md, fontWeight: '700', color: colors.text },
    totalValue: { fontSize: FontSize.lg, fontWeight: '800', color: colors.primary },
    noteCard: {
      padding: Spacing.sm + 2,
      borderRadius: BorderRadius.sm,
      backgroundColor: colors.bgLight,
      borderWidth: 1,
      borderColor: colors.divider,
      gap: 3,
      marginBottom: Spacing.md,
    },
    noteText: { fontSize: FontSize.xs, color: colors.text },
    actionsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm, marginTop: 4 },
    actionBtn: {
      flex: 1,
      minWidth: 110,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      paddingVertical: Spacing.sm + 2,
      borderRadius: BorderRadius.md,
      borderWidth: 1,
      borderColor: colors.primary,
      backgroundColor: colors.primary + '12',
    },
    actionText: { fontSize: FontSize.sm, fontWeight: '700', color: colors.primary },
  });
