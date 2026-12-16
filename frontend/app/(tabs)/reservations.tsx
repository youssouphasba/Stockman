import React, { useCallback, useState } from 'react';
import Button from '../../components/ui/Button';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, ActivityIndicator, TextInput, Modal, Alert, Platform, Linking } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useFocusEffect } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import DateTimePicker, { DateTimePickerEvent } from '@react-native-community/datetimepicker';
import { useTheme } from '../../contexts/ThemeContext';
import { reservations, tables, userFeatures } from '../../services/api';
import StaffPinSwitchModal from '../../components/StaffPinSwitchModal';
import { useAuth } from '../../contexts/AuthContext';
import { BorderRadius, FontSize, Spacing } from '../../constants/theme';
import KeyboardOverlay from '../../components/KeyboardOverlay';
import OfflineSyncBanner from '../../components/OfflineSyncBanner';

type ReservationItem = {
  reservation_id: string;
  customer_name: string;
  phone?: string;
  date: string;
  time: string;
  covers: number;
  table_id?: string;
  status: 'pending' | 'confirmed' | 'arrived' | 'cancelled' | 'no_show';
};

type TableItem = {
  table_id: string;
  name: string;
  capacity?: number;
};

function dateIsoOffset(daysOffset: number): string {
  const d = new Date();
  d.setDate(d.getDate() + daysOffset);
  return d.toISOString().split('T')[0];
}

const TIME_SLOTS = ['12:00', '12:30', '13:00', '19:30', '20:00', '20:30', '21:00'];

