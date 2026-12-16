import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, ActivityIndicator, Alert, Vibration } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useFocusEffect } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../contexts/ThemeContext';
import { kitchen, products as productsApi, userFeatures } from '../../services/api';
import { BorderRadius, FontSize, Spacing } from '../../constants/theme';
import OfflineSyncBanner from '../../components/OfflineSyncBanner';
import StaffPinSwitchModal from '../../components/StaffPinSwitchModal';
import { useAuth } from '../../contexts/AuthContext';
import { DEFAULT_KITCHEN_STATIONS, matchesKitchenStation, soldOutDishes } from '../../../shared/restaurant';

type KitchenItem = {
  item_idx?: number;
  product_id?: string;
  product_name?: string;
  quantity?: number;
  station?: string;
  item_notes?: string;
  selected_modifiers?: Array<{ group_name?: string; option_name?: string }>;
  combo_choices?: Array<{ label?: string; product_name?: string }>;
  ready?: boolean;
};

type KitchenTicket = {
  sale_id?: string;
  order_id?: string;
  daily_order_number?: number | null;
  service_type?: string;
  table_name?: string;
  covers?: number | null;
  notes?: string;
  kitchen_sent_at?: string;
  created_at?: string;
  items?: KitchenItem[];
  customer_name?: string;
  status?: string;
};

const STATIONS = [
  { key: '', label: 'Tout' },
  { key: 'entree', label: 'Entrées' },
  { key: 'plat', label: 'Plats' },
  { key: 'dessert', label: 'Desserts' },
  { key: 'boisson', label: 'Boissons' },
];

const SERVICE_TYPE_LABELS: Record<string, string> = {
  dine_in: 'Sur place',
  takeaway: 'À emporter',
  delivery: 'Livraison',
};

