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
import { RestaurantServiceMode, restaurantOrders, userFeatures } from '../../services/api';
import { getRestaurantServiceMode } from '../../utils/business';
import { hasPlatformModule } from '../../utils/access';
import { getKitchenUrgencyMinutes } from '../../../shared/restaurant';
import { BorderRadius, FontSize, Spacing } from '../../constants/theme';
import StaffPinSwitchModal from '../../components/StaffPinSwitchModal';
import RestaurantServiceSettingsModal from '../../components/RestaurantServiceSettingsModal';

type Shortcut = {
  label: string;
  description: string;
  icon: keyof typeof Ionicons.glyphMap;
  route: '/' | '/pos' | '/products' | '/tables' | '/reservations' | '/kitchen' | '/accounting' | '/crm' | '/alerts' | '/suppliers' | '/users' | '/subscription' | '/settings';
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

  const isCounterOnly = serviceMode === 'counter';
  const isFastFood = sector === 'fast_food';
  const isTraiteur = sector === 'traiteur';

  const canPos = hasPermission('pos', 'read');
  const canStock = hasPermission('stock', 'read');
  const canKitchen = hasPermission('kitchen', 'read');
  const canCrm = hasPermission('crm', 'read');
  const canAccounting = hasPermission('accounting', 'read');
  const canSuppliers = hasPlatformModule(user, 'suppliers') && hasPermission('suppliers', 'read');

  const shortcuts: Shortcut[] = [
    ...(canPos ? [{
      label: t('tabs.pos', 'Caisse'),
      description: isTraiteur
        ? 'Enregistrer commandes événementielles, livraisons et acomptes.'
        : isCounterOnly
          ? 'Encaisser au comptoir et envoyer automatiquement le ticket #XX en cuisine.'
          : t('restaurant.hub.pos_desc', 'Prendre une commande et envoyer en cuisine.'),
      icon: 'calculator-outline' as const,
      route: '/pos' as const,
    }] : []),
    ...(canStock ? [{
      label: isTraiteur ? 'Catalogue & Fiches' : 'Carte & Ingrédients',
      description: isTraiteur
        ? 'Fiches techniques, coûts matières et formules buffets.'
        : 'Gérer vos plats, formules, suppléments, recettes et prix.',
      icon: 'restaurant-outline' as const,
      route: '/products' as const,
    }] : []),
    ...(!isCounterOnly && canPos ? [
      {
        label: 'Salle & Tables',
        description: t('restaurant.hub.tables_desc', 'Ouvrir les commandes en salle et transférer les tables.'),
        icon: 'grid-outline' as const,
        route: '/tables' as const,
      },
      ...(!isTraiteur ? [{
        label: t('tabs.reservations', 'Réservations'),
        description: t('restaurant.hub.reservations_desc', 'Suivre les réservations du jour et confirmer les arrivées.'),
        icon: 'calendar-outline' as const,
        route: '/reservations' as const,
      }] : []),
    ] : []),
    ...(canKitchen ? [{
      label: isTraiteur ? 'Atelier / Préparation' : t('tabs.kitchen', 'Cuisine'),
      description: isTraiteur
        ? 'Suivre les lots en préparation (alerte 30 min) et les livraisons à remettre.'
        : isCounterOnly
          ? 'Suivre les préparations, numéros d’appel #XX et remises au comptoir.'
          : t('restaurant.hub.kitchen_desc', 'Consulter les tickets en attente côté cuisine.'),
      icon: 'flame-outline' as const,
      route: '/kitchen' as const,
    }] : []),
    ...(canCrm ? [{
      label: 'Clients & Ardoises',
      description: 'Suivre vos habitués, ardoises, acomptes et fidélité.',
      icon: 'people-outline' as const,
      route: '/crm' as const,
    }] : []),
    ...(canStock ? [{
      label: 'Alertes Ingrédients',
      description: 'Surveiller les ruptures d’ingrédients, boissons ou emballages.',
      icon: 'warning-outline' as const,
      route: '/alerts' as const,
    }] : []),
    ...(canSuppliers ? [{
      label: 'Fournisseurs',
      description: 'Gérer vos fournisseurs d’ingrédients et commandes de réapprovisionnement.',
      icon: 'car-outline' as const,
      route: '/suppliers' as const,
    }] : []),
    ...(canAccounting ? [{
      label: t('tabs.accounting', 'Comptabilité'),
      description: t('restaurant.hub.accounting_desc', 'Suivre les ventes et la performance financière.'),
      icon: 'bar-chart-outline' as const,
      route: '/accounting' as const,
    }] : []),
    ...(hasPermission('staff', 'read') ? [{
      label: 'Équipe & Codes PIN',
      description: 'Créer des serveurs, caissiers ou cuisiniers et gérer leurs PIN.',
      icon: 'id-card-outline' as const,
      route: '/users' as const,
    }] : []),
    {
      label: 'Abonnement',
      description: 'Consulter votre formule restaurant, limites et facturation.',
      icon: 'card-outline' as const,
      route: '/subscription' as const,
    },
    {
      label: 'Paramètres & Établissement',
      description: 'Imprimantes, compte, sécurité et préférences générales.',
      icon: 'settings-outline' as const,
      route: '/settings' as const,
    },
  ];

  return (
    <LinearGradient colors={[colors.bgDark, colors.bgMid, colors.bgLight]} style={styles.gradient}>
      <ScrollView ref={scrollRef} contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + Spacing.xl }]}>
        {/* Live KPIs du service en cours */}
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <View style={[glassStyle, { flex: 1, padding: 10, borderRadius: BorderRadius.md }]}>
              <Text style={{ color: colors.textMuted, fontSize: 10, fontWeight: '700' }}>CA DU JOUR</Text>
              <Text style={{ color: colors.success, fontSize: 15, fontWeight: '900', marginTop: 2 }}>
                {liveStats ? `${Math.round(liveStats.today_revenue || 0).toLocaleString('fr-FR')} F` : '—'}
              </Text>
            </View>
            <View style={[glassStyle, { flex: 1, padding: 10, borderRadius: BorderRadius.md }]}>
              <Text style={{ color: colors.textMuted, fontSize: 10, fontWeight: '700' }}>FOOD COST</Text>
              <Text style={{ color: (liveStats?.food_cost_percent || 0) > 40 ? colors.danger : colors.primary, fontSize: 15, fontWeight: '900', marginTop: 2 }}>
                {liveStats ? `${Number(liveStats.food_cost_percent || 0).toFixed(1)} %` : '—'}
              </Text>
            </View>
            <View style={[glassStyle, { flex: 1, padding: 10, borderRadius: BorderRadius.md }]}>
              <Text style={{ color: colors.textMuted, fontSize: 10, fontWeight: '700' }}>EN CUISINE</Text>
              <Text style={{ color: colors.warning, fontSize: 15, fontWeight: '900', marginTop: 2 }}>
                {liveStats ? `${liveStats.kitchen_pending || 0} ticket${(liveStats.kitchen_pending || 0) > 1 ? 's' : ''}` : '—'}
              </Text>
            </View>
          </View>
          {statsError && (
            <TouchableOpacity
              onPress={loadFeatures}
              style={{ padding: 8, borderRadius: BorderRadius.sm, backgroundColor: colors.warning + '18', borderWidth: 1, borderColor: colors.warning + '40' }}
            >
              <Text style={{ color: colors.warning, fontSize: 11, fontWeight: '700', textAlign: 'center' }}>
                Chiffres du jour non actualisés — Touchez pour réessayer
              </Text>
            </TouchableOpacity>
          )}
          <View style={styles.hero}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
            <Text style={[styles.title, { flex: 1 }]}>{t('restaurant.hub.title', 'Pilotage service & cuisine')}</Text>
            {((user?.effective_plan || user?.plan || 'starter').toLowerCase() !== 'starter') && (user?.role === 'staff' || hasStaffOperators) && (
              <TouchableOpacity
                onPress={() => setShowPinModal(true)}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 5,
                  paddingHorizontal: 10,
                  paddingVertical: 6,
                  borderRadius: BorderRadius.full,
                  borderWidth: 1,
                  borderColor: colors.primary + '50',
                  backgroundColor: colors.primary + '18',
                }}
              >
                <Ionicons name="keypad-outline" size={14} color={colors.primary} />
                <Text style={{ color: colors.primary, fontSize: 12, fontWeight: '700' }}>
                  {user?.name?.split(' ')[0] || 'PIN'}
                </Text>
              </TouchableOpacity>
            )}
          </View>
          {isOrgAdmin ? (
            <>
              <Text style={styles.subtitle}>
                {t('restaurant.hub.subtitle', 'Adaptez Stockman à votre mode de service (salle, fast-food / comptoir ou hybride).')}
              </Text>

              <View style={styles.modesWrap}>
                {SERVICE_MODES.map((m) => {
                  const active = serviceMode === m.id;
                  return (
                    <TouchableOpacity
                      key={m.id}
                      onPress={() => switchServiceMode(m.id)}
                      disabled={savingMode}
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

              <TouchableOpacity
                onPress={() => setShowServiceSettingsModal(true)}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 8,
                  marginTop: 6,
                  paddingVertical: 10,
                  paddingHorizontal: 14,
                  borderRadius: BorderRadius.md,
                  borderWidth: 1,
                  borderColor: colors.primary + '50',
                  backgroundColor: colors.primary + '14',
                }}
              >
                <Ionicons name="options-outline" size={16} color={colors.primary} />
                <Text style={{ color: colors.primary, fontSize: FontSize.xs, fontWeight: '800' }}>
                  Réglages du service (paiement, emballage, cuisine, sécurité)
                </Text>
              </TouchableOpacity>
            </>
          ) : (
            <Text style={styles.subtitle}>
              Accédez aux écrans autorisés pour votre poste.
            </Text>
          )}
        </View>

        {/* Icônes retirées de l'en-tête restaurant : reléguées ici, avec libellés. */}
        <View style={styles.grid}>
          {[
            { label: 'Assistant IA', description: 'Poser une question sur votre établissement.', icon: 'sparkles-outline' as const, action: () => DeviceEventEmitter.emit('header:open-ai') },
            { label: 'Aide', description: 'Centre d’aide et réponses fréquentes.', icon: 'book-outline' as const, action: () => DeviceEventEmitter.emit('header:open-help') },
            { label: 'Guide de l’écran', description: 'Revoir le guide de l’écran Gestion.', icon: 'help-circle-outline' as const, action: () => DeviceEventEmitter.emit('header:open-guide') },
            { label: 'Stockman Academy', description: 'Formations pour vous et votre équipe.', icon: 'school-outline' as const, action: () => DeviceEventEmitter.emit('header:open-academy') },
            { label: isDark ? 'Thème clair' : 'Thème sombre', description: 'Basculer l’apparence de l’application.', icon: (isDark ? 'sunny-outline' : 'moon-outline') as const, action: () => void setTheme(isDark ? 'light' : 'dark') },
          ].map((item) => (
            <TouchableOpacity key={item.label} style={styles.card} onPress={item.action}>
              <View style={styles.iconWrap}>
                <Ionicons name={item.icon} size={22} color={colors.primary} />
              </View>
              <Text style={styles.cardTitle}>{item.label}</Text>
              <Text style={styles.cardText}>{item.description}</Text>
            </TouchableOpacity>
          ))}
        </View>

        <View style={styles.grid}>
          {shortcuts.map((item) => (
            <TouchableOpacity key={item.route} style={styles.card} onPress={() => router.push(item.route as any)}>
              <View style={styles.iconWrap}>
                <Ionicons name={item.icon} size={22} color={colors.primary} />
              </View>
              <Text style={styles.cardTitle}>{item.label}</Text>
              <Text style={styles.cardText}>{item.description}</Text>
            </TouchableOpacity>
          ))}
        </View>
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
    hero: {
      ...glassStyle,
      padding: Spacing.lg,
      borderRadius: BorderRadius.xl,
      gap: Spacing.sm,
    },
    title: {
      color: colors.text,
      fontSize: FontSize.xl,
      fontWeight: '800',
    },
    subtitle: {
      color: colors.textSecondary,
      fontSize: FontSize.sm,
      lineHeight: 20,
    },
    modesWrap: { gap: 8, marginTop: 4 },
    modeChip: {
      padding: Spacing.sm,
      borderRadius: BorderRadius.md,
      borderWidth: 1,
      borderColor: colors.divider,
      backgroundColor: colors.glass,
    },
    modeChipTitle: { color: colors.text, fontSize: FontSize.sm, fontWeight: '700' },
    modeChipHint: { color: colors.textMuted, fontSize: FontSize.xs, marginTop: 2 },
    grid: { gap: Spacing.md },
    card: {
      ...glassStyle,
      padding: Spacing.lg,
      borderRadius: BorderRadius.lg,
      gap: Spacing.sm,
    },
    iconWrap: {
      width: 44,
      height: 44,
      borderRadius: 22,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.primary + '18',
    },
    cardTitle: {
      color: colors.text,
      fontSize: FontSize.md,
      fontWeight: '700',
    },
    cardText: {
      color: colors.textSecondary,
      fontSize: FontSize.sm,
      lineHeight: 20,
    },
  });
