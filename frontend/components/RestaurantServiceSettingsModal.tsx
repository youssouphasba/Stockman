import React, { useCallback, useEffect, useState } from 'react';
import {
  Modal,
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  TextInput,
  Switch,
  ActivityIndicator,
  Alert,
  DeviceEventEmitter,
  StyleSheet,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useTheme } from '../contexts/ThemeContext';
import { userFeatures } from '../services/api';
import {
  DEFAULT_KITCHEN_STATIONS,
  getDefaultRestaurantServiceSettings,
  type PackagingFeeMode,
  type PaymentTiming,
  type RestaurantServiceMode,
  type RestaurantServiceSettings,
  type ServiceType,
  type StockoutBehavior,
  type TableStatusAfterPay,
} from '../../shared/restaurant';
import { BorderRadius, FontSize, Spacing } from '../constants/theme';
import KeyboardOverlay from './KeyboardOverlay';
import i18n from '../services/i18n';

type Props = {
  visible: boolean;
  onClose: () => void;
  sector?: string | null;
  foodProfile?: string | null;
  initialSettings?: RestaurantServiceSettings | null;
  onSaved?: (settings: RestaurantServiceSettings) => void;
};

export default function RestaurantServiceSettingsModal({
  visible,
  onClose,
  sector,
  foodProfile,
  initialSettings,
  onSaved,
}: Props) {
  const { colors } = useTheme();
  const profile = foodProfile || sector || 'restaurant';
  const isBakery = profile === 'boulangerie';

  const [form, setForm] = useState<RestaurantServiceSettings>(() =>
    initialSettings || getDefaultRestaurantServiceSettings(sector)
  );
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [stationsText, setStationsText] = useState('');
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const loadSettings = useCallback(() => {
    setLoading(true);
    setLoadError(null);
    userFeatures
      .get()
      .then((res) => {
        const next = res.restaurant_settings || getDefaultRestaurantServiceSettings(res.sector, res.restaurant_service_mode);
        setForm(next);
        setStationsText((next.kitchen_stations || DEFAULT_KITCHEN_STATIONS).join(', '));
      })
      .catch((error: any) => {
        // Ne jamais présenter des valeurs par défaut comme la configuration réelle :
        // l'enregistrement reste bloqué tant que le chargement n'a pas réussi.
        setLoadError(error?.message || i18n.t('restaurant_service_settings.impossible_de_charger_vos_reglages_actuels', { defaultValue: "Impossible de charger vos réglages actuels." }));
      })
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (!visible) return;
    if (initialSettings) {
      setForm(initialSettings);
      setStationsText((initialSettings.kitchen_stations || DEFAULT_KITCHEN_STATIONS).join(', '));
    }
    loadSettings();
  }, [visible, initialSettings, sector, loadSettings]);

  const updateField = <K extends keyof RestaurantServiceSettings>(key: K, value: RestaurantServiceSettings[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const handleSave = async () => {
    if (loadError) {
      Alert.alert(i18n.t('restaurant_service_settings.reglages_non_charges', { defaultValue: "Réglages non chargés" }), i18n.t('restaurant_service_settings.rechargez_vos_reglages_actuels_avant_denregistrer_pour_n', { defaultValue: "Rechargez vos réglages actuels avant d’enregistrer, pour ne pas écraser votre configuration." }));
      return;
    }
    if (form.kitchen_warning_minutes >= form.kitchen_urgency_minutes) {
      Alert.alert(i18n.t('restaurant_service_settings.delais_cuisine', { defaultValue: "Délais cuisine" }), i18n.t('restaurant_service_settings.le_seuil_attention_doit_etre_inferieur_au_seuil_urgent', { defaultValue: "Le seuil « Attention » doit être inférieur au seuil « Urgent »." }));
      return;
    }
    const parsedStations = stationsText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 8);
    if (parsedStations.length === 0) {
      Alert.alert(i18n.t('restaurant_service_settings.postes_de_preparation', { defaultValue: "Postes de préparation" }), i18n.t('restaurant_service_settings.indiquez_au_moins_un_poste_ex_cuisine_bar', { defaultValue: "Indiquez au moins un poste (ex. Cuisine, Bar)." }));
      return;
    }
    const payload: Partial<RestaurantServiceSettings> = {
      ...form,
      kitchen_stations: parsedStations,
    };
    try {
      setSaving(true);
      const res = await userFeatures.updateRestaurantSettings(payload);
      const saved = res.restaurant_settings || (payload as RestaurantServiceSettings);
      if (saved.restaurant_service_mode) {
        DeviceEventEmitter.emit('restaurant:service-mode-changed', saved.restaurant_service_mode);
      }
      onSaved?.(saved);
      Alert.alert(i18n.t('restaurant_service_settings.reglages_enregistres', { defaultValue: "Réglages enregistrés" }), i18n.t('restaurant_service_settings.votre_fonctionnement_de_service_a_bien_ete_mis_a_jour', { defaultValue: "Votre fonctionnement de service a bien été mis à jour." }));
      onClose();
    } catch (error: any) {
      Alert.alert(i18n.t('common.error', { defaultValue: "Erreur" }), error?.message || i18n.t('restaurant_service_settings.impossible_denregistrer_les_reglages_du_service', { defaultValue: "Impossible d’enregistrer les réglages du service." }));
    } finally {
      setSaving(false);
    }
  };

  const chip = (active: boolean) => ({
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: BorderRadius.md,
    borderWidth: 1,
    borderColor: active ? colors.primary : colors.divider,
    backgroundColor: active ? colors.primary + '20' : colors.inputBg,
  });

  const chipText = (active: boolean) => ({
    color: active ? colors.primary : colors.textSecondary,
    fontSize: FontSize.xs,
    fontWeight: '700' as const,
  });

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <KeyboardOverlay style={styles.overlay}>
        <LinearGradient colors={[colors.bgDark, colors.bgMid]} style={styles.sheet}>
          <View style={styles.header}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.title, { color: colors.text }]}>{i18n.t('restaurant_service_settings.reglages_du_service', { defaultValue: "Réglages du service" }) }</Text>
              <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
                Adaptez Stockman à votre façon de servir et d’encaisser.
              </Text>
            </View>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
              <Ionicons name="close" size={24} color={colors.text} />
            </TouchableOpacity>
          </View>

          {loadError && !loading ? (
            <View style={{ padding: Spacing.lg, gap: 12 }}>
              <Text style={{ color: colors.danger, fontWeight: '800' }}>{i18n.t('restaurant_service_settings.reglages_actuels_non_charges', { defaultValue: "Réglages actuels non chargés" }) }</Text>
              <Text style={{ color: colors.textSecondary }}>
                {loadError} Les valeurs affichées ne sont pas fiables et l’enregistrement est bloqué pour ne pas écraser votre configuration.
              </Text>
              <TouchableOpacity onPress={loadSettings} style={[styles.footerBtn, { backgroundColor: colors.primary }]}>
                <Text style={{ color: '#fff', fontWeight: '800' }}>{i18n.t('common.retry', { defaultValue: "Réessayer" }) }</Text>
              </TouchableOpacity>
            </View>
          ) : loading ? (
            <ActivityIndicator color={colors.primary} style={{ marginVertical: 40 }} />
          ) : (
            <ScrollView style={{ flex: 1 }} contentContainerStyle={[styles.body, { paddingBottom: 28 }]} showsVerticalScrollIndicator={false}>
              {/* NIVEAU 1 : ESSENTIELS */}
              <Text style={[styles.sectionHeader, { color: colors.primary }]}>{i18n.t('restaurant_service_settings.essentiels', { defaultValue: "Essentiels" }) }</Text>

              {!isBakery && (
                <View style={styles.block}>
                  <Text style={[styles.label, { color: colors.text }]}>{i18n.t('restaurant_service_settings.mode_de_service', { defaultValue: "Mode de service" }) }</Text>
                  <View style={styles.rowWrap}>
                    {([
                      { key: 'table', label: i18n.t('restaurant_service_settings.service_a_table', { defaultValue: "Service à table" }) },
                      { key: 'counter', label: 'Comptoir / Fast-food' },
                      { key: 'hybrid', label: 'Hybride' },
                    ] as Array<{ key: RestaurantServiceMode; label: string }>).map((opt) => (
                      <TouchableOpacity
                        key={opt.key}
                        style={chip(form.restaurant_service_mode === opt.key)}
                        onPress={() => updateField('restaurant_service_mode', opt.key)}
                      >
                        <Text style={chipText(form.restaurant_service_mode === opt.key)}>{opt.label}</Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                </View>
              )}

              <View style={styles.block}>
                <Text style={[styles.label, { color: colors.text }]}>{i18n.t('restaurant_service_settings.type_de_commande_par_defaut_en_caisse', { defaultValue: "Type de commande par défaut en caisse" }) }</Text>
                <View style={styles.rowWrap}>
                  {([
                    { key: 'dine_in', label: i18n.t('restaurant_service_settings.sur_place', { defaultValue: "Sur place" }) },
                    { key: 'takeaway', label: i18n.t('restaurant_service_settings.a_emporter', { defaultValue: "À emporter" }) },
                    { key: 'delivery', label: i18n.t('orders_screen.livraison', { defaultValue: "Livraison" }) },
                  ] as Array<{ key: ServiceType; label: string }>).map((opt) => (
                    <TouchableOpacity
                      key={opt.key}
                      style={chip(form.default_order_type === opt.key)}
                      onPress={() => updateField('default_order_type', opt.key)}
                    >
                      <Text style={chipText(form.default_order_type === opt.key)}>{opt.label}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>

              <View style={styles.block}>
                <Text style={[styles.label, { color: colors.text }]}>{i18n.t('restaurant_service_settings.quand_encaisse_t_on_le_client', { defaultValue: "Quand encaisse-t-on le client ?" }) }</Text>
                <View style={styles.rowWrap}>
                  {([
                    { key: 'before_prep', label: i18n.t('pos.production_mode_on_demand', { defaultValue: "À la commande" }) },
                    { key: 'after_meal', label: 'En fin de repas' },
                    { key: 'both', label: i18n.t('restaurant_service_settings.les_deux', { defaultValue: "Les deux" }) },
                  ] as Array<{ key: PaymentTiming; label: string }>).map((opt) => (
                    <TouchableOpacity
                      key={opt.key}
                      style={chip(form.payment_timing === opt.key)}
                      onPress={() => updateField('payment_timing', opt.key)}
                    >
                      <Text style={chipText(form.payment_timing === opt.key)}>{opt.label}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>

              <View style={styles.block}>
                <Text style={[styles.label, { color: colors.text }]}>
                  Emballage automatique (À emporter / Livraison)
                </Text>
                <Text style={[styles.hint, { color: colors.textMuted }]}>
                  Laissez à 0 pour ne rien facturer en plus.
                </Text>
                <View style={[styles.rowWrap, { alignItems: 'center', marginTop: 6 }]}>
                  <TextInput
                    style={[styles.numInput, { color: colors.text, borderColor: colors.divider, backgroundColor: colors.inputBg }]}
                    keyboardType="numeric"
                    value={String(form.packaging_fee_amount ?? 0)}
                    onChangeText={(txt) => {
                      const val = Number(txt.replace(/[^0-9.]/g, '')) || 0;
                      updateField('packaging_fee_amount', val);
                    }}
                    placeholder="0"
                    placeholderTextColor={colors.textMuted}
                  />
                  {([
                    { key: 'per_order', label: i18n.t('restaurant_service_settings.par_commande', { defaultValue: "Par commande" }) },
                    { key: 'per_item', label: i18n.t('restaurant_service_settings.par_article', { defaultValue: "Par article" }) },
                  ] as Array<{ key: PackagingFeeMode; label: string }>).map((opt) => (
                    <TouchableOpacity
                      key={opt.key}
                      style={chip(form.packaging_fee_mode === opt.key)}
                      onPress={() => updateField('packaging_fee_mode', opt.key)}
                    >
                      <Text style={chipText(form.packaging_fee_mode === opt.key)}>{opt.label}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>

              {!isBakery && (
                <View style={styles.block}>
                  <Text style={[styles.label, { color: colors.text }]}>{i18n.t('restaurant_service_settings.delais_dalerte_cuisine_en_minutes', { defaultValue: "Délais d’alerte cuisine (en minutes)" }) }</Text>
                  <View style={{ flexDirection: 'row', gap: 12, marginTop: 4 }}>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.hint, { color: colors.warning }]}>{i18n.t('restaurant_service_settings.attention_orange', { defaultValue: "Attention (orange)" }) }</Text>
                      <TextInput
                        style={[styles.numInput, { color: colors.text, borderColor: colors.divider, backgroundColor: colors.inputBg, marginTop: 4 }]}
                        keyboardType="numeric"
                        value={String(form.kitchen_warning_minutes)}
                        onChangeText={(txt) => {
                          const v = Math.max(2, Math.min(55, parseInt(txt.replace(/\D/g, '') || '5', 10)));
                          updateField('kitchen_warning_minutes', v);
                        }}
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.hint, { color: colors.danger }]}>{i18n.t('restaurant_service_settings.urgent_rouge', { defaultValue: "Urgent (rouge)" }) }</Text>
                      <TextInput
                        style={[styles.numInput, { color: colors.text, borderColor: colors.divider, backgroundColor: colors.inputBg, marginTop: 4 }]}
                        keyboardType="numeric"
                        value={String(form.kitchen_urgency_minutes)}
                        onChangeText={(txt) => {
                          const v = Math.max(3, Math.min(60, parseInt(txt.replace(/\D/g, '') || '15', 10)));
                          updateField('kitchen_urgency_minutes', v);
                        }}
                      />
                    </View>
                  </View>
                </View>
              )}

              <View style={styles.block}>
                <Text style={[styles.label, { color: colors.text }]}>{i18n.t('restaurant_service_settings.en_cas_de_rupture_de_stock_sur_un_plat', { defaultValue: "En cas de rupture de stock sur un plat" }) }</Text>
                <View style={styles.rowWrap}>
                  {([
                    { key: 'warn', label: i18n.t('restaurant_service_settings.avertir_sans_bloquer', { defaultValue: "Avertir sans bloquer" }) },
                    { key: 'block', label: i18n.t('restaurant_service_settings.bloquer_la_vente', { defaultValue: "Bloquer la vente" }) },
                  ] as Array<{ key: StockoutBehavior; label: string }>).map((opt) => (
                    <TouchableOpacity
                      key={opt.key}
                      style={chip(form.stockout_behavior === opt.key)}
                      onPress={() => updateField('stockout_behavior', opt.key)}
                    >
                      <Text style={chipText(form.stockout_behavior === opt.key)}>{opt.label}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>

              {!isBakery && form.restaurant_service_mode !== 'counter' && (
                <View style={styles.block}>
                  <Text style={[styles.label, { color: colors.text }]}>{i18n.t('restaurant_service_settings.apres_lencaissement_dune_table', { defaultValue: "Après l’encaissement d’une table" }) }</Text>
                  <View style={styles.rowWrap}>
                    {([
                      { key: 'free', label: 'Libre tout de suite' },
                      { key: 'cleaning', label: i18n.t('restaurant_service_settings.passer_en_a_nettoyer', { defaultValue: "Passer en « À nettoyer »" }) },
                    ] as Array<{ key: TableStatusAfterPay; label: string }>).map((opt) => (
                      <TouchableOpacity
                        key={opt.key}
                        style={chip(form.table_status_after_pay === opt.key)}
                        onPress={() => updateField('table_status_after_pay', opt.key)}
                      >
                        <Text style={chipText(form.table_status_after_pay === opt.key)}>{opt.label}</Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                </View>
              )}

              {/* NIVEAU 2 : SÉCURITÉ & AVANCÉ */}
              <TouchableOpacity
                onPress={() => setShowAdvanced((v) => !v)}
                style={[styles.advancedToggle, { borderColor: colors.divider, backgroundColor: colors.card }]}
              >
                <Text style={[styles.sectionHeader, { color: colors.text, marginBottom: 0 }]}>
                  Sécurité et réglages avancés
                </Text>
                <Ionicons name={showAdvanced ? 'chevron-up' : 'chevron-down'} size={20} color={colors.textMuted} />
              </TouchableOpacity>

              {showAdvanced && (
                <View style={{ gap: Spacing.md }}>
                  {!isBakery && (
                    <View style={styles.block}>
                      <Text style={[styles.label, { color: colors.text }]}>
                        Postes de préparation (séparés par une virgule)
                      </Text>
                      <TextInput
                        style={[styles.textInput, { color: colors.text, borderColor: colors.divider, backgroundColor: colors.inputBg }]}
                        value={stationsText}
                        onChangeText={setStationsText}
                        placeholder="Chaud, Froid, Bar, Grillade"
                        placeholderTextColor={colors.textMuted}
                      />
                    </View>
                  )}

                  {!isBakery && (
                    <View style={styles.block}>
                      <Text style={[styles.label, { color: colors.text }]}>{i18n.t('restaurant_service_settings.frais_de_service_par_defaut', { defaultValue: "Frais de service par défaut (%)" }) }</Text>
                      <View style={styles.rowWrap}>
                        {[0, 5, 10, 15].map((pct) => (
                          <TouchableOpacity
                            key={pct}
                            style={chip(form.default_service_charge_percent === pct)}
                            onPress={() => updateField('default_service_charge_percent', pct)}
                          >
                            <Text style={chipText(form.default_service_charge_percent === pct)}>{pct}%</Text>
                          </TouchableOpacity>
                        ))}
                      </View>
                    </View>
                  )}

                  <View style={styles.switchRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.label, { color: colors.text }]}>{i18n.t('restaurant_service_settings.numero_dappel_client_01_02', { defaultValue: "Numéro d’appel client (#01, #02…)" }) }</Text>
                      <Text style={[styles.hint, { color: colors.textMuted }]}>{i18n.t('restaurant_service_settings.remis_a_zero_chaque_matin', { defaultValue: "Remis à zéro chaque matin" }) }</Text>
                    </View>
                    <Switch
                      value={form.enable_call_number}
                      onValueChange={(v) => updateField('enable_call_number', v)}
                    />
                  </View>

                  {!isBakery && (
                    <View style={styles.switchRow}>
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.label, { color: colors.text }]}>{i18n.t('restaurant_service_settings.alerte_nouveau_ticket_en_cuisine', { defaultValue: "Alerte nouveau ticket en cuisine" }) }</Text>
                        <Text style={[styles.hint, { color: colors.textMuted }]}>{i18n.t('restaurant_service_settings.vibration_sur_mobile_son_sur_web_a_chaque_nouveau_ticket', { defaultValue: "Vibration sur mobile, son sur web, à chaque nouveau ticket" }) }</Text>
                      </View>
                      <Switch
                        value={form.kitchen_sound_alert}
                        onValueChange={(v) => updateField('kitchen_sound_alert', v)}
                      />
                    </View>
                  )}

                  <View style={styles.switchRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.label, { color: colors.text }]}>{i18n.t('restaurant_service_settings.activer_les_pourboires_en_caisse', { defaultValue: "Activer les pourboires en caisse" }) }</Text>
                    </View>
                    <Switch value={form.enable_tips} onValueChange={(v) => updateField('enable_tips', v)} />
                  </View>

                  <View style={styles.switchRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.label, { color: colors.text }]}>{i18n.t('restaurant_service_settings.client_obligatoire_en_livraison', { defaultValue: "Client obligatoire en livraison" }) }</Text>
                      <Text style={[styles.hint, { color: colors.textMuted }]}>
                        Demande d’associer un client avant d’encaisser une livraison
                      </Text>
                    </View>
                    <Switch
                      value={form.require_delivery_customer}
                      onValueChange={(v) => updateField('require_delivery_customer', v)}
                    />
                  </View>

                  {!isBakery && form.restaurant_service_mode !== 'counter' && (
                    <View style={styles.switchRow}>
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.label, { color: colors.text }]}>{i18n.t('restaurant_service_settings.nombre_de_couverts_obligatoire', { defaultValue: "Nombre de couverts obligatoire" }) }</Text>
                      </View>
                      <Switch
                        value={form.require_covers}
                        onValueChange={(v) => updateField('require_covers', v)}
                      />
                    </View>
                  )}

                  <View style={styles.switchRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.label, { color: colors.text }]}>
                        PIN gérant pour annuler un plat envoyé en cuisine
                      </Text>
                      <Text style={[styles.hint, { color: colors.textMuted }]}>
                        Empêche un serveur de supprimer seul une ligne déjà partie en préparation
                      </Text>
                    </View>
                    <Switch
                      value={form.require_manager_pin_for_void}
                      onValueChange={(v) => updateField('require_manager_pin_for_void', v)}
                    />
                  </View>

                  <View style={styles.switchRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.label, { color: colors.text }]}>
                        PIN gérant pour accorder une remise
                      </Text>
                    </View>
                    <Switch
                      value={form.require_manager_pin_for_discount}
                      onValueChange={(v) => updateField('require_manager_pin_for_discount', v)}
                    />
                  </View>

                  <View style={styles.switchRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.label, { color: colors.text }]}>
                        Clôture de caisse à l’aveugle (Z)
                      </Text>
                      <Text style={[styles.hint, { color: colors.textMuted }]}>
                        Masque le montant attendu en tiroir avant la saisie des espèces comptées
                      </Text>
                    </View>
                    <Switch
                      value={form.blind_cash_close}
                      onValueChange={(v) => updateField('blind_cash_close', v)}
                    />
                  </View>


                </View>
              )}
            </ScrollView>
          )}

          <View style={styles.footer}>
            <TouchableOpacity
              onPress={onClose}
              style={[styles.footerBtn, { backgroundColor: colors.divider }]}
              disabled={saving}
            >
              <Text style={{ color: colors.text, fontWeight: '700' }}>{i18n.t('common.cancel', { defaultValue: "Annuler" }) }</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={handleSave}
              style={[styles.footerBtn, { backgroundColor: colors.primary, flex: 1.5, opacity: saving || loading || loadError ? 0.5 : 1 }]}
              disabled={saving || loading || !!loadError}
            >
              {saving ? (
                <ActivityIndicator color="#fff" size="small" />
              ) : (
                <Text style={{ color: '#fff', fontWeight: '800' }}>{i18n.t('customer_accounts.save_settings', { defaultValue: "Enregistrer les réglages" }) }</Text>
              )}
            </TouchableOpacity>
          </View>
        </LinearGradient>
      </KeyboardOverlay>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'flex-end' },
  sheet: { height: '88%', maxHeight: '92%', borderTopLeftRadius: 24, borderTopRightRadius: 24, overflow: 'hidden' },
  header: { flexDirection: 'row', alignItems: 'center', padding: Spacing.lg, borderBottomWidth: 1, borderBottomColor: 'rgba(255,255,255,0.08)' },
  title: { fontSize: FontSize.lg, fontWeight: '800' },
  subtitle: { fontSize: FontSize.xs, marginTop: 2 },
  closeBtn: { padding: 6 },
  body: { padding: Spacing.lg, gap: Spacing.md },
  sectionHeader: { fontSize: FontSize.sm, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.5 },
  block: { gap: 6 },
  label: { fontSize: FontSize.sm, fontWeight: '700' },
  hint: { fontSize: FontSize.xs },
  rowWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  numInput: { borderWidth: 1, borderRadius: BorderRadius.md, paddingHorizontal: 12, paddingVertical: 8, minWidth: 85, fontSize: FontSize.sm, fontWeight: '700' },
  textInput: { borderWidth: 1, borderRadius: BorderRadius.md, paddingHorizontal: 12, paddingVertical: 10, fontSize: FontSize.sm },
  advancedToggle: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: Spacing.md, borderRadius: BorderRadius.md, borderWidth: 1 },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  footer: { flexDirection: 'row', gap: Spacing.sm, padding: Spacing.lg, borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.08)' },
  footerBtn: { flex: 1, paddingVertical: 13, borderRadius: BorderRadius.md, alignItems: 'center', justifyContent: 'center' },
});