function formatElapsed(since?: string, nowMs: number = Date.now()): string {
  if (!since) return '00:00';
  const diffSec = Math.max(0, Math.floor((nowMs - new Date(since).getTime()) / 1000));
  const mins = Math.floor(diffSec / 60);
  const secs = diffSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export default function KitchenScreen() {
  const { t } = useTranslation();
  const { colors, glassStyle } = useTheme();
  const insets = useSafeAreaInsets();
  const styles = getStyles(colors, glassStyle);
  const [viewTab, setViewTab] = useState<'pending' | 'ready'>('pending');
  const [stationFilter, setStationFilter] = useState('');
  const [tickets, setTickets] = useState<KitchenTicket[]>([]);
  const [readyTickets, setReadyTickets] = useState<KitchenTicket[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [actionKey, setActionKey] = useState<string | null>(null);
  const [warningMinutes, setWarningMinutes] = useState(10);
  const [urgencyMinutes, setUrgencyMinutes] = useState(15);
  const [customStations, setCustomStations] = useState<string[]>([...DEFAULT_KITCHEN_STATIONS]);
  const [serviceMode, setServiceMode] = useState<'table' | 'counter' | 'hybrid'>('table');
  const [nowMs, setNowMs] = useState(() => Date.now());
  // Plats épuisés (86) : état visible avant le service, sans dépendre d'un ticket.
  const [soldOut, setSoldOut] = useState<Array<{ product_id: string; name: string }>>([]);
  const [soundAlert, setSoundAlert] = useState(true);
  const [hasStaffOperators, setHasStaffOperators] = useState(false);
  const [showPinModal, setShowPinModal] = useState(false);
  const { user } = useAuth();
  const knownTicketIdsRef = useRef<Set<string> | null>(null);
  const soundAlertRef = useRef(true);

  const load = useCallback(async (silent = false) => {
    try {
      if (!silent) setLoading(true);
      const [pendingData, readyData] = await Promise.all([
        kitchen.pending(),
        kitchen.ready(),
      ]);
      const nextTickets = Array.isArray(pendingData) ? pendingData : [];
      // Alerte nouveau ticket (réglage kitchen_sound_alert) : vibration mobile, son sur web.
      const nextIds = new Set(nextTickets.map((tk: any) => String(tk.sale_id || tk.order_id || '')));
      if (knownTicketIdsRef.current && soundAlertRef.current) {
        const hasNew = [...nextIds].some((id) => id && !knownTicketIdsRef.current!.has(id));
        if (hasNew) Vibration.vibrate([0, 250, 120, 250]);
      }
      knownTicketIdsRef.current = nextIds;
      setTickets(nextTickets);
      setReadyTickets(Array.isArray(readyData) ? readyData : []);
      try {
        const menu = await productsApi.list(undefined, 0, 200, true);
        const items = Array.isArray((menu as any)?.items) ? (menu as any).items : Array.isArray(menu) ? menu : [];
        setSoldOut(soldOutDishes(items).map((d: any) => ({ product_id: d.product_id, name: d.name })));
      } catch { /* la liste 86 ne doit pas masquer les tickets */ }
      setLoadError(false);
    } catch {
      setLoadError(true);
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    userFeatures.get()
      .then((f) => {
        const rs = f?.restaurant_settings;
        if (f?.restaurant_service_mode === 'counter' || f?.restaurant_service_mode === 'hybrid' || f?.restaurant_service_mode === 'table') {
          setServiceMode(f.restaurant_service_mode);
        }
        setHasStaffOperators(Boolean(f?.has_staff_operators));
        if (rs) {
          setSoundAlert(rs.kitchen_sound_alert !== false);
          soundAlertRef.current = rs.kitchen_sound_alert !== false;
          setWarningMinutes(rs.kitchen_warning_minutes);
          setUrgencyMinutes(rs.kitchen_urgency_minutes);
          setCustomStations(rs.kitchen_stations?.length ? rs.kitchen_stations : [...DEFAULT_KITCHEN_STATIONS]);
        } else if (typeof f?.kitchen_urgency_minutes === 'number') {
          setUrgencyMinutes(f.kitchen_urgency_minutes);
        } else if (f?.restaurant_service_mode === 'counter' || f?.sector === 'fast_food') {
          setUrgencyMinutes(7);
          setWarningMinutes(5);
        }
      })
      .catch(() => {});
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load(false);
      const refreshTimer = setInterval(() => void load(true), 5000);
      const clockTimer = setInterval(() => setNowMs(Date.now()), 1000);
      return () => {
        clearInterval(refreshTimer);
        clearInterval(clockTimer);
      };
    }, [load])
  );

  const handleReady = useCallback(async (saleId: string, itemIdx: number, nextReady: boolean = true) => {
    try {
      setActionKey(`${saleId}_${itemIdx}`);
      await kitchen.markItemReady(saleId, itemIdx, nextReady);
      await load(true);
    } catch (error: any) {
      Alert.alert(t('common.error'), error?.message || t('restaurant.kitchen_ready_error', 'Impossible de mettre à jour cet article.'));
    } finally {
      setActionKey(null);
    }
  }, [load, t]);

  const handleServe = useCallback(async (saleId: string) => {
    try {
      setActionKey(`serve_${saleId}`);
      await kitchen.serveOrder(saleId);
      await load(true);
    } catch (error: any) {
      Alert.alert(t('common.error'), error?.message || t('restaurant.kitchen_served_error', 'Impossible de marquer cette commande comme servie.'));
    } finally {
      setActionKey(null);
    }
  }, [load, t]);

  const handlePickup = useCallback(async (saleId: string) => {
    try {
      setActionKey(`pickup_${saleId}`);
      await kitchen.pickup(saleId);
      await load(true);
    } catch (error: any) {
      Alert.alert(t('common.error'), error?.message || 'Impossible de marquer la commande comme remise.');
    } finally {
      setActionKey(null);
    }
  }, [load, t]);

  const handleRecall = useCallback(async (saleId: string) => {
    try {
      setActionKey(`recall_${saleId}`);
      await kitchen.recall(saleId);
      setReadyTickets((prev) => prev.filter((tk) => tk.sale_id !== saleId));
      await load(false);
    } catch (err: any) {
      Alert.alert(t('common.error', 'Erreur'), err?.message || 'Impossible de rappeler la commande.');
    } finally {
      setActionKey(null);
    }
  }, [load, t]);

  const handleToggle86 = useCallback(async (productId: string, productName?: string) => {
    try {
      setActionKey(`86_${productId}`);
      const res = await kitchen.toggle86(productId);
      setSoldOut((prev) => res.is_sold_out
        ? [...prev.filter((d) => d.product_id !== productId), { product_id: productId, name: res.name || productName || 'Plat' }]
        : prev.filter((d) => d.product_id !== productId));
      Alert.alert(
        res.is_sold_out ? 'Plat épuisé (86)' : 'Plat remis disponible',
        res.is_sold_out
          ? `« ${res.name || productName || 'Ce plat'} » est maintenant bloqué en caisse.`
          : `« ${res.name || productName || 'Ce plat'} » est à nouveau commandable en caisse.`
      );
    } catch (err: any) {
      Alert.alert(t('common.error', 'Erreur'), err?.message || 'Impossible de modifier la disponibilité du plat.');
    } finally {
      setActionKey(null);
    }
  }, [t]);

  const filteredPendingTickets = stationFilter
    ? tickets
        .map((tk) => ({
          ...tk,
          items: (tk.items || []).filter((it) => matchesKitchenStation(it.station, it.product_name, stationFilter, customStations)),
        }))
        .filter((tk) => (tk.items || []).length > 0)
    : tickets;
  const displayedList = viewTab === 'pending' ? filteredPendingTickets : readyTickets;

  return (
    <LinearGradient colors={[colors.bgDark, colors.bgMid, colors.bgLight]} style={styles.gradient}>
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + Spacing.xl }]}>
        <View style={styles.header}>
          <View style={{ flex: 1 }}>
            <Text style={styles.title}>{t('tabs.kitchen', 'Cuisine')}</Text>
            <Text style={styles.subtitle}>
              Actualisation auto · Alerte à {urgencyMinutes} min
            </Text>
          </View>
          {(user?.role === 'staff' || hasStaffOperators) && (
            <TouchableOpacity style={styles.refreshButton} onPress={() => setShowPinModal(true)}>
              <Ionicons name="keypad-outline" size={18} color="#fff" />
            </TouchableOpacity>
          )}
          <TouchableOpacity style={styles.refreshButton} onPress={() => void load(false)}>
            <Ionicons name="refresh" size={18} color="#fff" />
          </TouchableOpacity>
        </View>

        <OfflineSyncBanner onSynced={() => void load(false)} />
        {soldOut.length > 0 && (
          <View style={{ padding: 10, borderRadius: BorderRadius.md, backgroundColor: colors.danger + '14', borderWidth: 1, borderColor: colors.danger + '45', gap: 6 }}>
            <Text style={{ color: colors.danger, fontSize: 12, fontWeight: '800' }}>
              Plats épuisés (86) : {soldOut.length}
            </Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              {soldOut.map((dish) => (
                <TouchableOpacity
                  key={dish.product_id}
                  onPress={() => void handleToggle86(dish.product_id, dish.name)}
                  disabled={actionKey === `86_${dish.product_id}`}
                  style={{ paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999, borderWidth: 1, borderColor: colors.danger + '60', backgroundColor: colors.danger + '18' }}
                >
                  <Text style={{ color: colors.danger, fontSize: 12, fontWeight: '700' }}>{dish.name} · Épuisé — remettre</Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>
        )}
        {loadError && (
          <TouchableOpacity
            onPress={() => void load(false)}
            style={{ padding: 10, borderRadius: BorderRadius.md, backgroundColor: colors.danger + '18', borderWidth: 1, borderColor: colors.danger + '40' }}
          >
            <Text style={{ color: colors.danger, fontSize: 12, fontWeight: '700', textAlign: 'center' }}>
              Impossible d’actualiser la cuisine — Touchez pour réessayer
            </Text>
          </TouchableOpacity>
        )}

        <View style={styles.tabsRow}>
          <TouchableOpacity
            style={[styles.modeTab, viewTab === 'pending' && { backgroundColor: colors.primary, borderColor: colors.primary }]}
            onPress={() => setViewTab('pending')}
          >
            <Text style={[styles.modeTabText, viewTab === 'pending' && { color: '#fff' }]}>
              En préparation ({tickets.length})
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.modeTab, viewTab === 'ready' && { backgroundColor: colors.success, borderColor: colors.success }]}
            onPress={() => setViewTab('ready')}
          >
            <Text style={[styles.modeTabText, viewTab === 'ready' && { color: '#fff' }]}>
              {serviceMode === 'table' ? `Prêts à servir (${readyTickets.length})` : `Prêts à remettre (${readyTickets.length})`}
            </Text>
          </TouchableOpacity>
        </View>

        {viewTab === 'pending' && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.stationRow}>
            {(customStations.length > 0
              ? [{ key: '', label: 'Tout' }, ...customStations.map((label) => ({ key: label.toLowerCase(), label }))]
              : STATIONS
            ).map((st) => {
              const active = stationFilter === st.key;
              return (
                <TouchableOpacity
                  key={st.key || 'all'}
                  onPress={() => setStationFilter(st.key)}
                  style={[
                    styles.stationChip,
                    active && { backgroundColor: colors.primary, borderColor: colors.primary },
                  ]}
                >
                  <Text style={[styles.stationText, active && { color: '#fff' }]}>{st.label}</Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        )}

        {loading ? (
          <ActivityIndicator size="large" color={colors.primary} style={styles.loader} />
        ) : displayedList.length === 0 ? (
          <View style={styles.emptyCard}>
            <Text style={styles.emptyTitle}>
              {viewTab === 'pending'
                ? t('restaurant.kitchen.empty', 'Aucun ticket en attente')
                : 'Aucune commande en attente de remise'}
            </Text>
            <Text style={styles.emptyText}>
              {viewTab === 'pending'
                ? t('restaurant.kitchen_empty_desc', 'Les commandes envoyées depuis la caisse apparaîtront ici.')
                : 'Dès qu’un ticket est marqué prêt ou servi, il apparaît ici pour l’appel client.'}
            </Text>
          </View>
        ) : (
          displayedList.map((ticket, index) => {
            const since = ticket.kitchen_sent_at || ticket.created_at;
            const elapsedMin = since ? (nowMs - new Date(since).getTime()) / 60000 : 0;
            const isUrgent = viewTab === 'pending' && elapsedMin >= urgencyMinutes;
            const isWarning = viewTab === 'pending' && !isUrgent && elapsedMin >= warningMinutes;
            const callNum = ticket.daily_order_number ? `#${String(ticket.daily_order_number).padStart(2, '0')}` : null;
            const serviceLabel = SERVICE_TYPE_LABELS[ticket.service_type || 'dine_in'] || 'Sur place';
            return (
              <View
                key={ticket.sale_id || ticket.order_id || String(index)}
                style={[
                  styles.card,
                  isWarning && { borderColor: colors.warning, borderWidth: 1.2 },
                  isUrgent && { borderColor: colors.danger, borderWidth: 1.5 },
                ]}
              >
                <View style={styles.cardHeader}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
                    {callNum && (
                      <View style={[styles.callBadge, { backgroundColor: colors.primary }]}>
                        <Text style={styles.callBadgeText}>{callNum}</Text>
                      </View>
                    )}
                    <View style={{ flex: 1 }}>
                      <Text style={styles.cardTitle}>
                        {ticket.table_name || ticket.customer_name || t('restaurant.kitchen.walkin', 'Comptoir')}
                      </Text>
                      <Text style={{ color: colors.textMuted, fontSize: FontSize.xs }}>
                        {serviceLabel}{ticket.covers ? ` · ${ticket.covers} couv.` : ''}
                      </Text>
                    </View>
                  </View>
                  <View style={[styles.timerBadge, { backgroundColor: isUrgent ? colors.danger + '22' : colors.warning + '18' }]}>
                    <Ionicons name="time-outline" size={13} color={isUrgent ? colors.danger : colors.warning} />
                    <Text style={[styles.timerText, { color: isUrgent ? colors.danger : colors.warning }]}>
                      {formatElapsed(since, nowMs)}
                    </Text>
                  </View>
                </View>

                {ticket.notes ? (
                  <Text style={[styles.orderNote, { color: colors.warning }]}>Note : {ticket.notes}</Text>
                ) : null}

                <View style={styles.itemsWrap}>
                  {(ticket.items || []).map((item, itemIndex) => {
                    const realIdx = typeof item.item_idx === 'number' ? item.item_idx : itemIndex;
                    const modText = (item.selected_modifiers || []).map((m) => m.option_name).filter(Boolean).join(', ');
                    const comboText = (item.combo_choices || []).map((c) => c.product_name).filter(Boolean).join(' + ');
                    return (
                      <View key={`${ticket.sale_id || index}_${realIdx}`} style={styles.itemRow}>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.itemText}>
                            • {item.quantity || 1} × {item.product_name || t('common.item', 'Article')}
                          </Text>
                          {comboText ? <Text style={styles.itemSubText}>Formule : {comboText}</Text> : null}
                          {modText ? <Text style={styles.itemSubText}>Options : {modText}</Text> : null}
                          {item.item_notes ? <Text style={[styles.itemSubText, { color: colors.warning, fontWeight: '700' }]}>Note : {item.item_notes}</Text> : null}
                        </View>
                        {viewTab === 'pending' && (
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                            {!!item.product_id && (
                              <TouchableOpacity
                                style={[styles.itemAction, { backgroundColor: colors.danger + '22', borderWidth: 1, borderColor: colors.danger + '55' }]}
                                onPress={() => void handleToggle86(item.product_id!, item.product_name)}
                                disabled={actionKey === `86_${item.product_id}`}
                              >
                                <Text style={[styles.itemActionText, { color: colors.danger }]}>
                                  {soldOut.some((d) => d.product_id === item.product_id) ? 'Épuisé ✓' : 'Épuisé (86)'}
                                </Text>
                              </TouchableOpacity>
                            )}
                            <TouchableOpacity
                              style={[styles.itemAction, item.ready && styles.itemActionDone]}
                              onPress={() => ticket.sale_id && handleReady(ticket.sale_id, realIdx, !item.ready)}
                              disabled={!ticket.sale_id || actionKey === `${ticket.sale_id}_${realIdx}`}
                            >
                              {actionKey === `${ticket.sale_id}_${realIdx}` ? (
                                <ActivityIndicator size="small" color="#fff" />
                              ) : (
                                <Text style={styles.itemActionText}>{item.ready ? 'Prêt ↺' : t('restaurant.mark_ready', 'Prêt')}</Text>
                              )}
                            </TouchableOpacity>
                          </View>
                        )}
                        {viewTab === 'ready' && !!ticket.sale_id && (
                          <TouchableOpacity
                            style={[styles.itemAction, { backgroundColor: colors.warning + '22', borderWidth: 1, borderColor: colors.warning + '70' }]}
                            onPress={() => handleReady(ticket.sale_id!, realIdx, false)}
                            disabled={actionKey === `${ticket.sale_id}_${realIdx}`}
                          >
                            <Text style={[styles.itemActionText, { color: colors.warning }]}>Renvoyer en préparation</Text>
                          </TouchableOpacity>
                        )}
                      </View>
                    );
                  })}
                </View>

                {!!ticket.sale_id && viewTab === 'pending' && (
                  <TouchableOpacity
                    style={[styles.serveButton, actionKey === `serve_${ticket.sale_id}` && { opacity: 0.6 }]}
                    onPress={() => handleServe(ticket.sale_id!)}
                    disabled={actionKey === `serve_${ticket.sale_id}`}
                  >
                    {actionKey === `serve_${ticket.sale_id}` ? (
                      <ActivityIndicator size="small" color="#fff" />
                    ) : (
                      <>
                        <Ionicons name="checkmark-done-outline" size={16} color="#fff" />
                        <Text style={styles.serveButtonText}>Tout prêt / Servi</Text>
                      </>
                    )}
                  </TouchableOpacity>
                )}

                {!!ticket.sale_id && viewTab === 'ready' && (
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    <TouchableOpacity
                      style={[
                        styles.serveButton,
                        { flex: 0.45, backgroundColor: colors.warning + '22', borderWidth: 1, borderColor: colors.warning },
                        actionKey === `recall_${ticket.sale_id}` && { opacity: 0.6 },
                      ]}
                      onPress={() => void handleRecall(ticket.sale_id!)}
                      disabled={actionKey === `recall_${ticket.sale_id}`}
                    >
                      <Ionicons name="return-up-back-outline" size={16} color={colors.warning} />
                      <Text style={[styles.serveButtonText, { color: colors.warning }]}>Rappeler</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[styles.serveButton, { flex: 1, backgroundColor: colors.primary }, actionKey === `pickup_${ticket.sale_id}` && { opacity: 0.6 }]}
                      onPress={() => handlePickup(ticket.sale_id!)}
                      disabled={actionKey === `pickup_${ticket.sale_id}`}
                    >
                      {actionKey === `pickup_${ticket.sale_id}` ? (
                        <ActivityIndicator size="small" color="#fff" />
                      ) : (
                        <>
                          <Ionicons name="bag-check-outline" size={16} color="#fff" />
                          <Text style={styles.serveButtonText}>{serviceMode === 'table' ? 'Servi' : 'Remis au client'}</Text>
                        </>
                      )}
                    </TouchableOpacity>
                  </View>
                )}
              </View>
            );
          })
        )}
      </ScrollView>
      <StaffPinSwitchModal visible={showPinModal} onClose={() => setShowPinModal(false)} onSwitched={(opName) => Alert.alert('Opérateur actif', `Connecté en tant que ${opName}.`)} />
    </LinearGradient>
  );
}

