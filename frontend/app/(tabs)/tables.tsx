import React, { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  LayoutChangeEvent,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../../contexts/ThemeContext';
import { restaurantOrders, tables, userFeatures } from '../../services/api';
import StaffPinSwitchModal from '../../components/StaffPinSwitchModal';
import { useAuth } from '../../contexts/AuthContext';
import { formatCurrency } from '../../utils/format';
import { syncService } from '../../services/sync';
import { getRestaurantPendingSyncCount } from '../../services/restaurantOffline';
import { BorderRadius, FontSize, Spacing } from '../../constants/theme';
import KeyboardOverlay from '../../components/KeyboardOverlay';
import { TABLE_SHAPES, TABLE_ZONES, TableShape, canReleaseTable, computeBillBreakdown } from '../../../shared/restaurant';

type TableItem = {
  table_id: string;
  name: string;
  capacity: number;
  zone?: string;
  pos_x?: number | null;
  pos_y?: number | null;
  shape?: TableShape;
  merged_table_names?: string[];
  status: 'free' | 'occupied' | 'bill_requested' | 'reserved' | 'cleaning';
  current_sale_id?: string | null;
  current_amount?: number;
  covers?: number;
  waiter_name?: string | null;
  occupied_since?: string | null;
  offline_pending?: boolean;
};

export default function TablesScreen() {
  const { t } = useTranslation();
  const { colors, glassStyle } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const styles = getStyles(colors, glassStyle);

  const [items, setItems] = useState<TableItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [pendingSyncCount, setPendingSyncCount] = useState(0);
  const [syncing, setSyncing] = useState(false);

  const [viewMode, setViewMode] = useState<'list' | 'floorplan'>('list');
  const [selectedZone, setSelectedZone] = useState<string>('Toutes');
  const [editPlanMode, setEditPlanMode] = useState(false);
  const [movingTableId, setMovingTableId] = useState<string | null>(null);
  const [canvasSize, setCanvasSize] = useState({ width: 320, height: 360 });

  const [showCreate, setShowCreate] = useState(false);
  const [editingTable, setEditingTable] = useState<TableItem | null>(null);
  const [name, setName] = useState('');
  const [capacity, setCapacity] = useState('4');
  const [zone, setZone] = useState<string>('Salle');
  const [shape, setShape] = useState<TableShape>('square');
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [hasStaffOperators, setHasStaffOperators] = useState(false);
  const [showPinModal, setShowPinModal] = useState(false);
  const { user } = useAuth();
  const [transferSource, setTransferSource] = useState<TableItem | null>(null);
  // Couverts demandés à l'ouverture d'une table libre/réservée.
  const [coversTarget, setCoversTarget] = useState<TableItem | null>(null);
  const [coversDraft, setCoversDraft] = useState(2);
  // Addition réelle (détail, suppléments, frais) depuis la Salle.
  const [billTable, setBillTable] = useState<TableItem | null>(null);
  const [billOrder, setBillOrder] = useState<any | null>(null);
  const [billLoading, setBillLoading] = useState(false);
  const [billError, setBillError] = useState(false);
  const [mergeTarget, setMergeTarget] = useState<TableItem | null>(null);
  const [mergeSelectedIds, setMergeSelectedIds] = useState<string[]>([]);

  const load = useCallback(async () => {
    try {
      const [data, pending] = await Promise.all([
        tables.list(),
        getRestaurantPendingSyncCount(),
      ]);
      setItems(Array.isArray(data) ? data : []);
      setPendingSyncCount(pending);
      setLoadError(false);
    } catch {
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
      userFeatures.get().then((f) => setHasStaffOperators(Boolean(f?.has_staff_operators))).catch(() => {});
    }, [load])
  );

  const handleManualSync = async () => {
    setSyncing(true);
    try {
      await syncService.processQueue();
      await load();
    } finally {
      setSyncing(false);
    }
  };

  const openTableInPos = (table: TableItem, covers?: number) => {
    router.push({
      pathname: '/(tabs)/pos',
      params: { table_id: table.table_id, open_nonce: String(Date.now()), ...(covers ? { covers: String(covers) } : {}) },
    } as any);
  };

  // Ouverture d'une table sans commande : on demande les couverts d'abord.
  const startTable = (table: TableItem) => {
    if (!table.current_sale_id && (table.status === 'free' || table.status === 'reserved')) {
      setCoversDraft(Math.min(Math.max(1, table.covers || 2), Math.max(1, table.capacity || 12)));
      setCoversTarget(table);
      return;
    }
    openTableInPos(table);
  };

  const confirmCovers = async () => {
    if (!coversTarget) return;
    const table = coversTarget;
    const covers = Math.max(1, coversDraft);
    setCoversTarget(null);
    try {
      setBusyId(table.table_id);
      await tables.seat(table.table_id, { covers });
    } catch {
      // Hors-ligne / échec : la caisse ouvrira quand même avec les couverts choisis.
    } finally {
      setBusyId(null);
    }
    openTableInPos({ ...table, covers, status: 'occupied' }, covers);
  };

  const openBill = async (table: TableItem) => {
    setBillTable(table);
    setBillOrder(null);
    setBillError(false);
    setBillLoading(true);
    try {
      const order = await restaurantOrders.getTableOrder(table.table_id);
      setBillOrder(order?.sale_id ? order : null);
      if (!order?.sale_id) setBillError(true);
    } catch {
      setBillError(true);
    } finally {
      setBillLoading(false);
    }
  };

  const runAction = async (table: TableItem, action: 'reserve' | 'seat' | 'bill' | 'clean' | 'free') => {
    if ((action === 'clean' || action === 'free') && !canReleaseTable(table)) {
      Alert.alert(
        'Commande non payée',
        `« ${table.name} » a une commande ouverte non payée : encaissez l'addition avant de nettoyer ou libérer la table.`
      );
      return;
    }
    try {
      setBusyId(table.table_id);
      const updated = action === 'seat'
        ? await tables.seat(table.table_id, table.covers ? { covers: table.covers } : {})
        : await tables.act(table.table_id, action);
      setItems((prev) => prev.map((item) => (item.table_id === table.table_id ? { ...item, ...(updated || {}) } : item)));
      setPendingSyncCount(await getRestaurantPendingSyncCount());
    } catch (error: any) {
      Alert.alert(
        t('common.error', 'Erreur'),
        error?.message || t('restaurant.tables.update_error', 'Impossible de mettre à jour la table.')
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleTransfer = async (target: TableItem) => {
    if (!transferSource) return;
    try {
      setBusyId(transferSource.table_id);
      await tables.transfer(transferSource.table_id, target.table_id);
      setTransferSource(null);
      await load();
    } catch (error: any) {
      Alert.alert(t('common.error', 'Erreur'), error?.message || 'Impossible de transférer la table.');
    } finally {
      setBusyId(null);
    }
  };

  const handleMergeConfirm = async () => {
    if (!mergeTarget || mergeSelectedIds.length === 0) return;
    try {
      setBusyId(mergeTarget.table_id);
      await tables.merge(mergeTarget.table_id, mergeSelectedIds);
      setMergeTarget(null);
      setMergeSelectedIds([]);
      await load();
    } catch (error: any) {
      Alert.alert(t('common.error', 'Erreur'), error?.message || 'Impossible de fusionner les tables.');
    } finally {
      setBusyId(null);
    }
  };

  const openCreateModal = () => {
    setEditingTable(null);
    setName('');
    setCapacity('4');
    setZone('Salle');
    setShape('square');
    setShowCreate(true);
  };

  const openEditModal = (tb: TableItem) => {
    setEditingTable(tb);
    setName(tb.name || '');
    setCapacity(String(tb.capacity || 4));
    setZone(tb.zone || 'Salle');
    setShape(tb.shape || 'square');
    setShowCreate(true);
  };

  const handleDeleteTable = (tb: TableItem) => {
    Alert.alert(
      'Supprimer la table',
      `Supprimer « ${tb.name} » ? Cette action est irréversible.`,
      [
        { text: t('common.cancel', 'Annuler'), style: 'cancel' },
        {
          text: 'Supprimer',
          style: 'destructive',
          onPress: async () => {
            try {
              setBusyId(tb.table_id);
              await tables.delete(tb.table_id);
              setItems((prev) => prev.filter((item) => item.table_id !== tb.table_id));
            } catch (error: any) {
              Alert.alert(t('common.error', 'Erreur'), error?.message || 'Impossible de supprimer cette table.');
            } finally {
              setBusyId(null);
            }
          },
        },
      ],
    );
  };

  const saveTable = async () => {
    if (!name.trim()) return;
    try {
      setSaving(true);
      if (editingTable) {
        const updated = await tables.update(editingTable.table_id, {
          name: name.trim(),
          capacity: Math.max(1, Number(capacity) || 1),
          zone: zone.trim() || 'Salle',
          shape,
        });
        setItems((prev) =>
          prev.map((it) =>
            it.table_id === editingTable.table_id
              ? { ...it, name: name.trim(), capacity: Math.max(1, Number(capacity) || 1), zone: zone.trim() || 'Salle', shape, ...(updated || {}) }
              : it
          )
        );
      } else {
        const idx = items.length;
        const defaultX = 18 + ((idx % 4) * 21);
        const defaultY = 18 + (Math.floor(idx / 4) * 24);
        const created = await tables.create({
          name: name.trim(),
          capacity: Math.max(1, Number(capacity) || 1),
          zone: zone.trim() || 'Salle',
          shape,
          pos_x: Math.min(88, defaultX),
          pos_y: Math.min(88, defaultY),
        });
        setItems((prev) => [created, ...prev]);
      }
      setShowCreate(false);
      setEditingTable(null);
      setName('');
      setCapacity('4');
      setZone('Salle');
      setShape('square');
      setPendingSyncCount(await getRestaurantPendingSyncCount());
    } catch {
      Alert.alert(
        t('common.error', 'Erreur'),
        editingTable
          ? 'Impossible de modifier la table.'
          : t('restaurant.tables.create_error', 'Impossible de créer la table.')
      );
    } finally {
      setSaving(false);
    }
  };

  const handleCanvasPress = async (evt: any) => {
    if (!editPlanMode || !movingTableId) return;
    const { locationX, locationY } = evt.nativeEvent;
    const pctX = Math.max(8, Math.min(92, Math.round((locationX / Math.max(1, canvasSize.width)) * 100)));
    const pctY = Math.max(8, Math.min(92, Math.round((locationY / Math.max(1, canvasSize.height)) * 100)));
    setItems((prev) => prev.map((tb) => (tb.table_id === movingTableId ? { ...tb, pos_x: pctX, pos_y: pctY } : tb)));
    const movedId = movingTableId;
    setMovingTableId(null);
    try {
      await tables.update(movedId, { pos_x: pctX, pos_y: pctY });
      setPendingSyncCount(await getRestaurantPendingSyncCount());
    } catch {
      // optimistic position already visible
    }
  };

  const availableZones = useMemo(() => {
    const zSet = new Set<string>(['Toutes']);
    items.forEach((it) => zSet.add(it.zone || 'Salle'));
    return Array.from(zSet);
  }, [items]);

  const filteredItems = useMemo(() => {
    if (selectedZone === 'Toutes') return items;
    return items.filter((it) => (it.zone || 'Salle') === selectedZone);
  }, [items, selectedZone]);

  const freeTargets = items.filter(
    (entry) => entry.table_id !== transferSource?.table_id && !entry.current_sale_id && (entry.status === 'free' || entry.status === 'reserved')
  );

  const mergeCandidates = items.filter((entry) => entry.table_id !== mergeTarget?.table_id);

  return (
    <LinearGradient colors={[colors.bgDark, colors.bgMid, colors.bgLight]} style={styles.gradient}>
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + Spacing.xl }]}>
        <View style={styles.header}>
          <View style={{ flex: 1 }}>
            <Text style={styles.title}>{t('tabs.tables', 'Tables & Salle')}</Text>
            <Text style={styles.subtitle}>Touchez une table pour ouvrir sa commande ou basculez en plan de salle.</Text>
          </View>
          {(user?.role === 'staff' || hasStaffOperators) && (
            <TouchableOpacity style={styles.addButton} onPress={() => setShowPinModal(true)}>
              <Ionicons name="keypad-outline" size={18} color="#fff" />
            </TouchableOpacity>
          )}
          <TouchableOpacity style={styles.addButton} onPress={openCreateModal}>
            <Ionicons name="add" size={18} color="#fff" />
          </TouchableOpacity>
        </View>

        {loadError && (
          <TouchableOpacity
            onPress={() => void load()}
            style={{ padding: 10, borderRadius: BorderRadius.md, backgroundColor: colors.danger + '18', borderWidth: 1, borderColor: colors.danger + '40' }}
          >
            <Text style={{ color: colors.danger, fontSize: 12, fontWeight: '700', textAlign: 'center' }}>
              Impossible d’actualiser la salle — Touchez pour réessayer
            </Text>
          </TouchableOpacity>
        )}
        {pendingSyncCount > 0 && (
          <View style={[styles.syncBanner, { borderColor: colors.warning + '50', backgroundColor: colors.warning + '18' }]}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
              <Ionicons name="cloud-offline-outline" size={16} color={colors.warning} />
              <Text style={{ color: colors.text, fontSize: 12, fontWeight: '600', flex: 1 }}>
                {pendingSyncCount} action{pendingSyncCount > 1 ? 's' : ''} hors-ligne en attente de synchronisation
              </Text>
            </View>
            <TouchableOpacity onPress={() => void handleManualSync()} disabled={syncing}>
              <Text style={{ color: colors.warning, fontSize: 12, fontWeight: '800' }}>
                {syncing ? 'Synchro...' : 'Synchroniser'}
              </Text>
            </TouchableOpacity>
          </View>
        )}

        {/* View toggle & Zone filters */}
        <View style={styles.toolbarRow}>
          <View style={[styles.segmented, { borderColor: colors.glassBorder, backgroundColor: colors.glass }]}>
            <TouchableOpacity
              onPress={() => { setViewMode('list'); setEditPlanMode(false); setMovingTableId(null); }}
              style={[styles.segBtn, viewMode === 'list' && { backgroundColor: colors.primary }]}
            >
              <Ionicons name="list-outline" size={14} color={viewMode === 'list' ? '#fff' : colors.textSecondary} />
              <Text style={[styles.segText, { color: viewMode === 'list' ? '#fff' : colors.textSecondary }]}>Liste</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => setViewMode('floorplan')}
              style={[styles.segBtn, viewMode === 'floorplan' && { backgroundColor: colors.primary }]}
            >
              <Ionicons name="map-outline" size={14} color={viewMode === 'floorplan' ? '#fff' : colors.textSecondary} />
              <Text style={[styles.segText, { color: viewMode === 'floorplan' ? '#fff' : colors.textSecondary }]}>Plan de salle</Text>
            </TouchableOpacity>
          </View>

          {viewMode === 'floorplan' && (
            <TouchableOpacity
              onPress={() => { setEditPlanMode((v) => !v); setMovingTableId(null); }}
              style={[
                styles.chipBtn,
                {
                  borderColor: editPlanMode ? colors.warning : colors.glassBorder,
                  backgroundColor: editPlanMode ? colors.warning + '22' : colors.glass,
                },
              ]}
            >
              <Ionicons name="move-outline" size={14} color={editPlanMode ? colors.warning : colors.text} />
              <Text style={[styles.chipText, { color: editPlanMode ? colors.warning : colors.text }]}>
                {editPlanMode ? 'Terminer plan' : 'Placer'}
              </Text>
            </TouchableOpacity>
          )}
        </View>

        {availableZones.length > 2 && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
            {availableZones.map((z) => {
              const active = selectedZone === z;
              return (
                <TouchableOpacity
                  key={z}
                  onPress={() => setSelectedZone(z)}
                  style={[
                    styles.zoneChip,
                    {
                      borderColor: active ? colors.primary : colors.glassBorder,
                      backgroundColor: active ? colors.primary + '22' : colors.glass,
                    },
                  ]}
                >
                  <Text style={{ color: active ? colors.primary : colors.textSecondary, fontSize: 12, fontWeight: '700' }}>
                    {z}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        )}

        {loading ? (
          <ActivityIndicator size="large" color={colors.primary} style={styles.loader} />
        ) : filteredItems.length === 0 ? (
          <View style={styles.emptyCard}>
            <Text style={styles.emptyTitle}>{t('restaurant.tables.empty', 'Aucune table configurée')}</Text>
            <Text style={styles.emptyText}>{t('restaurant.tables.empty_desc', 'Ajoutez vos premières tables pour organiser la salle et ouvrir des commandes de service.')}</Text>
          </View>
        ) : viewMode === 'floorplan' ? (
          <View style={{ gap: Spacing.sm }}>
            {editPlanMode && (
              <Text style={{ color: colors.warning, fontSize: 12, fontWeight: '600' }}>
                {movingTableId
                  ? 'Touchez maintenant l’emplacement souhaité sur le plan.'
                  : 'Touchez une table pour la sélectionner, puis touchez le plan pour la déplacer.'}
              </Text>
            )}
            <Pressable
              onLayout={(e: LayoutChangeEvent) => {
                const { width, height } = e.nativeEvent.layout;
                if (width > 0 && height > 0) setCanvasSize({ width, height });
              }}
              onPress={handleCanvasPress}
              style={[styles.floorCanvas, { borderColor: colors.glassBorder, backgroundColor: colors.bgMid }]}
            >
              {filteredItems.map((item, idx) => {
                const xPct = typeof item.pos_x === 'number' ? item.pos_x : 18 + ((idx % 4) * 21);
                const yPct = typeof item.pos_y === 'number' ? item.pos_y : 18 + (Math.floor(idx / 4) * 24);
                const stColor = getStatusColor(colors, item.status);
                const isMoving = movingTableId === item.table_id;
                const isRound = item.shape === 'round';
                const isRect = item.shape === 'rect';
                return (
                  <TouchableOpacity
                    key={item.table_id}
                    activeOpacity={0.85}
                    onPress={() => {
                      if (editPlanMode) {
                        setMovingTableId((curr) => (curr === item.table_id ? null : item.table_id));
                      } else {
                        startTable(item);
                      }
                    }}
                    style={[
                      styles.floorNode,
                      {
                        left: `${Math.max(5, Math.min(82, xPct - (isRect ? 12 : 9)))}%`,
                        top: `${Math.max(5, Math.min(82, yPct - 9))}%`,
                        width: isRect ? 92 : 70,
                        height: 62,
                        borderRadius: isRound ? 35 : 12,
                        borderColor: isMoving ? colors.warning : stColor,
                        borderWidth: isMoving ? 2.5 : 1.5,
                        backgroundColor: stColor + '24',
                      },
                    ]}
                  >
                    <Text style={{ color: colors.text, fontWeight: '800', fontSize: 12 }} numberOfLines={1}>
                      {item.name}
                    </Text>
                    <Text style={{ color: stColor, fontSize: 10, fontWeight: '700' }} numberOfLines={1}>
                      {item.covers ? `${item.covers}/${item.capacity}p` : `${item.capacity}p`}
                    </Text>
                    {typeof item.current_amount === 'number' && item.current_amount > 0 ? (
                      <Text style={{ color: colors.text, fontSize: 9, fontWeight: '700' }} numberOfLines={1}>
                        {Math.round(item.current_amount).toLocaleString()}
                      </Text>
                    ) : null}
                  </TouchableOpacity>
                );
              })}
            </Pressable>
          </View>
        ) : (
          filteredItems.map((item) => {
            const isBusy = busyId === item.table_id;
            const hasOrder = Boolean(item.current_sale_id);
            const mergedLabel = (item.merged_table_names || []).length > 0
              ? ` + ${(item.merged_table_names || []).join(' + ')}`
              : '';
            return (
              <TouchableOpacity
                key={item.table_id}
                style={styles.card}
                activeOpacity={0.85}
                onPress={() => startTable(item)}
              >
                <View style={styles.cardRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.cardTitle}>
                      {item.name}
                      {mergedLabel ? <Text style={{ color: colors.primary, fontSize: FontSize.sm }}>{mergedLabel}</Text> : null}
                    </Text>
                    <Text style={styles.cardText}>
                      {item.zone || 'Salle'} · {t('restaurant.tables.capacity', 'Capacité')} {item.capacity}
                      {item.covers ? ` · ${item.covers} couvert${item.covers > 1 ? 's' : ''}` : ''}
                    </Text>
                    {item.waiter_name ? (
                      <Text style={[styles.cardText, { color: colors.info, fontSize: FontSize.xs }]}>
                        Serveur : {item.waiter_name}
                      </Text>
                    ) : null}
                  </View>
                  <View style={[styles.badge, { borderColor: getStatusColor(colors, item.status), backgroundColor: getStatusColor(colors, item.status) + '18' }]}>
                    <Text style={[styles.badgeText, { color: getStatusColor(colors, item.status) }]}>
                      {getStatusLabel(t, item.status)}
                    </Text>
                  </View>
                </View>

                {typeof item.current_amount === 'number' && item.current_amount > 0 ? (
                  <Text style={[styles.cardText, { color: colors.primary, fontWeight: '700' }]}>
                    {t('restaurant.tables.amount', 'Montant en cours')} : {Math.round(item.current_amount).toLocaleString()}
                  </Text>
                ) : null}

                <View style={styles.actionsRow}>
                  <TouchableOpacity
                    style={[styles.chipBtn, { backgroundColor: colors.primary + '18', borderColor: colors.primary + '40' }]}
                    onPress={() => startTable(item)}
                  >
                    <Ionicons name="receipt-outline" size={14} color={colors.primary} />
                    <Text style={[styles.chipText, { color: colors.primary }]}>
                      {hasOrder || item.status === 'occupied' || item.status === 'bill_requested' ? 'Ouvrir commande' : 'Prendre commande'}
                    </Text>
                  </TouchableOpacity>

                  {(item.status === 'occupied' || item.status === 'bill_requested') && hasOrder && (
                    <TouchableOpacity
                      style={[styles.chipBtn, { borderColor: '#8B5CF655', backgroundColor: '#8B5CF618' }]}
                      onPress={() => void openBill(item)}
                      disabled={isBusy}
                    >
                      <Ionicons name="document-text-outline" size={14} color="#8B5CF6" />
                      <Text style={[styles.chipText, { color: '#8B5CF6' }]}>Addition</Text>
                    </TouchableOpacity>
                  )}

                  {(item.status === 'occupied' || item.status === 'bill_requested') && (
                    <>
                      <TouchableOpacity
                        style={[styles.chipBtn, { borderColor: colors.divider, backgroundColor: colors.glass }]}
                        onPress={() => setTransferSource(item)}
                        disabled={isBusy}
                      >
                        <Ionicons name="swap-horizontal-outline" size={14} color={colors.text} />
                        <Text style={[styles.chipText, { color: colors.text }]}>Transférer</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={[styles.chipBtn, { borderColor: colors.secondary + '50', backgroundColor: colors.secondary + '15' }]}
                        onPress={() => { setMergeTarget(item); setMergeSelectedIds([]); }}
                        disabled={isBusy}
                      >
                        <Ionicons name="git-merge-outline" size={14} color={colors.secondary} />
                        <Text style={[styles.chipText, { color: colors.secondary }]}>Fusionner</Text>
                      </TouchableOpacity>
                    </>
                  )}

                  {item.status === 'free' && (
                    <TouchableOpacity
                      style={[styles.chipBtn, { borderColor: colors.info + '40', backgroundColor: colors.info + '15' }]}
                      onPress={() => runAction(item, 'reserve')}
                      disabled={isBusy}
                    >
                      <Text style={[styles.chipText, { color: colors.info }]}>Réserver</Text>
                    </TouchableOpacity>
                  )}

                  {item.status === 'reserved' && (
                    <TouchableOpacity
                      style={[styles.chipBtn, { borderColor: colors.warning + '40', backgroundColor: colors.warning + '15' }]}
                      onPress={() => startTable(item)}
                      disabled={isBusy}
                    >
                      <Text style={[styles.chipText, { color: colors.warning }]}>Installer</Text>
                    </TouchableOpacity>
                  )}

                  {item.status === 'occupied' && !hasOrder && (
                    <TouchableOpacity
                      style={[styles.chipBtn, { borderColor: colors.divider, backgroundColor: colors.glass }]}
                      onPress={() => runAction(item, 'clean')}
                      disabled={isBusy}
                    >
                      <Text style={[styles.chipText, { color: colors.textSecondary }]}>Nettoyer</Text>
                    </TouchableOpacity>
                  )}

                  {item.status === 'bill_requested' && canReleaseTable(item) && (
                    <TouchableOpacity
                      style={[styles.chipBtn, { borderColor: colors.divider, backgroundColor: colors.glass }]}
                      onPress={() => runAction(item, 'clean')}
                      disabled={isBusy}
                    >
                      <Text style={[styles.chipText, { color: colors.textSecondary }]}>Nettoyer</Text>
                    </TouchableOpacity>
                  )}

                  {(item.status === 'cleaning' || item.status === 'bill_requested') && canReleaseTable(item) && (
                    <TouchableOpacity
                      style={[styles.chipBtn, { borderColor: colors.success + '40', backgroundColor: colors.success + '15' }]}
                      onPress={() => runAction(item, 'free')}
                      disabled={isBusy}
                    >
                      <Text style={[styles.chipText, { color: colors.success }]}>Libérer</Text>
                    </TouchableOpacity>
                  )}

                  <TouchableOpacity
                    style={[styles.chipBtn, { borderColor: colors.divider, backgroundColor: colors.glass }]}
                    onPress={() => openEditModal(item)}
                    disabled={isBusy}
                  >
                    <Ionicons name="create-outline" size={14} color={colors.textSecondary} />
                  </TouchableOpacity>

                  {item.status === 'free' && !hasOrder && (
                    <TouchableOpacity
                      style={[styles.chipBtn, { borderColor: colors.danger + '40', backgroundColor: colors.danger + '12' }]}
                      onPress={() => handleDeleteTable(item)}
                      disabled={isBusy}
                    >
                      <Ionicons name="trash-outline" size={14} color={colors.danger} />
                    </TouchableOpacity>
                  )}
                </View>
              </TouchableOpacity>
            );
          })
        )}
      </ScrollView>

      {coversTarget && (
        <Modal visible transparent animationType="fade" onRequestClose={() => setCoversTarget(null)}>
          <View style={styles.modalBackdrop}>
            <View style={styles.modalCard}>
              <Text style={styles.modalTitle}>{coversTarget.name} — combien de couverts ?</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {[1, 2, 3, 4, 5, 6, 8, 10, 12].map((n) => (
                  <TouchableOpacity
                    key={n}
                    onPress={() => setCoversDraft(n)}
                    style={[styles.zoneChip, {
                      borderColor: coversDraft === n ? colors.primary : colors.divider,
                      backgroundColor: coversDraft === n ? colors.primary + '22' : 'transparent',
                      paddingHorizontal: 16, paddingVertical: 10,
                    }]}
                  >
                    <Text style={{ color: coversDraft === n ? colors.primary : colors.text, fontSize: 15, fontWeight: '800' }}>{n}</Text>
                  </TouchableOpacity>
                ))}
              </View>
              <View style={styles.modalActions}>
                <TouchableOpacity style={styles.secondaryButton} onPress={() => setCoversTarget(null)}>
                  <Text style={styles.secondaryText}>Annuler</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.primaryButton} onPress={() => void confirmCovers()}>
                  <Text style={styles.primaryText}>Ouvrir · {coversDraft} couvert{coversDraft > 1 ? 's' : ''}</Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </Modal>
      )}

      {billTable && (
        <Modal visible transparent animationType="slide" onRequestClose={() => setBillTable(null)}>
          <View style={styles.modalBackdrop}>
            <View style={[styles.modalCard, { maxHeight: '85%' }]}>
              <Text style={styles.modalTitle}>
                Addition · {billTable.name}{billOrder?.covers ? ` · ${billOrder.covers} couv.` : billTable.covers ? ` · ${billTable.covers} couv.` : ''}
              </Text>
              {billLoading ? (
                <ActivityIndicator size="large" color={colors.primary} />
              ) : billError || !billOrder ? (
                <Text style={{ color: colors.danger, fontSize: 13, fontWeight: '600' }}>
                  Impossible de charger l'addition de cette table. Vérifiez la connexion puis réessayez.
                </Text>
              ) : (() => {
                const bill = computeBillBreakdown(billOrder);
                const money = (v: number) => formatCurrency(v, user?.currency || 'XOF');
                return (
                  <ScrollView>
                    {bill.lines.map((line, idx) => (
                      <View key={idx} style={{ paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: colors.divider, opacity: line.voided ? 0.45 : 1 }}>
                        <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
                          <Text style={{ color: colors.text, flex: 1, fontWeight: '600' }}>
                            {line.quantity} × {line.name}{line.voided ? ' (annulé)' : ''}
                          </Text>
                          <Text style={{ color: colors.text, fontWeight: '700' }}>{money(line.lineTotal)}</Text>
                        </View>
                        {line.modifiers.map((m, mi) => (
                          <View key={mi} style={{ flexDirection: 'row', justifyContent: 'space-between', paddingLeft: 14 }}>
                            <Text style={{ color: colors.textSecondary, fontSize: 12 }}>+ {m.label}</Text>
                            <Text style={{ color: colors.textSecondary, fontSize: 12 }}>{m.amount ? money(m.amount) : 'inclus'}</Text>
                          </View>
                        ))}
                      </View>
                    ))}
                    <View style={{ gap: 4, paddingTop: 10 }}>
                      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                        <Text style={{ color: colors.textSecondary }}>Sous-total plats</Text>
                        <Text style={{ color: colors.text }}>{money(bill.subtotal)}</Text>
                      </View>
                      {bill.modifiersTotal > 0 && (
                        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                          <Text style={{ color: colors.textSecondary }}>Suppléments</Text>
                          <Text style={{ color: colors.text }}>{money(bill.modifiersTotal)}</Text>
                        </View>
                      )}
                      {bill.discount > 0 && (
                        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                          <Text style={{ color: colors.textSecondary }}>Remise</Text>
                          <Text style={{ color: colors.success }}>-{money(bill.discount)}</Text>
                        </View>
                      )}
                      {bill.serviceCharge > 0 && (
                        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                          <Text style={{ color: colors.textSecondary }}>Frais de service</Text>
                          <Text style={{ color: colors.text }}>{money(bill.serviceCharge)}</Text>
                        </View>
                      )}
                      {bill.tip > 0 && (
                        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                          <Text style={{ color: colors.textSecondary }}>Pourboire</Text>
                          <Text style={{ color: colors.text }}>{money(bill.tip)}</Text>
                        </View>
                      )}
                      {bill.packagingFee > 0 && (
                        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                          <Text style={{ color: colors.textSecondary }}>Emballage</Text>
                          <Text style={{ color: colors.text }}>{money(bill.packagingFee)}</Text>
                        </View>
                      )}
                      <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingTop: 6, borderTopWidth: 1, borderTopColor: colors.divider }}>
                        <Text style={{ color: colors.text, fontWeight: '800', fontSize: 16 }}>Total à régler</Text>
                        <Text style={{ color: colors.primary, fontWeight: '900', fontSize: 18 }}>{money(bill.total)}</Text>
                      </View>
                    </View>
                  </ScrollView>
                );
              })()}
              <View style={styles.modalActions}>
                <TouchableOpacity style={styles.secondaryButton} onPress={() => setBillTable(null)}>
                  <Text style={styles.secondaryText}>Fermer</Text>
                </TouchableOpacity>
                {!!billOrder && (
                  <TouchableOpacity
                    style={styles.primaryButton}
                    onPress={() => { const tb = billTable; setBillTable(null); openTableInPos(tb); }}
                  >
                    <Text style={styles.primaryText}>Encaisser en caisse</Text>
                  </TouchableOpacity>
                )}
              </View>
            </View>
          </View>
        </Modal>
      )}

      {showCreate && (
        <Modal visible={showCreate} transparent animationType="slide" onRequestClose={() => setShowCreate(false)}>
          <KeyboardOverlay style={styles.modalBackdrop}>
            <View style={styles.modalCard}>
              <Text style={styles.modalTitle}>{editingTable ? 'Modifier la table' : t('restaurant.tables.new_table', 'Nouvelle table')}</Text>
              <TextInput value={name} onChangeText={setName} placeholder={t('restaurant.tables.name', 'Nom de table')} placeholderTextColor={colors.textMuted} style={styles.input} />
              <TextInput value={capacity} onChangeText={setCapacity} keyboardType="number-pad" placeholder={t('restaurant.tables.capacity_only', 'Capacité')} placeholderTextColor={colors.textMuted} style={styles.input} />

              <Text style={{ color: colors.textSecondary, fontSize: 12, fontWeight: '700' }}>Zone</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                {TABLE_ZONES.map((z) => (
                  <TouchableOpacity
                    key={z}
                    onPress={() => setZone(z)}
                    style={[
                      styles.zoneChip,
                      {
                        borderColor: zone === z ? colors.primary : colors.divider,
                        backgroundColor: zone === z ? colors.primary + '22' : 'transparent',
                      },
                    ]}
                  >
                    <Text style={{ color: zone === z ? colors.primary : colors.textSecondary, fontSize: 12, fontWeight: '600' }}>{z}</Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>

              <Text style={{ color: colors.textSecondary, fontSize: 12, fontWeight: '700' }}>Forme sur le plan</Text>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                {TABLE_SHAPES.map((s) => (
                  <TouchableOpacity
                    key={s.key}
                    onPress={() => setShape(s.key)}
                    style={[
                      styles.zoneChip,
                      {
                        borderColor: shape === s.key ? colors.primary : colors.divider,
                        backgroundColor: shape === s.key ? colors.primary + '22' : 'transparent',
                      },
                    ]}
                  >
                    <Text style={{ color: shape === s.key ? colors.primary : colors.textSecondary, fontSize: 12, fontWeight: '600' }}>{s.label}</Text>
                  </TouchableOpacity>
                ))}
              </View>

              <View style={styles.modalActions}>
                <TouchableOpacity style={styles.secondaryButton} onPress={() => { setShowCreate(false); setEditingTable(null); }}>
                  <Text style={styles.secondaryText}>{t('common.cancel', 'Annuler')}</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.primaryButton} onPress={saveTable} disabled={saving}>
                  <Text style={styles.primaryText}>{saving ? t('common.saving', 'Enregistrement...') : t('common.save', 'Enregistrer')}</Text>
                </TouchableOpacity>
              </View>
            </View>
          </KeyboardOverlay>
        </Modal>
      )}

      {transferSource && (
        <Modal visible transparent animationType="slide" onRequestClose={() => setTransferSource(null)}>
          <View style={styles.modalBackdrop}>
            <View style={styles.modalCard}>
              <Text style={styles.modalTitle}>Transférer {transferSource.name}</Text>
              <Text style={styles.subtitle}>Choisissez la table libre qui reprendra la commande et les couverts :</Text>
              {freeTargets.length === 0 ? (
                <Text style={styles.emptyText}>Aucune autre table libre disponible pour le transfert.</Text>
              ) : (
                <ScrollView style={{ maxHeight: 260 }} contentContainerStyle={{ gap: 8 }}>
                  {freeTargets.map((target) => (
                    <TouchableOpacity
                      key={target.table_id}
                      style={[styles.card, { padding: Spacing.sm }]}
                      onPress={() => void handleTransfer(target)}
                    >
                      <Text style={styles.cardTitle}>{target.name}</Text>
                      <Text style={styles.cardText}>{target.zone || 'Salle'} · Capacité {target.capacity}</Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              )}
              <TouchableOpacity style={styles.secondaryButton} onPress={() => setTransferSource(null)}>
                <Text style={styles.secondaryText}>{t('common.cancel', 'Annuler')}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </Modal>
      )}

      {mergeTarget && (
        <Modal visible transparent animationType="slide" onRequestClose={() => setMergeTarget(null)}>
          <View style={styles.modalBackdrop}>
            <View style={styles.modalCard}>
              <Text style={styles.modalTitle}>Fusionner vers {mergeTarget.name}</Text>
              <Text style={styles.subtitle}>
                Sélectionnez les tables à fusionner : leurs commandes ouvertes et couverts seront regroupés sur {mergeTarget.name}.
              </Text>
              <ScrollView style={{ maxHeight: 260 }} contentContainerStyle={{ gap: 8 }}>
                {mergeCandidates.map((cand) => {
                  const checked = mergeSelectedIds.includes(cand.table_id);
                  return (
                    <TouchableOpacity
                      key={cand.table_id}
                      style={[
                        styles.card,
                        {
                          padding: Spacing.sm,
                          borderColor: checked ? colors.primary : colors.glassBorder,
                          backgroundColor: checked ? colors.primary + '15' : colors.glass,
                        },
                      ]}
                      onPress={() =>
                        setMergeSelectedIds((prev) =>
                          prev.includes(cand.table_id) ? prev.filter((id) => id !== cand.table_id) : [...prev, cand.table_id]
                        )
                      }
                    >
                      <View style={styles.cardRow}>
                        <View>
                          <Text style={styles.cardTitle}>{cand.name}</Text>
                          <Text style={styles.cardText}>
                            {getStatusLabel(t, cand.status)} · {cand.covers || 0} couv.
                            {cand.current_amount ? ` · ${Math.round(cand.current_amount).toLocaleString()}` : ''}
                          </Text>
                        </View>
                        <Ionicons
                          name={checked ? 'checkbox' : 'square-outline'}
                          size={20}
                          color={checked ? colors.primary : colors.textMuted}
                        />
                      </View>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
              <View style={styles.modalActions}>
                <TouchableOpacity style={styles.secondaryButton} onPress={() => setMergeTarget(null)}>
                  <Text style={styles.secondaryText}>{t('common.cancel', 'Annuler')}</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.primaryButton, mergeSelectedIds.length === 0 && { opacity: 0.4 }]}
                  disabled={mergeSelectedIds.length === 0}
                  onPress={() => void handleMergeConfirm()}
                >
                  <Text style={styles.primaryText}>Fusionner ({mergeSelectedIds.length})</Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </Modal>
      )}
      <StaffPinSwitchModal visible={showPinModal} onClose={() => setShowPinModal(false)} onSwitched={(opName) => Alert.alert('Opérateur actif', `Connecté en tant que ${opName}.`)} />
    </LinearGradient>
  );
}

function getStatusColor(colors: any, status: TableItem['status']) {
  switch (status) {
    case 'occupied':
      return colors.warning;
    case 'bill_requested':
      return '#8B5CF6';
    case 'reserved':
      return colors.info;
    case 'cleaning':
      return colors.textMuted;
    default:
      return colors.success;
  }
}

function getStatusLabel(t: any, status: TableItem['status']) {
  switch (status) {
    case 'occupied':
      return t('restaurant.tables.occupied', 'Occupée');
    case 'bill_requested':
      return t('restaurant.tables.bill_requested', 'Addition demandée');
    case 'reserved':
      return t('restaurant.tables.reserved', 'Réservée');
    case 'cleaning':
      return t('restaurant.tables.cleaning', 'Nettoyage');
    default:
      return t('restaurant.tables.free', 'Libre');
  }
}

const getStyles = (colors: any, glassStyle: any) =>
  StyleSheet.create({
    gradient: { flex: 1 },
    content: { padding: Spacing.md, gap: Spacing.md },
    header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: Spacing.sm },
    title: { color: colors.text, fontSize: FontSize.xl, fontWeight: '700' },
    subtitle: { color: colors.textSecondary, fontSize: FontSize.xs, marginTop: 2 },
    addButton: { width: 38, height: 38, borderRadius: BorderRadius.full, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
    syncBanner: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, padding: 10, borderRadius: BorderRadius.md, borderWidth: 1 },
    toolbarRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
    segmented: { flexDirection: 'row', borderRadius: BorderRadius.md, borderWidth: 1, padding: 3, gap: 4 },
    segBtn: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 10, paddingVertical: 6, borderRadius: BorderRadius.sm },
    segText: { fontSize: 12, fontWeight: '700' },
    zoneChip: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: BorderRadius.full, borderWidth: 1 },
    floorCanvas: { width: '100%', height: 380, borderRadius: BorderRadius.lg, borderWidth: 1, position: 'relative', overflow: 'hidden' },
    floorNode: { position: 'absolute', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 },
    loader: { marginTop: Spacing.xl },
    card: { ...glassStyle, padding: Spacing.md, gap: Spacing.xs },
    cardRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
    cardTitle: { color: colors.text, fontSize: FontSize.md, fontWeight: '700' },
    cardText: { color: colors.textSecondary, fontSize: FontSize.sm },
    badge: { borderWidth: 1, borderRadius: BorderRadius.full, paddingHorizontal: 10, paddingVertical: 4 },
    badgeText: { fontSize: FontSize.xs, fontWeight: '700' },
    actionsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 6 },
    chipBtn: { flexDirection: 'row', alignItems: 'center', gap: 5, borderWidth: 1, borderRadius: BorderRadius.full, paddingHorizontal: 10, paddingVertical: 6 },
    chipText: { fontSize: FontSize.xs, fontWeight: '700' },
    emptyCard: { ...glassStyle, padding: Spacing.lg, gap: Spacing.xs },
    emptyTitle: { color: colors.text, fontSize: FontSize.md, fontWeight: '700' },
    emptyText: { color: colors.textSecondary, fontSize: FontSize.sm, lineHeight: 20 },
    modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'center', padding: Spacing.md },
    modalCard: { backgroundColor: colors.bgMid, borderRadius: BorderRadius.lg, padding: Spacing.md, gap: Spacing.sm, borderWidth: 1, borderColor: colors.glassBorder },
    modalTitle: { color: colors.text, fontSize: FontSize.lg, fontWeight: '700' },
    input: { borderWidth: 1, borderColor: colors.divider, borderRadius: BorderRadius.md, padding: Spacing.sm, color: colors.text, backgroundColor: colors.inputBg },
    modalActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: Spacing.sm, marginTop: Spacing.xs },
    secondaryButton: { paddingHorizontal: Spacing.md, paddingVertical: Spacing.sm, alignItems: 'center' },
    secondaryText: { color: colors.textSecondary, fontWeight: '600' },
    primaryButton: { backgroundColor: colors.primary, borderRadius: BorderRadius.md, paddingHorizontal: Spacing.md, paddingVertical: Spacing.sm },
    primaryText: { color: '#fff', fontWeight: '700' },
  });
