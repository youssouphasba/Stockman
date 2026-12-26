import React, { useCallback, useRef, useState } from 'react';
import { useScrollToTop } from '@react-navigation/native';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, Alert, DeviceEventEmitter } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../../contexts/ThemeContext';
import { useAuth } from '../../contexts/AuthContext';
import { formatCurrency } from '../../utils/format';
import { RestaurantServiceMode, restaurantOrders, userFeatures } from '../../services/api';
import { getRestaurantServiceMode } from '../../utils/business';
import { hasPlatformModule } from '../../utils/access';
import { BorderRadius, FontSize, Spacing } from '../../constants/theme';
import StaffPinSwitchModal from '../../components/StaffPinSwitchModal';
import RestaurantServiceSettingsModal from '../../components/RestaurantServiceSettingsModal';

// Onglet Gestion : pilotage uniquement. Le service (Salle, Résas, Cuisine,
// Caisse/Comptoir, et Carte/Compta selon le mode) vit dans la barre du bas :
// aucun raccourci ne le répète ici. Les réglages et paramètres sont regroupés
// sous « Établissement », en une seule entrée claire par sujet.
type Row = {
  label: string;
  description: string;
  icon: keyof typeof Ionicons.glyphMap;
  onPress: () => void;
};

const SERVICE_MODES: { id: RestaurantServiceMode; label: string; hint: string }[] = [
  { id: 'table', label: 'Service à table', hint: 'Tables, commandes ouvertes et addition à la fin' },
  { id: 'counter', label: 'Fast-food · Comptoir', hint: 'Encaissement direct, numéro #XX et envoi cuisine auto' },
  { id: 'hybrid', label: 'Hybride', hint: 'Comptoir + quelques tables en salle' },
];

