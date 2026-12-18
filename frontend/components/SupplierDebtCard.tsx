import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, TextInput, Alert, ActivityIndicator, Linking } from 'react-native';
import { useTranslation } from 'react-i18next';
import { orders, supplierOrders, SupplierDebt, OrderItem } from '../services/api';
import { Spacing, BorderRadius, FontSize } from '../constants/theme';
import { useTheme } from '../contexts/ThemeContext';
import { formatNumber } from '../utils/format';

/**
 * Dette partagée commerçant ↔ fournisseur (bloc 3).
 * Même facture, même échéance, même payé et même reste des deux côtés.
 * Aucun montant pré-rempli : le paiement exige un montant saisi, et
 * « Marquer payée » confirme le reste exact affiché. Wave et Orange
 * Money n'apparaissent que si le serveur les propose (Sénégal, compte
 * configuré par le propriétaire du compte fournisseur).
 */
type Props = {
  orderId: string;
  role: 'merchant' | 'supplier';
  initialDebt?: SupplierDebt | null;
  items?: OrderItem[];
  orderStatus?: string;
  onChanged?: () => void;
};

const METHOD_LABELS: Record<string, string> = {
  cash: 'Espèces',
  wave: 'Wave',
  orange_money: 'Orange Money',
  bank_transfer: 'Virement',
  other: 'Autre moyen',
  credit_note: 'Avoir',
};

