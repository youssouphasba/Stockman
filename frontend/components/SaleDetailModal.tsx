import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import KeyboardAwareModal from './KeyboardAwareModal';
import { useTheme } from '../contexts/ThemeContext';
import { useAuth } from '../contexts/AuthContext';
import { AccountingSaleHistoryItem, Sale } from '../services/api';
import { BorderRadius, FontSize, Spacing } from '../constants/theme';
import { formatUserCurrency } from '../utils/format';

type Props = {
  sale: Sale | AccountingSaleHistoryItem | null;
  onClose: () => void;
  formatDate: (value: string) => string;
  onReceipt?: () => void;
  onInvoice?: () => void;
  invoiceActionLabel?: string;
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

export default function SaleDetailModal({
  sale,
  onClose,
  formatDate,
  onReceipt,
  onInvoice,
  invoiceActionLabel,
}: Props) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const { user } = useAuth();
  const styles = getStyles(colors);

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
  const refCode = sale.sale_id ? `#${sale.sale_id.slice(-4).toUpperCase()}` : '';
  const items = Array.isArray(sale.items) ? sale.items : [];

  return (
    <KeyboardAwareModal visible={!!sale} onClose={onClose} backgroundColor={colors.bgMid} maxHeightRatio={0.88}>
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
        Articles vendus ({items.length})
      </Text>

      <View style={styles.itemsCard}>
        {items.length === 0 ? (
          <Text style={styles.emptyText}>Aucun détail d’article disponible pour cette vente.</Text>
        ) : (
          items.map((item, idx) => {
            const qtyText = item.sold_quantity_input != null && item.sold_unit
              ? `${item.sold_quantity_input} ${item.sold_unit}`
              : `${item.quantity}`;
            const lineDiscount = Number(item.discount_amount || 0);
            return (
              <View
                key={`${item.product_id || 'item'}-${idx}`}
                style={[styles.itemRow, idx > 0 && styles.itemRowBorder]}
              >
                <View style={styles.itemLeft}>
                  <Text style={styles.itemName}>{item.product_name || 'Article'}</Text>
                  <Text style={styles.itemSub}>
                    {qtyText} × {money(item.selling_price)}
                    {lineDiscount > 0 ? ` · Remise -${money(lineDiscount)}` : ''}
                  </Text>
                </View>
                <Text style={styles.itemTotal} numberOfLines={1}>
                  {money(item.total)}
                </Text>
              </View>
            );
          })
        )}
      </View>

      <View style={styles.totalCard}>
        {discountAmount > 0 && (
          <View style={styles.metaRow}>
            <Text style={styles.metaLabel}>Remise</Text>
            <Text style={[styles.metaValue, { color: colors.warning }]}>-{money(discountAmount)}</Text>
          </View>
        )}
        <View style={styles.metaRow}>
          <Text style={styles.totalLabel}>Total</Text>
          <Text style={styles.totalValue}>{money(sale.total_amount)}</Text>
        </View>
      </View>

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

      {(onReceipt || onInvoice) && (
        <View style={styles.actionsRow}>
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
    itemRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      gap: Spacing.sm,
      paddingVertical: Spacing.sm + 2,
    },
    itemRowBorder: { borderTopWidth: 1, borderTopColor: colors.divider },
    itemLeft: { flex: 1, gap: 2 },
    itemName: { fontSize: FontSize.sm, fontWeight: '700', color: colors.text },
    itemSub: { fontSize: FontSize.xs, color: colors.textMuted },
    itemTotal: { fontSize: FontSize.sm, fontWeight: '700', color: colors.primary, flexShrink: 0, textAlign: 'right' },
    emptyText: { fontSize: FontSize.xs, color: colors.textMuted, paddingVertical: Spacing.md, textAlign: 'center' },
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
    actionsRow: { flexDirection: 'row', gap: Spacing.sm, marginTop: 4 },
    actionBtn: {
      flex: 1,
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