const getStyles = (colors: any, glassStyle: any) =>
  StyleSheet.create({
    gradient: { flex: 1 },
    content: { padding: Spacing.lg, gap: Spacing.md },
    header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: Spacing.md },
    title: { color: colors.text, fontSize: FontSize.xl, fontWeight: '800' },
    subtitle: { color: colors.textSecondary, fontSize: FontSize.xs, marginTop: 4 },
    refreshButton: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primary },
    tabsRow: { flexDirection: 'row', gap: 8 },
    modeTab: { flex: 1, borderRadius: BorderRadius.md, borderWidth: 1, borderColor: colors.divider, backgroundColor: colors.glass, paddingVertical: 10, alignItems: 'center' },
    modeTabText: { color: colors.text, fontSize: FontSize.xs, fontWeight: '700' },
    stationRow: { gap: 8, paddingVertical: 2 },
    stationChip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: BorderRadius.full, borderWidth: 1, borderColor: colors.divider, backgroundColor: colors.glass },
    stationText: { color: colors.textSecondary, fontSize: FontSize.xs, fontWeight: '700' },
    loader: { marginTop: 48 },
    emptyCard: { ...glassStyle, padding: Spacing.lg, borderRadius: BorderRadius.xl, gap: Spacing.sm },
    emptyTitle: { color: colors.text, fontSize: FontSize.md, fontWeight: '700' },
    emptyText: { color: colors.textSecondary, fontSize: FontSize.sm, lineHeight: 20 },
    card: { ...glassStyle, padding: Spacing.md, borderRadius: BorderRadius.lg, gap: Spacing.sm },
    cardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: Spacing.sm },
    callBadge: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: BorderRadius.md },
    callBadgeText: { color: '#fff', fontSize: FontSize.md, fontWeight: '900' },
    cardTitle: { color: colors.text, fontSize: FontSize.md, fontWeight: '700' },
    timerBadge: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, paddingVertical: 5, borderRadius: BorderRadius.full },
    timerText: { fontSize: FontSize.xs, fontWeight: '800' },
    orderNote: { fontSize: FontSize.xs, fontWeight: '700' },
    itemsWrap: { gap: 8 },
    itemRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: Spacing.sm },
    itemText: { color: colors.text, fontSize: FontSize.sm, fontWeight: '700' },
    itemSubText: { color: colors.textSecondary, fontSize: FontSize.xs, marginLeft: 10, marginTop: 2 },
    itemAction: {
      backgroundColor: colors.primary,
      paddingHorizontal: 10,
      paddingVertical: 6,
      borderRadius: BorderRadius.full,
      minWidth: 66,
      alignItems: 'center',
    },
    itemActionDone: { backgroundColor: colors.success },
    itemActionText: { color: '#fff', fontSize: 11, fontWeight: '700' },
    serveButton: {
      marginTop: Spacing.xs,
      backgroundColor: colors.success,
      borderRadius: BorderRadius.md,
      paddingVertical: 10,
      alignItems: 'center',
      justifyContent: 'center',
      flexDirection: 'row',
      gap: 8,
    },
    serveButtonText: { color: '#fff', fontSize: FontSize.sm, fontWeight: '700' },
  });