export default function SupplierDebtCard({ orderId, role, initialDebt, items, orderStatus, onChanged }: Props) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const api = role === 'merchant' ? orders : supplierOrders;
  const [debt, setDebt] = useState<SupplierDebt | null>(initialDebt || null);
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState('cash');
  const [busy, setBusy] = useState(false);
  const [creditNotes, setCreditNotes] = useState<any[]>([]);
  const [creditAmounts, setCreditAmounts] = useState<Record<string, string>>({});
  const [priceItemId, setPriceItemId] = useState<string>('');
  const [newPrice, setNewPrice] = useState('');

  const reload = useCallback(async () => {
    try {
      const fresh = await api.getDebt(orderId);
      setDebt(fresh);
      if (role === 'merchant') {
        const notes = await orders.getCreditNotes(orderId).catch(() => ({ items: [] }));
        setCreditNotes(notes.items || []);
      }
    } catch {
      // La dette reste affichée depuis la commande si le réseau échoue.
    }
  }, [api, orderId, role]);

  useEffect(() => { void reload(); }, [reload]);
  useEffect(() => { if (initialDebt) setDebt(initialDebt); }, [initialDebt]);

  if (!debt) return null;

  const remaining = debt.remaining_amount;
  const canPay = remaining > 0 && debt.payment_status !== 'cancelled';
  const statusLabel = debt.payment_status === 'paid'
    ? t('supplier_debt.paid', 'Payée')
    : debt.payment_status === 'partial'
      ? t('supplier_debt.partial', 'Partiellement payée')
      : debt.payment_status === 'cancelled'
        ? t('supplier_debt.cancelled', 'Annulée')
        : t('supplier_debt.unpaid', 'Impayée');

  async function run(action: () => Promise<any>, success: string) {
    setBusy(true);
    try {
      const result = await action();
      if (result?.debt) setDebt(result.debt);
      setAmount('');
      setNewPrice('');
      await reload();
      onChanged?.();
      Alert.alert(t('common.success', 'Succès'), success);
    } catch (err: any) {
      Alert.alert(t('common.error', 'Erreur'), err?.message || t('supplier_debt.error', 'Action impossible pour le moment.'));
    } finally {
      setBusy(false);
    }
  }

  function parsedAmount(): number | null {
    const value = parseFloat(amount.replace(/\s/g, '').replace(',', '.'));
    return Number.isFinite(value) && value > 0 ? value : null;
  }

  function handleRecordPayment() {
    const value = parsedAmount();
    if (value === null) {
      Alert.alert(t('common.error', 'Erreur'), t('supplier_debt.amount_required', 'Indiquez le montant réellement payé.'));
      return;
    }
    void run(() => api.recordPayment(orderId, { amount: value, method }),
      t('supplier_debt.payment_recorded', 'Paiement enregistré. Le reste dû est le même des deux côtés.'));
  }

  function handleMarkPaid() {
    Alert.alert(
      t('supplier_debt.mark_paid', 'Marquer payée'),
      t('supplier_debt.mark_paid_confirm', 'Confirmer le paiement du reste exact : {{amount}} FCFA par {{method}} ?',
        { amount: formatNumber(remaining), method: METHOD_LABELS[method] || method }),
      [
        { text: t('common.cancel', 'Annuler'), style: 'cancel' },
        {
          text: t('supplier_debt.mark_paid', 'Marquer payée'),
          onPress: () => void run(
            () => api.markPaid(orderId, { amount: remaining, method }),
            t('supplier_debt.marked_paid', 'Commande marquée payée.')),
        },
      ],
    );
  }

  const pendingChanges = (debt.price_changes || []).filter((c) => c.status === 'pending');
  const canProposePrice = (orderStatus === 'pending' || orderStatus === 'confirmed')
    && !debt.invoice_id && debt.settled_amount === 0 && (items?.length || 0) > 0;

  return (
    <View style={styles.card}>
      <View style={styles.headerRow}>
        <Text style={styles.title}>{t('supplier_debt.title', 'Dette partagée')}</Text>
        <Text style={[styles.status, debt.payment_status === 'paid' && { color: colors.success },
          debt.payment_status === 'partial' && { color: colors.warning }]}>{statusLabel}</Text>
      </View>
      {debt.invoice_number ? (
        <Text style={styles.line}>
          {t('supplier_debt.invoice', 'Facture')} {debt.invoice_number}
          {debt.due_date ? ` · ${t('supplier_debt.due', 'Échéance')} ${new Date(debt.due_date).toLocaleDateString()}` : ''}
        </Text>
      ) : (
        <Text style={styles.line}>{t('supplier_debt.no_invoice', 'Pas encore de facture')}
          {debt.due_date ? ` · ${t('supplier_debt.due', 'Échéance')} ${new Date(debt.due_date).toLocaleDateString()}` : ''}</Text>
      )}
      <View style={styles.grid}>
        <View style={styles.cell}>
          <Text style={styles.cellLabel}>{t('supplier_debt.total', 'Total dû')}</Text>
          <Text style={styles.cellValue}>{formatNumber(debt.total_amount)} FCFA</Text>
        </View>
        <View style={styles.cell}>
          <Text style={styles.cellLabel}>{t('supplier_debt.paid_amount', 'Payé')}</Text>
          <Text style={styles.cellValue}>{formatNumber(debt.paid_amount)} FCFA</Text>
        </View>
        {debt.credit_applied_amount > 0 && (
          <View style={styles.cell}>
            <Text style={styles.cellLabel}>{t('supplier_debt.credit_applied', 'Avoirs utilisés')}</Text>
            <Text style={styles.cellValue}>{formatNumber(debt.credit_applied_amount)} FCFA</Text>
          </View>
        )}
        <View style={styles.cell}>
          <Text style={styles.cellLabel}>{t('supplier_debt.remaining', 'Reste à payer')}</Text>
          <Text style={[styles.cellValue, { color: remaining > 0 ? colors.warning : colors.success }]}>
            {formatNumber(remaining)} FCFA
          </Text>
        </View>
      </View>

      {(debt.payments || []).length > 0 && (
        <View style={styles.history}>
          {debt.payments.map((payment) => (
            <Text key={payment.payment_id} style={styles.historyLine}>
              {payment.paid_at ? new Date(payment.paid_at).toLocaleDateString() : ''} ·{' '}
              {METHOD_LABELS[payment.method] || payment.method} · {formatNumber(payment.amount)} FCFA
              {payment.recorded_by_name ? ` · ${payment.recorded_by_name}` : ''}
            </Text>
          ))}
        </View>
      )}

      {canPay && (
        <>
          <View style={styles.chips}>
            {(debt.payment_options || []).map((option) => (
              <TouchableOpacity
                key={option.method}
                style={[styles.chip, method === option.method && styles.chipActive]}
                onPress={() => setMethod(option.method)}
              >
                <Text style={[styles.chipText, method === option.method && styles.chipTextActive]}>
                  {option.label}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
          {(debt.payment_options || [])
            .filter((option) => option.method === method && (option.phone || option.link || option.merchant_code))
            .map((option) => (
              <Text key={option.method} style={styles.line}>
                {option.label}{option.name ? ` · ${option.name}` : ''}
                {option.phone ? ` · ${option.phone}` : ''}
                {option.merchant_code ? ` · ${t('supplier_debt.merchant_code', 'Code marchand')} ${option.merchant_code}` : ''}
                {option.link ? (
                  <Text style={styles.link} onPress={() => void Linking.openURL(option.link!)}>
                    {' '}· {t('supplier_debt.pay_link', 'Lien de paiement')}
                  </Text>
                ) : null}
              </Text>
            ))}
          <TextInput
            style={styles.input}
            value={amount}
            onChangeText={setAmount}
            keyboardType="numeric"
            placeholder={t('supplier_debt.amount_placeholder', 'Montant réellement payé (FCFA)')}
            placeholderTextColor={colors.textMuted}
          />
          <View style={styles.actions}>
            <TouchableOpacity style={[styles.button, styles.buttonSecondary]} disabled={busy} onPress={handleRecordPayment}>
              <Text style={styles.buttonSecondaryText}>{t('supplier_debt.record_payment', 'Enregistrer le paiement')}</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[styles.button, styles.buttonPrimary]} disabled={busy} onPress={handleMarkPaid}>
              {busy ? <ActivityIndicator color="#fff" /> : (
                <Text style={styles.buttonPrimaryText}>{t('supplier_debt.mark_paid', 'Marquer payée')}</Text>
              )}
            </TouchableOpacity>
          </View>
        </>
      )}

      {role === 'merchant' && canPay && creditNotes.length > 0 && (
        <View style={styles.history}>
          <Text style={styles.sectionTitle}>{t('supplier_debt.credit_notes', 'Avoirs utilisables')}</Text>
          {creditNotes.map((note) => (
            <View key={note.credit_note_id} style={styles.creditRow}>
              <Text style={[styles.line, { flex: 1 }]}>
                {t('supplier_debt.credit_available', 'Avoir disponible')} : {formatNumber(note.available_amount)} FCFA
              </Text>
              <TextInput
                style={[styles.input, styles.creditInput]}
                value={creditAmounts[note.credit_note_id] || ''}
                onChangeText={(value) => setCreditAmounts((prev) => ({ ...prev, [note.credit_note_id]: value }))}
                keyboardType="numeric"
                placeholder={t('supplier_debt.amount', 'Montant')}
                placeholderTextColor={colors.textMuted}
              />
              <TouchableOpacity
                style={[styles.button, styles.buttonSecondary]}
                disabled={busy}
                onPress={() => {
                  const value = parseFloat((creditAmounts[note.credit_note_id] || '').replace(/\s/g, '').replace(',', '.'));
                  if (!Number.isFinite(value) || value <= 0) {
                    Alert.alert(t('common.error', 'Erreur'), t('supplier_debt.amount_required', 'Indiquez le montant à utiliser.'));
                    return;
                  }
                  void run(() => orders.applyCreditNote(orderId, note.credit_note_id, value),
                    t('supplier_debt.credit_applied_done', 'Avoir utilisé sur cette commande.'));
                }}
              >
                <Text style={styles.buttonSecondaryText}>{t('supplier_debt.use_credit', 'Utiliser')}</Text>
              </TouchableOpacity>
            </View>
          ))}
        </View>
      )}

      {pendingChanges.map((change) => (
        <View key={change.change_id} style={styles.history}>
          <Text style={styles.line}>
            {t('supplier_debt.price_proposal', 'Prix proposé')} : {change.product_name || ''}{' '}
            {formatNumber(change.old_unit_price)} → {formatNumber(change.new_unit_price)} FCFA
            {change.proposed_by_name ? ` · ${change.proposed_by_name}` : ''}
          </Text>
          {change.proposed_by_role !== role ? (
            <View style={styles.actions}>
              <TouchableOpacity
                style={[styles.button, styles.buttonPrimary]} disabled={busy}
                onPress={() => void run(() => api.decidePrice(orderId, change.change_id, true),
                  t('supplier_debt.price_accepted', 'Nouveau prix accepté et tracé.'))}
              >
                <Text style={styles.buttonPrimaryText}>{t('supplier_debt.accept_price', 'Accepter le prix')}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.button, styles.buttonSecondary]} disabled={busy}
                onPress={() => void run(() => api.decidePrice(orderId, change.change_id, false),
                  t('supplier_debt.price_rejected', 'Proposition de prix refusée.'))}
              >
                <Text style={styles.buttonSecondaryText}>{t('supplier_debt.reject_price', 'Refuser')}</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <Text style={styles.line}>{t('supplier_debt.waiting_agreement', "En attente de l'accord de l'autre côté.")}</Text>
          )}
        </View>
      ))}

      {(debt.price_changes || []).filter((c) => c.status !== 'pending').map((change) => (
        <Text key={change.change_id} style={styles.historyLine}>
          {change.product_name || ''} : {formatNumber(change.old_unit_price)} → {formatNumber(change.new_unit_price)} FCFA ·{' '}
          {change.status === 'accepted'
            ? t('supplier_debt.price_agreed', 'accord tracé')
            : t('supplier_debt.price_refused', 'refusé')}
          {change.decided_by_name ? ` · ${change.decided_by_name}` : ''}
        </Text>
      ))}

      {canProposePrice && pendingChanges.length === 0 && (
        <View style={styles.history}>
          <Text style={styles.sectionTitle}>
            {t('supplier_debt.change_price', 'Modifier un prix unitaire (accord de l’autre côté)')}
          </Text>
          <View style={styles.chips}>
            {(items || []).map((item) => (
              <TouchableOpacity
                key={item.item_id}
                style={[styles.chip, priceItemId === item.item_id && styles.chipActive]}
                onPress={() => setPriceItemId(item.item_id)}
              >
                <Text style={[styles.chipText, priceItemId === item.item_id && styles.chipTextActive]}>
                  {item.product_name || item.product_id} · {formatNumber(item.unit_price)} FCFA
                </Text>
              </TouchableOpacity>
            ))}
          </View>
          <TextInput
            style={styles.input}
            value={newPrice}
            onChangeText={setNewPrice}
            keyboardType="numeric"
            placeholder={t('supplier_debt.new_unit_price', 'Nouveau prix unitaire convenu (FCFA)')}
            placeholderTextColor={colors.textMuted}
          />
          <TouchableOpacity
            style={[styles.button, styles.buttonSecondary]} disabled={busy}
            onPress={() => {
              const value = parseFloat(newPrice.replace(/\s/g, '').replace(',', '.'));
              if (!priceItemId || !Number.isFinite(value) || value < 0) {
                Alert.alert(t('common.error', 'Erreur'),
                  t('supplier_debt.price_required', 'Choisissez la ligne et indiquez le nouveau prix unitaire.'));
                return;
              }
              void run(() => api.proposePrice(orderId, priceItemId, value),
                t('supplier_debt.price_proposed', "Proposition envoyée : l'autre côté doit l'accepter."));
            }}
          >
            <Text style={styles.buttonSecondaryText}>{t('supplier_debt.propose_price', 'Proposer ce prix')}</Text>
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
}

const createStyles = (colors: any) => StyleSheet.create({
  card: {
    backgroundColor: colors.card, borderColor: colors.border, borderWidth: 1,
    borderRadius: BorderRadius.lg, padding: Spacing.md, marginTop: Spacing.md, gap: Spacing.sm,
  },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  title: { color: colors.text, fontWeight: '800', fontSize: FontSize.md },
  status: { color: colors.textMuted, fontWeight: '700', fontSize: FontSize.sm },
  line: { color: colors.textSecondary, fontSize: FontSize.sm },
  link: { color: colors.primary, fontWeight: '700' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm },
  cell: { minWidth: '45%', flexGrow: 1 },
  cellLabel: { color: colors.textMuted, fontSize: FontSize.xs, textTransform: 'uppercase' },
  cellValue: { color: colors.text, fontWeight: '800', fontSize: FontSize.md },
  history: { gap: 4, marginTop: Spacing.xs },
  historyLine: { color: colors.textMuted, fontSize: FontSize.sm },
  sectionTitle: { color: colors.text, fontWeight: '700', fontSize: FontSize.sm },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.xs },
  chip: {
    borderColor: colors.border, borderWidth: 1, borderRadius: BorderRadius.full,
    paddingHorizontal: Spacing.sm, paddingVertical: 6, backgroundColor: colors.inputBg,
  },
  chipActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  chipText: { color: colors.textSecondary, fontSize: FontSize.sm, fontWeight: '600' },
  chipTextActive: { color: '#fff' },
  input: {
    backgroundColor: colors.inputBg, borderColor: colors.border, borderWidth: 1,
    borderRadius: BorderRadius.md, paddingHorizontal: Spacing.sm, paddingVertical: 10,
    color: colors.text, fontSize: FontSize.md,
  },
  actions: { flexDirection: 'row', gap: Spacing.sm, flexWrap: 'wrap' },
  button: {
    borderRadius: BorderRadius.md, paddingHorizontal: Spacing.md, paddingVertical: 10,
    alignItems: 'center', justifyContent: 'center',
  },
  buttonPrimary: { backgroundColor: colors.primary, flexGrow: 1 },
  buttonPrimaryText: { color: '#fff', fontWeight: '800' },
  buttonSecondary: { borderColor: colors.border, borderWidth: 1, backgroundColor: colors.inputBg, flexGrow: 1 },
  buttonSecondaryText: { color: colors.text, fontWeight: '700' },
  creditRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.xs },
  creditInput: { width: 110 },
});