export default function ReservationsScreen() {
  const { t } = useTranslation();
  const { colors, glassStyle } = useTheme();
  const insets = useSafeAreaInsets();
  const styles = getStyles(colors, glassStyle);
  const [date, setDate] = useState(() => dateIsoOffset(0));
  const [showFilterPicker, setShowFilterPicker] = useState(false);
  const [showFormPicker, setShowFormPicker] = useState(false);
  const [items, setItems] = useState<ReservationItem[]>([]);
  const [tableList, setTableList] = useState<TableItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [hasStaffOperators, setHasStaffOperators] = useState(false);
  const [showPinModal, setShowPinModal] = useState(false);
  const { user } = useAuth();
  const [showCreate, setShowCreate] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    customer_name: '',
    phone: '',
    date: dateIsoOffset(0),
    time: '12:00',
    covers: '2',
    table_id: '',
    notes: '',
  });

  const load = useCallback(async () => {
    try {
      setLoading(true);
      const [reservationData, tableData] = await Promise.all([reservations.list(date), tables.list()]);
      setItems(Array.isArray(reservationData) ? reservationData : []);
      setTableList(Array.isArray(tableData) ? tableData : []);
      setLoadError(null);
    } catch (error: any) {
      // Jamais une liste vide trompeuse sur échec : on garde l'existant et on signale.
      setLoadError(error?.message || 'Impossible de charger les réservations.');
    } finally {
      setLoading(false);
    }
  }, [date]);

  useFocusEffect(
    useCallback(() => {
      void load();
      userFeatures.get().then((f) => setHasStaffOperators(Boolean(f?.has_staff_operators))).catch(() => {});
    }, [load])
  );

  const updateStatus = async (item: ReservationItem, status: ReservationItem['status']) => {
    try {
      const updated = status === 'arrived'
        ? await reservations.arrive(item.reservation_id, item.table_id)
        : await reservations.update(item.reservation_id, { status });
      setItems((prev) => prev.map((entry) => (
        entry.reservation_id === item.reservation_id
          ? { ...entry, ...(updated || {}), status: updated?.status || status }
          : entry
      )));
    } catch {
      Alert.alert(t('common.error', 'Erreur'), t('restaurant.reservations.update_error', 'Impossible de mettre à jour la réservation.'));
    }
  };

  const createReservation = async () => {
    if (!form.customer_name.trim()) return;
    try {
      setSaving(true);
      const created = await reservations.create({
        customer_name: form.customer_name.trim(),
        phone: form.phone.trim() || undefined,
        date: form.date,
        time: form.time,
        covers: Math.max(1, Number(form.covers) || 1),
        table_id: form.table_id || undefined,
        notes: form.notes.trim() || undefined,
      });
      if (form.date === date) {
        setItems((prev) => [...prev, created].sort((a, b) => a.time.localeCompare(b.time)));
      }
      setShowCreate(false);
      setForm({ customer_name: '', phone: '', date, time: '12:00', covers: '2', table_id: '', notes: '' });
    } catch {
      Alert.alert(t('common.error', 'Erreur'), t('restaurant.reservations.create_error', 'Impossible de créer la réservation.'));
    } finally {
      setSaving(false);
    }
  };

  const dateChoices = [
    { label: "Aujourd'hui", value: dateIsoOffset(0) },
    { label: 'Demain', value: dateIsoOffset(1) },
    { label: '+2 j', value: dateIsoOffset(2) },
  ];

  return (
    <LinearGradient colors={[colors.bgDark, colors.bgMid, colors.bgLight]} style={styles.gradient}>
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + Spacing.xl }]}>
        <View style={styles.header}>
          <View style={{ flex: 1 }}>
            <Text style={styles.title}>{t('tabs.reservations', 'Réservations')}</Text>
            <Text style={styles.subtitle}>{t('restaurant.reservations.subtitle', 'Suivi simple des réservations du service.')}</Text>
          </View>
          {(user?.role === 'staff' || hasStaffOperators) && (
            <TouchableOpacity style={styles.addButton} onPress={() => setShowPinModal(true)}>
              <Ionicons name="keypad-outline" size={18} color="#fff" />
            </TouchableOpacity>
          )}
          <TouchableOpacity style={styles.addButton} onPress={() => { setForm((prev) => ({ ...prev, date })); setShowCreate(true); }}>
            <Ionicons name="add" size={18} color="#fff" />
          </TouchableOpacity>
        </View>

        <OfflineSyncBanner onSynced={() => void load()} />
        {loadError && (
          <TouchableOpacity onPress={() => void load()} style={{ padding: 10, borderRadius: BorderRadius.md, backgroundColor: colors.danger + '18', borderWidth: 1, borderColor: colors.danger + '40' }}>
            <Text style={{ color: colors.danger, fontSize: 12, fontWeight: '700', textAlign: 'center' }}>
              Réservations non actualisées : {loadError} Touchez pour réessayer.
            </Text>
          </TouchableOpacity>
        )}

        <View style={styles.dateChipsRow}>
          {dateChoices.map((choice) => {
            const active = date === choice.value;
            return (
              <TouchableOpacity
                key={choice.value}
                onPress={() => setDate(choice.value)}
                style={[styles.dateChip, active && { backgroundColor: colors.primary, borderColor: colors.primary }]}
              >
                <Text style={[styles.dateChipText, active && { color: '#fff' }]}>{choice.label}</Text>
              </TouchableOpacity>
            );
          })}
          <TouchableOpacity
            onPress={() => setShowFilterPicker(true)}
            style={styles.dateChip}
          >
            <Ionicons name="calendar-outline" size={14} color={colors.primary} />
            <Text style={[styles.dateChipText, { color: colors.primary }]}>{date}</Text>
          </TouchableOpacity>
        </View>

        {showFilterPicker && (
          <DateTimePicker
            value={new Date(date || dateIsoOffset(0))}
            mode="date"
            display={Platform.OS === 'ios' ? 'inline' : 'default'}
            onChange={(_event: DateTimePickerEvent, selectedDate?: Date) => {
              setShowFilterPicker(Platform.OS === 'ios');
              if (selectedDate) setDate(selectedDate.toISOString().split('T')[0]);
            }}
          />
        )}

        {loading ? (
          <ActivityIndicator size="large" color={colors.primary} style={styles.loader} />
        ) : items.length === 0 ? (
          <View style={styles.emptyCard}>
            <Text style={styles.emptyTitle}>{t('restaurant.reservations.empty', 'Aucune réservation pour cette date')}</Text>
            <Text style={styles.emptyText}>{t('restaurant.reservations.empty_desc', 'Planifiez une arrivée pour préparer le service et affecter plus vite les tables.')}</Text>
          </View>
        ) : (
          items.map((item) => {
            const assignedTable = tableList.find((tb) => tb.table_id === item.table_id);
            return (
              <View key={item.reservation_id} style={styles.card}>
                <View style={styles.cardHeader}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.cardTitle}>{item.customer_name}</Text>
                    <Text style={styles.cardText}>
                      {item.time} · {item.covers} {t('restaurant.reservations.covers', 'couverts')}
                      {assignedTable ? ` · ${assignedTable.name}` : ''}
                    </Text>
                  </View>
                  <Text style={[styles.statusText, { color: getStatusColor(colors, item.status) }]}>{getStatusLabel(t, item.status)}</Text>
                </View>
                {item.phone ? (
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                    <Text style={styles.cardText}>{item.phone}</Text>
                    <TouchableOpacity onPress={() => void Linking.openURL(`tel:${item.phone}`)}>
                      <Text style={{ color: colors.primary, fontSize: 12, fontWeight: '700' }}>Appeler</Text>
                    </TouchableOpacity>
                    <TouchableOpacity onPress={() => void Linking.openURL(`https://wa.me/${String(item.phone).replace(/\D/g, '').replace(/^00/, '')}`)}>
                      <Text style={{ color: colors.success, fontSize: 12, fontWeight: '700' }}>WhatsApp</Text>
                    </TouchableOpacity>
                  </View>
                ) : null}
                {(item as any).notes ? (
                  <Text style={[styles.cardText, { color: colors.warning, fontStyle: 'italic' }]}>Note : {(item as any).notes}</Text>
                ) : null}
                <View style={styles.actions}>
                  {item.status === 'pending' && (
                    <TouchableOpacity style={styles.actionButton} onPress={() => updateStatus(item, 'confirmed')}>
                      <Text style={styles.actionText}>{t('restaurant.reservations.confirm', 'Confirmer')}</Text>
                    </TouchableOpacity>
                  )}
                  {(item.status === 'pending' || item.status === 'confirmed') && (
                    <>
                      <TouchableOpacity style={[styles.actionButton, { borderColor: colors.success + '55' }]} onPress={() => updateStatus(item, 'arrived')}>
                        <Text style={[styles.actionText, { color: colors.success }]}>{t('restaurant.reservations.arrived', 'Arrivé')}</Text>
                      </TouchableOpacity>
                      <TouchableOpacity style={styles.actionButton} onPress={() => updateStatus(item, 'no_show')}>
                        <Text style={styles.actionText}>No-show</Text>
                      </TouchableOpacity>
                      <TouchableOpacity style={styles.actionButton} onPress={() => updateStatus(item, 'cancelled')}>
                        <Text style={styles.actionText}>{t('common.cancel', 'Annuler')}</Text>
                      </TouchableOpacity>
                    </>
                  )}
                </View>
              </View>
            );
          })
        )}
      </ScrollView>

      {showCreate && (
        <Modal visible={showCreate} transparent animationType="slide" onRequestClose={() => setShowCreate(false)}>
          <KeyboardOverlay style={styles.modalBackdrop}>
            <ScrollView contentContainerStyle={styles.modalScroll}>
              <View style={styles.modalCard}>
                <Text style={styles.modalTitle}>{t('restaurant.reservations.new', 'Nouvelle réservation')}</Text>
                <TextInput value={form.customer_name} onChangeText={(value) => setForm((prev) => ({ ...prev, customer_name: value }))} placeholder={t('restaurant.reservations.customer_name', 'Nom du client')} placeholderTextColor={colors.textMuted} style={styles.input} />
                <TextInput value={form.phone} onChangeText={(value) => setForm((prev) => ({ ...prev, phone: value }))} keyboardType="phone-pad" placeholder={t('restaurant.reservations.phone', 'Téléphone')} placeholderTextColor={colors.textMuted} style={styles.input} />

                <TouchableOpacity onPress={() => setShowFormPicker(true)} style={[styles.input, { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }]}>
                  <Text style={{ color: colors.text, fontWeight: '600' }}>Date : {form.date}</Text>
                  <Ionicons name="calendar-outline" size={18} color={colors.primary} />
                </TouchableOpacity>
                {showFormPicker && (
                  <DateTimePicker
                    value={new Date(form.date || dateIsoOffset(0))}
                    mode="date"
                    display={Platform.OS === 'ios' ? 'inline' : 'default'}
                    onChange={(_event: DateTimePickerEvent, selectedDate?: Date) => {
                      setShowFormPicker(Platform.OS === 'ios');
                      if (selectedDate) setForm((prev) => ({ ...prev, date: selectedDate.toISOString().split('T')[0] }));
                    }}
                  />
                )}

                <Text style={styles.fieldLabel}>Heure</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                  {TIME_SLOTS.map((slot) => {
                    const active = form.time === slot;
                    return (
                      <TouchableOpacity
                        key={slot}
                        onPress={() => setForm((prev) => ({ ...prev, time: slot }))}
                        style={[styles.chipPick, active && { backgroundColor: colors.primary, borderColor: colors.primary }]}
                      >
                        <Text style={[styles.chipPickText, active && { color: '#fff' }]}>{slot}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>
                <TextInput value={form.time} onChangeText={(value) => setForm((prev) => ({ ...prev, time: value }))} placeholder="12:00" placeholderTextColor={colors.textMuted} style={styles.input} />

                <TextInput value={form.covers} onChangeText={(value) => setForm((prev) => ({ ...prev, covers: value }))} keyboardType="number-pad" placeholder={t('restaurant.reservations.covers_only', 'Couverts')} placeholderTextColor={colors.textMuted} style={styles.input} />

                {tableList.length > 0 && (
                  <>
                    <Text style={styles.fieldLabel}>Table (facultatif)</Text>
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                      <TouchableOpacity
                        onPress={() => setForm((prev) => ({ ...prev, table_id: '' }))}
                        style={[styles.chipPick, !form.table_id && { backgroundColor: colors.primary, borderColor: colors.primary }]}
                      >
                        <Text style={[styles.chipPickText, !form.table_id && { color: '#fff' }]}>À attribuer</Text>
                      </TouchableOpacity>
                      {tableList.map((tb) => {
                        const active = form.table_id === tb.table_id;
                        return (
                          <TouchableOpacity
                            key={tb.table_id}
                            onPress={() => setForm((prev) => ({ ...prev, table_id: tb.table_id }))}
                            style={[styles.chipPick, active && { backgroundColor: colors.primary, borderColor: colors.primary }]}
                          >
                            <Text style={[styles.chipPickText, active && { color: '#fff' }]}>{tb.name}</Text>
                          </TouchableOpacity>
                        );
                      })}
                    </ScrollView>
                  </>
                )}

                <TextInput value={form.notes} onChangeText={(value) => setForm((prev) => ({ ...prev, notes: value }))} placeholder={t('common.notes', 'Notes')} placeholderTextColor={colors.textMuted} style={[styles.input, styles.notesInput]} multiline />
                <View style={styles.modalActions}>
                  <TouchableOpacity style={styles.secondaryButton} onPress={() => setShowCreate(false)}>
                    <Text style={styles.secondaryText}>{t('common.cancel', 'Annuler')}</Text>
                  </TouchableOpacity>
                  <Button
                    label={saving ? t('common.loading', 'Chargement...') : t('common.save', 'Enregistrer')}
                    onPress={createReservation}
                    size="md"
                    disabled={saving}
                  />
                </View>
              </View>
            </ScrollView>
          </KeyboardOverlay>
        </Modal>
      )}
      <StaffPinSwitchModal visible={showPinModal} onClose={() => setShowPinModal(false)} onSwitched={(opName) => Alert.alert('Opérateur actif', `Connecté en tant que ${opName}.`)} />
    </LinearGradient>
  );
}

function getStatusLabel(t: any, status: ReservationItem['status']) {
  const labels: Record<ReservationItem['status'], string> = {
    pending: t('restaurant.reservations.pending', 'En attente'),
    confirmed: t('restaurant.reservations.confirmed', 'Confirmée'),
    arrived: t('restaurant.reservations.arrived_label', 'Arrivée'),
    cancelled: t('restaurant.reservations.cancelled', 'Annulée'),
    no_show: t('restaurant.reservations.no_show', 'No-show'),
  };
  return labels[status];
}

function getStatusColor(colors: any, status: ReservationItem['status']) {
  const palette: Record<ReservationItem['status'], string> = {
    pending: colors.warning,
    confirmed: colors.info,
    arrived: colors.success,
    cancelled: colors.textMuted,
    no_show: colors.danger,
  };
  return palette[status];
}

const getStyles = (colors: any, glassStyle: any) =>
  StyleSheet.create({
    gradient: { flex: 1 },
    content: { padding: Spacing.lg, gap: Spacing.md },
    header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: Spacing.md },
    title: { color: colors.text, fontSize: FontSize.xl, fontWeight: '800' },
    subtitle: { color: colors.textSecondary, fontSize: FontSize.sm, marginTop: 4 },
    addButton: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primary },
    dateChipsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    dateChip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 8, borderRadius: BorderRadius.full, borderWidth: 1, borderColor: colors.divider, backgroundColor: colors.glass },
    dateChipText: { color: colors.text, fontSize: FontSize.xs, fontWeight: '700' },
    loader: { marginTop: 48 },
    emptyCard: { ...glassStyle, padding: Spacing.lg, borderRadius: BorderRadius.xl, gap: Spacing.sm },
    emptyTitle: { color: colors.text, fontSize: FontSize.md, fontWeight: '700' },
    emptyText: { color: colors.textSecondary, fontSize: FontSize.sm, lineHeight: 20 },
    card: { ...glassStyle, padding: Spacing.md, borderRadius: BorderRadius.lg, gap: Spacing.sm },
    cardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: Spacing.md },
    cardTitle: { color: colors.text, fontSize: FontSize.md, fontWeight: '700' },
    cardText: { color: colors.textSecondary, fontSize: FontSize.sm },
    statusText: { fontSize: FontSize.xs, fontWeight: '700' },
    actions: { flexDirection: 'row', gap: Spacing.xs, flexWrap: 'wrap' },
    actionButton: { borderWidth: 1, borderColor: colors.divider, borderRadius: BorderRadius.full, paddingHorizontal: 10, paddingVertical: 6 },
    actionText: { color: colors.text, fontSize: FontSize.xs, fontWeight: '600' },
    modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', padding: Spacing.lg },
    modalScroll: { flexGrow: 1, justifyContent: 'center' },
    modalCard: { ...glassStyle, padding: Spacing.lg, borderRadius: BorderRadius.xl, backgroundColor: colors.bgMid, gap: Spacing.sm },
    modalTitle: { color: colors.text, fontSize: FontSize.lg, fontWeight: '800', marginBottom: 4 },
    fieldLabel: { color: colors.textSecondary, fontSize: FontSize.xs, fontWeight: '700', marginTop: 2 },
    chipPick: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: BorderRadius.full, borderWidth: 1, borderColor: colors.divider, backgroundColor: colors.glass },
    chipPickText: { color: colors.text, fontSize: FontSize.xs, fontWeight: '700' },
    input: { borderWidth: 1, borderColor: colors.divider, borderRadius: BorderRadius.md, padding: 12, color: colors.text, backgroundColor: colors.inputBg },
    notesInput: { minHeight: 72, textAlignVertical: 'top' },
    modalActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: Spacing.sm, marginTop: Spacing.sm },
    secondaryButton: { paddingHorizontal: 14, paddingVertical: 10 },
    secondaryText: { color: colors.textSecondary, fontWeight: '600' },
  });
