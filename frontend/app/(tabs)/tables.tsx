import Button from '../../components/ui/Button';
import React, { useCallback, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, ActivityIndicator, Modal, TextInput, Alert } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../../contexts/ThemeContext';
import { tables } from '../../services/api';
import { BorderRadius, FontSize, Spacing } from '../../constants/theme';
import KeyboardOverlay from '../../components/KeyboardOverlay';

type TableItem = {
  table_id: string;
  name: string;
  capacity: number;
  status: 'free' | 'occupied' | 'reserved' | 'cleaning';
  current_amount?: number;
  current_sale_id?: string | null;
  covers?: number;
};

export default function TablesScreen() {
  const { t } = useTranslation();
  const { colors, glassStyle } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const styles = getStyles(colors, glassStyle);
  const [items, setItems] = useState<TableItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const [saving, setSaving] = useState(false);
  const [name, setName] = useState('');
  const [capacity, setCapacity] = useState('4');
  const [transferSource, setTransferSource] = useState<TableItem | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setLoading(true);
      const data = await tables.list();
      setItems(Array.isArray(data) ? data : []);
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load])
  );

  const openTableInPos = (table: TableItem) => {
    router.push({ pathname: '/(tabs)/pos', params: { table_id: table.table_id, open_nonce: String(Date.now()) } } as any);
  };

  const runAction = async (table: TableItem, action: 'reserve' | 'seat' | 'clean' | 'free') => {
    try {
      setBusyId(table.table_id);
      const updated = action === 'seat'
        ? await tables.seat(table.table_id, { covers: table.covers || 1 })
        : await tables.act(table.table_id, action);
      setItems((prev) => prev.map((item) => (item.table_id === table.table_id ? { ...item, ...(updated || {}) } : item)));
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
      Alert.alert(
        t('common.error', 'Erreur'),
        error?.message || 'Impossible de transférer la table.'
      );
    } finally {
      setBusyId(null);
    }
  };

  const createTable = async () => {
    if (!name.trim()) return;
    try {
      setSaving(true);
      const created = await tables.create({ name: name.trim(), capacity: Math.max(1, Number(capacity) || 1) });
      setItems((prev) => [created, ...prev]);
      setShowCreate(false);
      setName('');
      setCapacity('4');
    } catch {
      Alert.alert(t('common.error', 'Erreur'), t('restaurant.tables.create_error', 'Impossible de créer la table.'));
    } finally {
      setSaving(false);
    }
  };

  const freeTargets = items.filter(
    (entry) => entry.table_id !== transferSource?.table_id && !entry.current_sale_id && (entry.status === 'free' || entry.status === 'reserved')
  );

  return (
    <LinearGradient colors={[colors.bgDark, colors.bgMid, colors.bgLight]} style={styles.gradient}>
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + Spacing.xl }]}>
        <View style={styles.header}>
          <View>
            <Text style={styles.title}>{t('tabs.tables', 'Tables')}</Text>
            <Text style={styles.subtitle}>Touchez une table pour ouvrir ou prendre sa commande en caisse.</Text>
          </View>
          <TouchableOpacity style={styles.addButton} onPress={() => setShowCreate(true)}>
            <Ionicons name="add" size={18} color="#fff" />
          </TouchableOpacity>
        </View>

        {loading ? (
          <ActivityIndicator size="large" color={colors.primary} style={styles.loader} />
        ) : items.length === 0 ? (
          <View style={styles.emptyCard}>
            <Text style={styles.emptyTitle}>{t('restaurant.tables.empty', 'Aucune table configurée')}</Text>
            <Text style={styles.emptyText}>{t('restaurant.tables.empty_desc', 'Ajoutez vos premières tables pour organiser la salle et ouvrir des commandes de service.')}</Text>
          </View>
        ) : (
          items.map((item) => {
            const isBusy = busyId === item.table_id;
            const hasOrder = Boolean(item.current_sale_id);
            return (
              <TouchableOpacity
                key={item.table_id}
                style={styles.card}
                activeOpacity={0.85}
                onPress={() => openTableInPos(item)}
              >
                <View style={styles.cardRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.cardTitle}>{item.name}</Text>
                    <Text style={styles.cardText}>
                      {t('restaurant.tables.capacity', 'Capacité')} {item.capacity}
                      {item.covers ? ` · ${item.covers} couvert${item.covers > 1 ? 's' : ''}` : ''}
                    </Text>
                  </View>
                  <View style={[styles.badge, { borderColor: getStatusColor(colors, item.status), backgroundColor: getStatusColor(colors, item.status) + '18' }]}>
                    <Text style={[styles.badgeText, { color: getStatusColor(colors, item.status) }]}>{getStatusLabel(t, item.status)}</Text>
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
                    onPress={() => openTableInPos(item)}
                  >
                    <Ionicons name="receipt-outline" size={14} color={colors.primary} />
                    <Text style={[styles.chipText, { color: colors.primary }]}>
                      {hasOrder || item.status === 'occupied' ? 'Ouvrir commande' : 'Prendre commande'}
                    </Text>
                  </TouchableOpacity>

                  {item.status === 'occupied' && (
                    <TouchableOpacity
                      style={[styles.chipBtn, { borderColor: colors.divider, backgroundColor: colors.glass }]}
                      onPress={() => setTransferSource(item)}
                      disabled={isBusy}
                    >
                      <Ionicons name="swap-horizontal-outline" size={14} color={colors.text} />
                      <Text style={[styles.chipText, { color: colors.text }]}>Transférer</Text>
                    </TouchableOpacity>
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
                      onPress={() => runAction(item, 'seat')}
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

                  {item.status === 'cleaning' && (
                    <TouchableOpacity
                      style={[styles.chipBtn, { borderColor: colors.success + '40', backgroundColor: colors.success + '15' }]}
                      onPress={() => runAction(item, 'free')}
                      disabled={isBusy}
                    >
                      <Text style={[styles.chipText, { color: colors.success }]}>Libérer</Text>
                    </TouchableOpacity>
                  )}
                </View>
              </TouchableOpacity>
            );
          })
        )}
      </ScrollView>

      {showCreate && (
        <Modal visible={showCreate} transparent animationType="slide" onRequestClose={() => setShowCreate(false)}>
          <KeyboardOverlay style={styles.modalBackdrop}>
            <View style={styles.modalCard}>
              <Text style={styles.modalTitle}>{t('restaurant.tables.new_table', 'Nouvelle table')}</Text>
              <TextInput value={name} onChangeText={setName} placeholder={t('restaurant.tables.name', 'Nom de table')} placeholderTextColor={colors.textMuted} style={styles.input} />
              <TextInput value={capacity} onChangeText={setCapacity} keyboardType="number-pad" placeholder={t('restaurant.tables.capacity_only', 'Capacité')} placeholderTextColor={colors.textMuted} style={styles.input} />
              <View style={styles.modalActions}>
                <TouchableOpacity style={styles.secondaryButton} onPress={() => setShowCreate(false)}>
                  <Text style={styles.secondaryText}>{t('common.cancel', 'Annuler')}</Text>
                </TouchableOpacity>
                <Button
                  label={saving ? t('common.loading', 'Chargement...') : t('common.save', 'Enregistrer')}
                  onPress={createTable}
                  size="md"
                  disabled={saving}
                />
              </View>
            </View>
          </KeyboardOverlay>
        </Modal>
      )}

      {transferSource && (
        <Modal visible transparent animationType="fade" onRequestClose={() => setTransferSource(null)}>
          <KeyboardOverlay style={styles.modalBackdrop}>
            <View style={styles.modalCard}>
              <Text style={styles.modalTitle}>Transférer « {transferSource.name} » vers</Text>
              {freeTargets.length === 0 ? (
                <Text style={styles.cardText}>Aucune autre table libre disponible pour le moment.</Text>
              ) : (
                <ScrollView style={{ maxHeight: 280 }} contentContainerStyle={{ gap: 8 }}>
                  {freeTargets.map((target) => (
                    <TouchableOpacity
                      key={target.table_id}
                      onPress={() => handleTransfer(target)}
                      style={[styles.transferOption, { borderColor: colors.divider, backgroundColor: colors.glass }]}
                    >
                      <Text style={{ color: colors.text, fontWeight: '700', fontSize: FontSize.md }}>{target.name}</Text>
                      <Text style={{ color: colors.textMuted, fontSize: FontSize.xs }}>{target.capacity} pers.</Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              )}
              <View style={styles.modalActions}>
                <TouchableOpacity style={styles.secondaryButton} onPress={() => setTransferSource(null)}>
                  <Text style={styles.secondaryText}>{t('common.cancel', 'Annuler')}</Text>
                </TouchableOpacity>
              </View>
            </View>
          </KeyboardOverlay>
        </Modal>
      )}
    </LinearGradient>
  );
}

function getStatusLabel(t: any, status: TableItem['status']) {
  const labels: Record<TableItem['status'], string> = {
    free: t('restaurant.tables.free', 'Libre'),
    reserved: t('restaurant.tables.reserved', 'Réservée'),
    occupied: t('restaurant.tables.occupied', 'Occupée'),
    cleaning: t('restaurant.tables.cleaning', 'Nettoyage'),
  };
  return labels[status];
}

function getStatusColor(colors: any, status: TableItem['status']) {
  const palette: Record<TableItem['status'], string> = {
    free: colors.success,
    reserved: colors.info,
    occupied: colors.warning,
    cleaning: colors.textMuted,
  };
  return palette[status];
}

const getStyles = (colors: any, glassStyle: any) =>
  StyleSheet.create({
    gradient: { flex: 1 },
    content: { padding: Spacing.lg, gap: Spacing.md },
    header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
    title: { color: colors.text, fontSize: FontSize.xl, fontWeight: '800' },
    subtitle: { color: colors.textSecondary, fontSize: FontSize.sm, marginTop: 4, maxWidth: 270 },
    addButton: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primary },
    loader: { marginTop: 48 },
    emptyCard: { ...glassStyle, padding: Spacing.lg, borderRadius: BorderRadius.xl, gap: Spacing.sm },
    emptyTitle: { color: colors.text, fontSize: FontSize.md, fontWeight: '700' },
    emptyText: { color: colors.textSecondary, fontSize: FontSize.sm, lineHeight: 20 },
    card: { ...glassStyle, padding: Spacing.md, borderRadius: BorderRadius.lg, gap: Spacing.sm },
    cardRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: Spacing.md },
    cardTitle: { color: colors.text, fontSize: FontSize.md, fontWeight: '700' },
    cardText: { color: colors.textSecondary, fontSize: FontSize.sm },
    actionsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 },
    chipBtn: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 10, paddingVertical: 6, borderRadius: BorderRadius.full, borderWidth: 1 },
    chipText: { fontSize: FontSize.xs, fontWeight: '700' },
    badge: { borderWidth: 1, borderRadius: BorderRadius.full, paddingHorizontal: 10, paddingVertical: 5 },
    badgeText: { fontSize: FontSize.xs, fontWeight: '700' },
    modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', padding: Spacing.lg },
    modalCard: { ...glassStyle, padding: Spacing.lg, borderRadius: BorderRadius.xl, backgroundColor: colors.bgMid, gap: Spacing.md },
    modalTitle: { color: colors.text, fontSize: FontSize.lg, fontWeight: '800' },
    input: { borderWidth: 1, borderColor: colors.divider, borderRadius: BorderRadius.md, padding: 12, color: colors.text, backgroundColor: colors.inputBg },
    modalActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: Spacing.sm },
    secondaryButton: { paddingHorizontal: 14, paddingVertical: 10 },
    secondaryText: { color: colors.textSecondary, fontWeight: '600' },
    transferOption: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 12, borderRadius: BorderRadius.md, borderWidth: 1 },
  });
