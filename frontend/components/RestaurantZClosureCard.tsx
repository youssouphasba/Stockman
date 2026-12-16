import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../contexts/ThemeContext';
import { restaurantOrders } from '../services/api';
import { BorderRadius, FontSize, Spacing } from '../constants/theme';

const SERVICE_LABELS = ['Service Midi', 'Service Soir', 'Journée'];

type Props = {
  currencyLabel?: string;
};

export default function RestaurantZClosureCard({ currencyLabel = 'FCFA' }: Props) {
  const { colors, glassStyle } = useTheme();
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  const [session, setSession] = useState<any | null>(null);
  const [summary, setSummary] = useState<any | null>(null);
  const [blindClose, setBlindClose] = useState(false);
  const [zHistory, setZHistory] = useState<any[]>([]);

  const [serviceLabel, setServiceLabel] = useState('Journée');
  const [openingCash, setOpeningCash] = useState('');
  const [countedCash, setCountedCash] = useState('');
  const [closeNotes, setCloseNotes] = useState('');

  const fmt = (val: number) => `${Math.round(Number(val) || 0).toLocaleString('fr-FR')} ${currencyLabel}`;

  const load = useCallback(async () => {
    try {
      setLoading(true);
      const [cur, history] = await Promise.all([
        restaurantOrders.currentCashSession(),
        restaurantOrders.zReports().catch(() => []),
      ]);
      setIsOpen(Boolean(cur?.open));
      setSession(cur?.session || null);
      setSummary(cur?.summary || null);
      setBlindClose(Boolean(cur?.blind_cash_close));
      setZHistory(Array.isArray(history) ? history : []);
    } catch {
      // silent
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleOpen = async () => {
    if (!openingCash.trim()) {
      Alert.alert('Fond de caisse manquant', 'Saisissez le fond de caisse réellement présent dans le tiroir (0 si aucun).');
      return;
    }
    const amount = parseFloat(openingCash.replace(',', '.'));
    if (Number.isNaN(amount) || amount < 0) {
      Alert.alert('Montant invalide', 'Saisissez un fond de caisse valide (0 ou plus).');
      return;
    }
    try {
      setBusy(true);
      await restaurantOrders.openCashSession({
        opening_cash: amount,
        service_label: serviceLabel,
      });
      await load();
    } catch (err: any) {
      Alert.alert('Erreur', err?.message || "Impossible d'ouvrir la caisse.");
    } finally {
      setBusy(false);
    }
  };

  const handleCancelOpening = async () => {
    try {
      setBusy(true);
      await restaurantOrders.cancelCashSessionOpening();
      setOpeningCash('');
      await load();
    } catch (err: any) {
      Alert.alert('Erreur', err?.message || "Impossible d'annuler l'ouverture.");
    } finally {
      setBusy(false);
    }
  };

  const handleClose = async () => {
    const amount = parseFloat(countedCash.replace(',', '.'));
    if (Number.isNaN(amount) || amount < 0) {
      Alert.alert('Montant invalide', 'Saisissez le montant des espèces comptées.');
      return;
    }
    try {
      setBusy(true);
      const z = await restaurantOrders.closeCashSession({
        counted_cash: amount,
        notes: closeNotes.trim(),
      });
      setCountedCash('');
      setCloseNotes('');
      Alert.alert(
        `Clôture ${z.z_number}`,
        `Attendu : ${fmt(z.expected_cash)}\nCompté : ${fmt(z.counted_cash)}\nÉcart : ${z.cash_variance >= 0 ? '+' : ''}${fmt(z.cash_variance)}`
      );
      await load();
    } catch (err: any) {
      Alert.alert('Erreur', err?.message || 'Impossible de clôturer la caisse.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={[glassStyle, styles.card, { borderColor: colors.glassBorder }]}>
      <View style={styles.headerRow}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
          <Ionicons name="calculator-outline" size={18} color={colors.primary} />
          <Text style={[styles.title, { color: colors.text }]}>Caisse &amp; Clôture Z</Text>
        </View>
        <View style={[styles.badge, { backgroundColor: isOpen ? colors.success + '22' : colors.glass }]}>
          <Text style={{ fontSize: 10, fontWeight: '800', color: isOpen ? colors.success : colors.textSecondary }}>
            {isOpen ? 'OUVERTE' : 'FERMÉE'}
          </Text>
        </View>
      </View>

      {loading ? (
        <ActivityIndicator size="small" color={colors.primary} style={{ marginVertical: Spacing.sm }} />
      ) : !isOpen ? (
        <View style={{ gap: 10 }}>
          <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
            {SERVICE_LABELS.map((lbl) => {
              const active = serviceLabel === lbl;
              return (
                <TouchableOpacity
                  key={lbl}
                  onPress={() => setServiceLabel(lbl)}
                  style={[
                    styles.chip,
                    {
                      borderColor: active ? colors.primary : colors.divider,
                      backgroundColor: active ? colors.primary + '22' : 'transparent',
                    },
                  ]}
                >
                  <Text style={{ fontSize: 12, fontWeight: '700', color: active ? colors.primary : colors.textSecondary }}>
                    {lbl}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
          <TextInput
            value={openingCash}
            onChangeText={setOpeningCash}
            keyboardType="numeric"
            placeholder="Fond de caisse initial (0 si aucun)"
            placeholderTextColor={colors.textMuted}
            style={[styles.input, { color: colors.text, borderColor: colors.divider, backgroundColor: colors.inputBg }]}
          />
          <TouchableOpacity
            onPress={() => void handleOpen()}
            disabled={busy || !openingCash.trim()}
            style={[styles.primaryBtn, { backgroundColor: colors.primary, opacity: busy || !openingCash.trim() ? 0.5 : 1 }]}
          >
            <Ionicons name="play-outline" size={16} color="#fff" />
            <Text style={styles.primaryBtnText}>{busy ? 'Ouverture...' : 'Ouvrir la caisse'}</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <View style={{ gap: 10 }}>
          <Text style={{ color: colors.textSecondary, fontSize: 12 }}>
            {session?.service_label} · Fond : <Text style={{ color: colors.text, fontWeight: '700' }}>{fmt(session?.opening_cash || 0)}</Text>
            {session?.opened_by_name ? ` · Ouverte par ${session.opened_by_name}` : ''}
            {session?.opened_at ? ` à ${new Date(session.opened_at).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}` : ''}
          </Text>
          {summary && (
            <View style={styles.kpiGrid}>
              <View style={[styles.kpiBox, { backgroundColor: colors.bgDark + '88', borderColor: colors.glassBorder }]}>
                <Text style={[styles.kpiLabel, { color: colors.textMuted }]}>CA service</Text>
                <Text style={[styles.kpiVal, { color: colors.success }]}>{fmt(summary.total_revenue || 0)}</Text>
              </View>
              <View style={[styles.kpiBox, { backgroundColor: colors.bgDark + '88', borderColor: colors.glassBorder }]}>
                <Text style={[styles.kpiLabel, { color: colors.textMuted }]}>Food Cost</Text>
                <Text style={[styles.kpiVal, { color: (summary.food_cost_percent || 0) > 40 ? colors.danger : colors.primary }]}>
                  {Number(summary.food_cost_percent || 0).toFixed(1)} %
                </Text>
              </View>
              <View style={[styles.kpiBox, { backgroundColor: colors.bgDark + '88', borderColor: colors.glassBorder }]}>
                <Text style={[styles.kpiLabel, { color: colors.textMuted }]}>Attendu tiroir</Text>
                <Text style={[styles.kpiVal, { color: colors.text }]}>
                  {blindClose ? 'À l’aveugle' : fmt(summary.expected_cash || 0)}
                </Text>
              </View>
            </View>
          )}
          {(!summary || (summary.sales_count || 0) === 0) && (
            <TouchableOpacity
              onPress={() => void handleCancelOpening()}
              disabled={busy}
              style={[styles.primaryBtn, { backgroundColor: 'transparent', borderWidth: 1, borderColor: colors.divider, opacity: busy ? 0.5 : 1 }]}
            >
              <Text style={[styles.primaryBtnText, { color: colors.textSecondary }]}>Annuler cette ouverture (aucune vente)</Text>
            </TouchableOpacity>
          )}
          <TextInput
            value={countedCash}
            onChangeText={setCountedCash}
            keyboardType="numeric"
            placeholder="Espèces comptées en tiroir *"
            placeholderTextColor={colors.textMuted}
            style={[styles.input, { color: colors.text, borderColor: colors.warning + '66', backgroundColor: colors.inputBg }]}
          />
          <TextInput
            value={closeNotes}
            onChangeText={setCloseNotes}
            placeholder="Note de clôture (optionnel)"
            placeholderTextColor={colors.textMuted}
            style={[styles.input, { color: colors.text, borderColor: colors.divider, backgroundColor: colors.inputBg }]}
          />
          <TouchableOpacity
            onPress={() => void handleClose()}
            disabled={busy || !countedCash.trim()}
            style={[styles.primaryBtn, { backgroundColor: colors.warning, opacity: busy || !countedCash.trim() ? 0.5 : 1 }]}
          >
            <Ionicons name="lock-closed-outline" size={16} color="#111" />
            <Text style={[styles.primaryBtnText, { color: '#111' }]}>{busy ? 'Clôture...' : 'Clôturer le service (Z)'}</Text>
          </TouchableOpacity>
        </View>
      )}

      {zHistory.length > 0 && (
        <View style={{ borderTopWidth: 1, borderTopColor: colors.divider, paddingTop: 10, gap: 6 }}>
          <Text style={{ color: colors.textMuted, fontSize: 11, fontWeight: '800', textTransform: 'uppercase' }}>
            Dernières clôtures Z
          </Text>
          {zHistory.slice(0, 3).map((z) => (
            <View key={z.z_id} style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Text style={{ color: colors.text, fontSize: 12, fontWeight: '700' }}>
                {z.z_number} · {fmt(z.summary?.total_revenue || 0)}
              </Text>
              <Text style={{ fontSize: 11, fontWeight: '700', color: z.cash_variance === 0 ? colors.success : colors.warning }}>
                Écart {z.cash_variance >= 0 ? '+' : ''}{fmt(z.cash_variance || 0)}
              </Text>
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    padding: Spacing.md,
    borderRadius: BorderRadius.lg,
    borderWidth: 1,
    gap: 12,
    marginBottom: Spacing.md,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  title: {
    fontSize: FontSize.md,
    fontWeight: '800',
  },
  badge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: BorderRadius.full,
  },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: BorderRadius.full,
    borderWidth: 1,
  },
  input: {
    borderWidth: 1,
    borderRadius: BorderRadius.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: FontSize.sm,
  },
  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderRadius: BorderRadius.md,
    paddingVertical: 11,
  },
  primaryBtnText: {
    color: '#fff',
    fontSize: FontSize.sm,
    fontWeight: '800',
  },
  kpiGrid: {
    flexDirection: 'row',
    gap: 8,
  },
  kpiBox: {
    flex: 1,
    borderRadius: BorderRadius.md,
    borderWidth: 1,
    padding: 8,
    gap: 2,
  },
  kpiLabel: {
    fontSize: 10,
    fontWeight: '700',
  },
  kpiVal: {
    fontSize: 12,
    fontWeight: '800',
  },
});
