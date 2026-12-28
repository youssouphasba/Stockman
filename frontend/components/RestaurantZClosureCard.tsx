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
import { getActiveLocale } from '../utils/activeLocale';
import i18n from '../services/i18n';

// Valeurs canoniques envoyées au serveur ; seul l'affichage est traduit.
const SERVICE_LABELS = ['Service Midi', 'Service Soir', 'Journée'];
const serviceLabelText = (label: string) => label === 'Service Midi'
  ? i18n.t('restaurant_z_closure.service_midi', { defaultValue: "Service Midi" })
  : label === 'Service Soir'
    ? i18n.t('restaurant_z_closure.service_soir', { defaultValue: "Service Soir" })
    : i18n.t('restaurant_z_closure.journee', { defaultValue: "Journée" });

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

  const fmt = (val: number) => `${Math.round(Number(val) || 0).toLocaleString(getActiveLocale())} ${currencyLabel}`;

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
      Alert.alert(i18n.t('restaurant_z_closure.fond_de_caisse_manquant', { defaultValue: "Fond de caisse manquant" }), i18n.t('restaurant_z_closure.saisissez_le_fond_de_caisse_reellement_present_dans_le_t', { defaultValue: "Saisissez le fond de caisse réellement présent dans le tiroir (0 si aucun)." }));
      return;
    }
    const amount = parseFloat(openingCash.replace(',', '.'));
    if (Number.isNaN(amount) || amount < 0) {
      Alert.alert(i18n.t('crm.error_invalid_amount', { defaultValue: "Montant invalide" }), i18n.t('restaurant_z_closure.saisissez_un_fond_de_caisse_valide_0_ou_plus', { defaultValue: "Saisissez un fond de caisse valide (0 ou plus)." }));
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
      Alert.alert(i18n.t('common.error', { defaultValue: "Erreur" }), err?.message || i18n.t('restaurant_z_closure.impossible_d_ouvrir_la_caisse', { defaultValue: "Impossible d'ouvrir la caisse." }));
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
      Alert.alert(i18n.t('common.error', { defaultValue: "Erreur" }), err?.message || i18n.t('restaurant_z_closure.impossible_d_annuler_l_ouverture', { defaultValue: "Impossible d'annuler l'ouverture." }));
    } finally {
      setBusy(false);
    }
  };

  const handleClose = async () => {
    const amount = parseFloat(countedCash.replace(',', '.'));
    if (Number.isNaN(amount) || amount < 0) {
      Alert.alert(i18n.t('crm.error_invalid_amount', { defaultValue: "Montant invalide" }), i18n.t('restaurant_z_closure.saisissez_le_montant_des_especes_comptees', { defaultValue: "Saisissez le montant des espèces comptées." }));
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
        i18n.t('restaurant_z_closure.cloture_numero', { number: z.z_number, defaultValue: "Clôture {{number}}" }),
        i18n.t('restaurant_z_closure.cloture_detail', { expected: fmt(z.expected_cash), counted: fmt(z.counted_cash), variance: `${z.cash_variance >= 0 ? '+' : ''}${fmt(z.cash_variance)}`, defaultValue: "Attendu : {{expected}}\nCompté : {{counted}}\nÉcart : {{variance}}" })
      );
      await load();
    } catch (err: any) {
      Alert.alert(i18n.t('common.error', { defaultValue: "Erreur" }), err?.message || i18n.t('restaurant_z_closure.impossible_de_cloturer_la_caisse', { defaultValue: "Impossible de clôturer la caisse." }));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={[glassStyle, styles.card, { borderColor: colors.glassBorder }]}>
      <View style={styles.headerRow}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
          <Ionicons name="calculator-outline" size={18} color={colors.primary} />
          <Text style={[styles.title, { color: colors.text }]}>{i18n.t('restaurant_z_closure.caisse_cloture_z', { defaultValue: "Caisse & Clôture Z" }) }</Text>
        </View>
        <View style={[styles.badge, { backgroundColor: isOpen ? colors.success + '22' : colors.glass }]}>
          <Text style={{ fontSize: 10, fontWeight: '800', color: isOpen ? colors.success : colors.textSecondary }}>
            {isOpen ? 'OUVERTE' : i18n.t('restaurant_z_closure.fermee', { defaultValue: "FERMÉE" })}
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
                    {serviceLabelText(lbl)}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
          <TextInput
            value={openingCash}
            onChangeText={setOpeningCash}
            keyboardType="numeric"
            placeholder={i18n.t('restaurant_z_closure.fond_de_caisse_initial_0_si_aucun', { defaultValue: "Fond de caisse initial (0 si aucun)" })}
            placeholderTextColor={colors.textMuted}
            style={[styles.input, { color: colors.text, borderColor: colors.divider, backgroundColor: colors.inputBg }]}
          />
          <TouchableOpacity
            onPress={() => void handleOpen()}
            disabled={busy || !openingCash.trim()}
            style={[styles.primaryBtn, { backgroundColor: colors.primary, opacity: busy || !openingCash.trim() ? 0.5 : 1 }]}
          >
            <Ionicons name="play-outline" size={16} color="#fff" />
            <Text style={styles.primaryBtnText}>{busy ? 'Ouverture...' : i18n.t('restaurant_z_closure.ouvrir_la_caisse', { defaultValue: "Ouvrir la caisse" })}</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <View style={{ gap: 10 }}>
          <Text style={{ color: colors.textSecondary, fontSize: 12 }}>
            {session?.service_label} · Fond : <Text style={{ color: colors.text, fontWeight: '700' }}>{fmt(session?.opening_cash || 0)}</Text>
            {session?.opened_by_name ? i18n.t('restaurant_z_closure.ouverte_par', { name: session.opened_by_name, defaultValue: " · Ouverte par {{name}}" }) : ''}
            {session?.opened_at ? i18n.t('restaurant_z_closure.ouverte_a', { time: new Date(session.opened_at).toLocaleTimeString(getActiveLocale(), { hour: '2-digit', minute: '2-digit' }), defaultValue: " à {{time}}" }) : ''}
          </Text>
          {summary && (
            <View style={styles.kpiGrid}>
              <View style={[styles.kpiBox, { backgroundColor: colors.bgDark + '88', borderColor: colors.glassBorder }]}>
                <Text style={[styles.kpiLabel, { color: colors.textMuted }]}>{i18n.t('restaurant_z_closure.ca_service', { defaultValue: "CA service" }) }</Text>
                <Text style={[styles.kpiVal, { color: colors.success }]}>{fmt(summary.total_revenue || 0)}</Text>
              </View>
              <View style={[styles.kpiBox, { backgroundColor: colors.bgDark + '88', borderColor: colors.glassBorder }]}>
                <Text style={[styles.kpiLabel, { color: colors.textMuted }]}>Food Cost</Text>
                <Text style={[styles.kpiVal, { color: (summary.food_cost_percent || 0) > 40 ? colors.danger : colors.primary }]}>
                  {Number(summary.food_cost_percent || 0).toFixed(1)} %
                </Text>
              </View>
              <View style={[styles.kpiBox, { backgroundColor: colors.bgDark + '88', borderColor: colors.glassBorder }]}>
                <Text style={[styles.kpiLabel, { color: colors.textMuted }]}>{i18n.t('restaurant_z_closure.attendu_tiroir', { defaultValue: "Attendu tiroir" }) }</Text>
                <Text style={[styles.kpiVal, { color: colors.text }]}>
                  {blindClose ? i18n.t('restaurant_z_closure.a_laveugle', { defaultValue: "À l’aveugle" }) : fmt(summary.expected_cash || 0)}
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
              <Text style={[styles.primaryBtnText, { color: colors.textSecondary }]}>{i18n.t('restaurant_z_closure.annuler_cette_ouverture_aucune_vente', { defaultValue: "Annuler cette ouverture (aucune vente)" }) }</Text>
            </TouchableOpacity>
          )}
          <TextInput
            value={countedCash}
            onChangeText={setCountedCash}
            keyboardType="numeric"
            placeholder={i18n.t('restaurant_z_closure.especes_comptees_en_tiroir', { defaultValue: "Espèces comptées en tiroir *" })}
            placeholderTextColor={colors.textMuted}
            style={[styles.input, { color: colors.text, borderColor: colors.warning + '66', backgroundColor: colors.inputBg }]}
          />
          <TextInput
            value={closeNotes}
            onChangeText={setCloseNotes}
            placeholder={i18n.t('restaurant_z_closure.note_de_cloture_optionnel', { defaultValue: "Note de clôture (optionnel)" })}
            placeholderTextColor={colors.textMuted}
            style={[styles.input, { color: colors.text, borderColor: colors.divider, backgroundColor: colors.inputBg }]}
          />
          <TouchableOpacity
            onPress={() => void handleClose()}
            disabled={busy || !countedCash.trim()}
            style={[styles.primaryBtn, { backgroundColor: colors.warning, opacity: busy || !countedCash.trim() ? 0.5 : 1 }]}
          >
            <Ionicons name="lock-closed-outline" size={16} color="#111" />
            <Text style={[styles.primaryBtnText, { color: '#111' }]}>{busy ? i18n.t('restaurant_z_closure.cloture', { defaultValue: "Clôture..." }) : i18n.t('restaurant_z_closure.cloturer_le_service_z', { defaultValue: "Clôturer le service (Z)" })}</Text>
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