export default function RestaurantHubScreen() {
  const { t } = useTranslation();
  const { colors, glassStyle, isDark, setTheme } = useTheme();
  const { user, isOrgAdmin, hasPermission } = useAuth();
  const insets = useSafeAreaInsets();
  const scrollRef = useRef<ScrollView>(null);
  useScrollToTop(scrollRef);
  const router = useRouter();
  const styles = getStyles(colors, glassStyle);
  const [serviceMode, setServiceMode] = useState<RestaurantServiceMode>('table');
  const [sector, setSector] = useState<string>('restaurant');
  const [foodProfile, setFoodProfile] = useState<string | null>(null);
  const [restaurantSettings, setRestaurantSettings] = useState<any>(null);
  const [savingMode, setSavingMode] = useState(false);
  const [showPinModal, setShowPinModal] = useState(false);
  const [showServiceSettingsModal, setShowServiceSettingsModal] = useState(false);
  const [hasStaffOperators, setHasStaffOperators] = useState(false);
  const [liveStats, setLiveStats] = useState<any | null>(null);
  const [statsError, setStatsError] = useState(false);

  const loadFeatures = useCallback(() => {
    userFeatures.get()
      .then((f) => {
        setServiceMode(getRestaurantServiceMode(f));
        if (f?.sector) setSector(f.sector);
        setFoodProfile(f?.food_profile ?? null);
        setRestaurantSettings(f?.restaurant_settings ?? null);
        if (typeof f?.has_staff_operators === 'boolean') setHasStaffOperators(f.has_staff_operators);
      })
      .catch(() => {});
    restaurantOrders.stats('today')
      .then((s) => { setLiveStats(s); setStatsError(false); })
      .catch(() => { setStatsError(true); });
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadFeatures();
    }, [loadFeatures])
  );

  const switchServiceMode = (mode: RestaurantServiceMode) => {
    if (savingMode || mode === serviceMode) return;
    const modeLabel = SERVICE_MODES.find((m) => m.id === mode)?.label || mode;
    Alert.alert(
      'Changer de mode de service ?',
      `Passer l’établissement en « ${modeLabel} » ? Vos délais cuisine et autres réglages seront conservés.`,
      [
        { text: 'Annuler', style: 'cancel' },
        {
          text: 'Confirmer',
          onPress: async () => {
            try {
              setSavingMode(true);
              const updated = await userFeatures.updateRestaurantSettings({
                restaurant_service_mode: mode,
              });
              const nextMode = getRestaurantServiceMode(updated);
              setServiceMode(nextMode);
              DeviceEventEmitter.emit('restaurant:service-mode-changed', nextMode);
              if (updated?.restaurant_settings) setRestaurantSettings(updated.restaurant_settings);
            } catch (error: any) {
              Alert.alert(t('common.error', 'Erreur'), error?.message || 'Impossible de modifier le mode de service.');
            } finally {
              setSavingMode(false);
            }
          },
        },
      ],
    );
  };

  const isTraiteur = sector === 'traiteur';
  const canStock = hasPermission('stock', 'read');
  const canCrm = hasPermission('crm', 'read');
  const canAccounting = hasPermission('accounting', 'read');
  const canSuppliers = hasPlatformModule(user, 'suppliers') && hasPermission('suppliers', 'read');
  const canStaff = hasPermission('staff', 'read');
  const showOperatorSwitch = user?.role === 'staff' || hasStaffOperators;

  // Pilotage : ce qui n'est pas déjà un onglet du bas. La Carte n'apparaît ici
  // qu'en mode table, seul mode où elle n'a pas son onglet ; en comptoir et
  // hybride, son accès direct est l'onglet Carte du bas.
  const pilotageRows: Row[] = [
    ...(canAccounting ? [{
      label: 'Clôture du service (Z)',
      description: 'Compter la caisse, clôturer la journée, historique et comptabilité.',
      icon: 'lock-closed-outline' as const,
      onPress: () => router.push('/accounting' as any),
    }] : []),
    ...(canStock && serviceMode === 'table' ? [{
      label: isTraiteur ? 'Catalogue & Fiches' : 'Carte & Ingrédients',
      description: isTraiteur
        ? 'Fiches techniques, coûts matières et formules buffets.'
        : 'Plats, formules, suppléments, recettes, prix et 86.',
      icon: 'restaurant-outline' as const,
      onPress: () => router.push('/products' as any),
    }] : []),
    ...(canCrm ? [{
      label: 'Clients & Ardoises',
      description: 'Habitués, ardoises, acomptes et fidélité.',
      icon: 'people-outline' as const,
      onPress: () => router.push('/crm' as any),
    }] : []),
    ...(canStock ? [{
      label: 'Alertes ingrédients',
      description: 'Ruptures d’ingrédients, boissons ou emballages.',
      icon: 'warning-outline' as const,
      onPress: () => router.push('/alerts' as any),
    }] : []),
    ...(canSuppliers ? [{
      label: 'Fournisseurs',
      description: 'Fournisseurs d’ingrédients et réapprovisionnement.',
      icon: 'car-outline' as const,
      onPress: () => router.push('/suppliers' as any),
    }] : []),
  ];

  const equipeRows: Row[] = [
    ...(canStaff ? [{
      label: 'Équipe & codes PIN',
      description: 'Serveurs, caissiers, cuisiniers : prénom, rôle et PIN.',
      icon: 'id-card-outline' as const,
      onPress: () => router.push('/users' as any),
    }] : []),
    ...(showOperatorSwitch ? [{
      label: 'Changer d’opérateur',
      description: `Opérateur actif : ${user?.name?.split(' ')[0] || '—'}. Bascule par code PIN.`,
      icon: 'keypad-outline' as const,
      onPress: () => setShowPinModal(true),
    }] : []),
  ];

  // Réglages et paramètres regroupés : une entrée par sujet, rien d'éparpillé.
  const etablissementRows: Row[] = [
    ...(isOrgAdmin ? [{
      label: 'Réglages du service',
      description: 'Mode de service, paiement, emballage, délais cuisine, sécurité.',
      icon: 'options-outline' as const,
      onPress: () => setShowServiceSettingsModal(true),
    }] : []),
    {
      label: 'Paramètres de l’établissement',
      description: 'Compte, imprimantes, sécurité et préférences générales.',
      icon: 'settings-outline' as const,
      onPress: () => router.push('/settings' as any),
    },
    {
      label: 'Abonnement',
      description: 'Formule restaurant, limites et facturation.',
      icon: 'card-outline' as const,
      onPress: () => router.push('/subscription' as any),
    },
  ];

  const aideRows: Row[] = [
    { label: 'Assistant IA', description: 'Poser une question sur votre établissement.', icon: 'sparkles-outline', onPress: () => DeviceEventEmitter.emit('header:open-ai') },
    { label: 'Aide', description: 'Centre d’aide et réponses fréquentes.', icon: 'book-outline', onPress: () => DeviceEventEmitter.emit('header:open-help') },
    { label: 'Guide de l’écran', description: 'Revoir le guide de l’écran Gestion.', icon: 'help-circle-outline', onPress: () => DeviceEventEmitter.emit('header:open-guide') },
    { label: 'Stockman Academy', description: 'Formations pour vous et votre équipe.', icon: 'school-outline', onPress: () => DeviceEventEmitter.emit('header:open-academy') },
    { label: isDark ? 'Thème clair' : 'Thème sombre', description: 'Basculer l’apparence de l’application.', icon: isDark ? 'sunny-outline' : 'moon-outline', onPress: () => void setTheme(isDark ? 'light' : 'dark') },
  ];

  const money = (value: any) => formatCurrency(Number(value) || 0, user?.currency || 'XOF');
  const kpis = [
    { label: 'CA DU JOUR', value: liveStats ? money(liveStats.today_revenue) : '—', color: colors.success },
    { label: 'COUVERTS', value: liveStats ? String(liveStats.today_covers || 0) : '—', color: colors.text },
    { label: 'TICKET / COUVERT', value: liveStats ? money(liveStats.avg_per_cover || liveStats.avg_ticket) : '—', color: colors.text },
    {
      label: 'FOOD COST',
      value: liveStats ? `${Number(liveStats.food_cost_percent || 0).toFixed(1)} %` : '—',
      color: (liveStats?.food_cost_percent || 0) > 40 ? colors.danger : colors.primary,
    },
  ];
  const topDishes: any[] = Array.isArray(liveStats?.top_dishes) ? liveStats.top_dishes.slice(0, 3) : [];

  const renderSection = (title: string, rows: Row[]) => {
    if (!rows.length) return null;
    return (
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>{title}</Text>
        <View style={styles.list}>
          {rows.map((row, index) => (
            <TouchableOpacity
              key={row.label}
              style={[styles.row, index > 0 && styles.rowBorder]}
              onPress={row.onPress}
              accessibilityRole="button"
              accessibilityLabel={row.label}
            >
              <View style={styles.iconWrap}>
                <Ionicons name={row.icon} size={20} color={colors.primary} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.rowTitle}>{row.label}</Text>
                <Text style={styles.rowText}>{row.description}</Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
            </TouchableOpacity>
          ))}
        </View>
      </View>
    );
  };

  return (
    <LinearGradient colors={[colors.bgDark, colors.bgMid, colors.bgLight]} style={styles.gradient}>
      <ScrollView ref={scrollRef} contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + Spacing.xl }]}>
        {/* Chiffres du jour : le pilotage d'abord, sans raccourci de service. */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Aujourd’hui</Text>
          <View style={styles.kpiGrid}>
            {kpis.map((kpi) => (
              <View key={kpi.label} style={styles.kpiCard}>
                <Text style={styles.kpiLabel}>{kpi.label}</Text>
                <Text style={[styles.kpiValue, { color: kpi.color }]}>{kpi.value}</Text>
              </View>
            ))}
          </View>
          {topDishes.length > 0 && (
            <View style={styles.list}>
              <View style={styles.row}>
                <View style={styles.iconWrap}>
                  <Ionicons name="trending-up-outline" size={20} color={colors.primary} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.rowTitle}>Plats du jour</Text>
                  <Text style={styles.rowText}>
                    {topDishes.map((dish) => `${dish.name} × ${dish.qty}`).join(' · ')}
                  </Text>
                </View>
              </View>
            </View>
          )}
          {statsError && (
            <TouchableOpacity onPress={loadFeatures} style={styles.statsError} accessibilityRole="button">
              <Text style={styles.statsErrorText}>
                Chiffres du jour non actualisés — Touchez pour réessayer
              </Text>
            </TouchableOpacity>
          )}
        </View>

        {renderSection('Pilotage', pilotageRows)}
        {renderSection('Équipe', equipeRows)}

        {/* Établissement : mode de service et tous les réglages, regroupés. */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Établissement</Text>
          {isOrgAdmin ? (
            <View style={styles.list}>
              <View style={styles.modeBlock}>
                <Text style={styles.rowTitle}>Mode de service</Text>
                <View style={styles.modesWrap}>
                  {SERVICE_MODES.map((m) => {
                    const active = serviceMode === m.id;
                    return (
                      <TouchableOpacity
                        key={m.id}
                        onPress={() => switchServiceMode(m.id)}
                        disabled={savingMode}
                        accessibilityRole="button"
                        accessibilityLabel={m.label}
                        style={[
                          styles.modeChip,
                          active && { backgroundColor: colors.primary + '22', borderColor: colors.primary },
                        ]}
                      >
                        <Text style={[styles.modeChipTitle, active && { color: colors.primary }]}>{m.label}</Text>
                        <Text style={styles.modeChipHint}>{m.hint}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>
            </View>
          ) : (
            <View style={styles.list}>
              <View style={styles.row}>
                <View style={styles.iconWrap}>
                  <Ionicons name="restaurant-outline" size={20} color={colors.primary} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.rowTitle}>Mode de service</Text>
                  <Text style={styles.rowText}>
                    {SERVICE_MODES.find((m) => m.id === serviceMode)?.label || serviceMode}
                  </Text>
                </View>
              </View>
            </View>
          )}
          <View style={[styles.list, { marginTop: Spacing.sm }]}>
            {etablissementRows.map((row, index) => (
              <TouchableOpacity
                key={row.label}
                style={[styles.row, index > 0 && styles.rowBorder]}
                onPress={row.onPress}
                accessibilityRole="button"
                accessibilityLabel={row.label}
              >
                <View style={styles.iconWrap}>
                  <Ionicons name={row.icon} size={20} color={colors.primary} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.rowTitle}>{row.label}</Text>
                  <Text style={styles.rowText}>{row.description}</Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
              </TouchableOpacity>
            ))}
          </View>
        </View>

        {renderSection('Aide', aideRows)}
      </ScrollView>
      <StaffPinSwitchModal
        visible={showPinModal}
        onClose={() => setShowPinModal(false)}
        onSwitched={(opName) => Alert.alert('Opérateur actif', `Connecté en tant que ${opName}.`)}
      />
      <RestaurantServiceSettingsModal
        visible={showServiceSettingsModal}
        onClose={() => setShowServiceSettingsModal(false)}
        sector={sector}
        foodProfile={foodProfile}
        initialSettings={restaurantSettings}
        onSaved={(saved) => {
          setRestaurantSettings(saved);
          setServiceMode(saved.restaurant_service_mode);
        }}
      />
    </LinearGradient>
  );
}

const getStyles = (colors: any, glassStyle: any) =>
  StyleSheet.create({
    gradient: { flex: 1 },
    content: { padding: Spacing.lg, gap: Spacing.lg },
    section: { gap: Spacing.sm },
    sectionTitle: {
      color: colors.textMuted,
      fontSize: FontSize.xs,
      fontWeight: '800',
      letterSpacing: 1,
      textTransform: 'uppercase',
    },
    kpiGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    kpiCard: {
      ...glassStyle,
      width: '48%',
      flexGrow: 1,
      padding: Spacing.md,
      borderRadius: BorderRadius.md,
    },
    kpiLabel: { color: colors.textMuted, fontSize: 10, fontWeight: '700' },
    kpiValue: { fontSize: 17, fontWeight: '900', marginTop: 2 },
    statsError: {
      padding: 8,
      borderRadius: BorderRadius.sm,
      backgroundColor: colors.warning + '18',
      borderWidth: 1,
      borderColor: colors.warning + '40',
    },
    statsErrorText: { color: colors.warning, fontSize: 11, fontWeight: '700', textAlign: 'center' },
    list: {
      ...glassStyle,
      borderRadius: BorderRadius.lg,
      overflow: 'hidden',
    },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.md,
      padding: Spacing.md,
    },
    rowBorder: {
      borderTopWidth: 1,
      borderTopColor: colors.divider,
    },
    iconWrap: {
      width: 40,
      height: 40,
      borderRadius: 20,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.primary + '18',
    },
    rowTitle: {
      color: colors.text,
      fontSize: FontSize.md,
      fontWeight: '700',
    },
    rowText: {
      color: colors.textSecondary,
      fontSize: FontSize.sm,
      lineHeight: 19,
      marginTop: 1,
    },
    modeBlock: { padding: Spacing.md, gap: Spacing.sm },
    modesWrap: { gap: 8 },
    modeChip: {
      padding: Spacing.sm,
      borderRadius: BorderRadius.md,
      borderWidth: 1,
      borderColor: colors.divider,
      backgroundColor: colors.glass,
    },
    modeChipTitle: { color: colors.text, fontSize: FontSize.sm, fontWeight: '700' },
    modeChipHint: { color: colors.textMuted, fontSize: FontSize.xs, marginTop: 2 },
  });
