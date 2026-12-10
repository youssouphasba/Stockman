// Reprise des données d'un ancien logiciel, d'un cahier ou de captures d'écran :
// produits, clients et dettes, ventes et dépenses. Plusieurs fichiers/photos peuvent être analysés ensemble,
// relus ligne par ligne, corrigés ou complétés avant l'import final.
import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { useTranslation } from 'react-i18next';
import KeyboardAwareModal from './KeyboardAwareModal';
import { useTheme } from '../contexts/ThemeContext';
import { useAuth } from '../contexts/AuthContext';
import {
  dataMigration,
  MigrationBatch,
  MigrationDraft,
  MigrationKind,
  MigrationReport,
  MigrationTable,
} from '../services/api';
import { BorderRadius, FontSize, Spacing } from '../constants/theme';
import { formatUserCurrency } from '../utils/format';

type Props = {
  visible: boolean;
  onClose: () => void;
  onImported?: () => void;
};

type Step = 'home' | 'analyzing' | 'review' | 'importing' | 'report';

type QueuedFile = {
  id: string;
  uri: string;
  name: string;
  mimeType: string;
  isImage: boolean;
};

const FILE_TYPES = [
  'text/csv',
  'text/comma-separated-values',
  'text/plain',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/pdf',
  'image/*',
];

const FIELDS: Record<'products' | 'customers' | 'sales' | 'expenses', string[]> = {
  products: ['name', 'sku', 'quantity', 'purchase_price', 'selling_price', 'category_name', 'unit', 'min_stock', 'description'],
  sales: ['date', 'time', 'reference', 'product_name', 'quantity', 'unit_price', 'total', 'purchase_price', 'payment_method', 'customer_name'],
  expenses: ['date', 'amount', 'category', 'description', 'reference'],
  customers: ['name', 'phone', 'email', 'debt', 'debt_date', 'notes', 'category'],
};

const EDITABLE_FIELDS: Record<'products' | 'customers' | 'sales' | 'expenses', string[]> = {
  products: ['name', 'quantity', 'selling_price', 'purchase_price', 'unit', 'category_name', 'sku'],
  customers: ['name', 'phone', 'debt', 'debt_date', 'category', 'notes'],
  sales: ['product_name', 'quantity', 'unit_price', 'total', 'date', 'payment_method', 'customer_name'],
  expenses: ['description', 'amount', 'category', 'date', 'reference'],
};

const PREVIEW_INITIAL_LIMIT = 10;

export default function DataMigrationModal({ visible, onClose, onImported }: Props) {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
  const { user } = useAuth();
  const styles = getStyles(colors);

  const [step, setStep] = useState<Step>('home');
  const [queuedFiles, setQueuedFiles] = useState<QueuedFile[]>([]);
  const [draft, setDraft] = useState<MigrationDraft | null>(null);
  const [report, setReport] = useState<MigrationReport | null>(null);
  const [batches, setBatches] = useState<MigrationBatch[]>([]);
  const [busyTable, setBusyTable] = useState<number | null>(null);
  const [editingTable, setEditingTable] = useState<number | null>(null);
  const [expandedTables, setExpandedTables] = useState<Record<number, boolean>>({});
  const [editingRow, setEditingRow] = useState<{ tableIndex: number; rowIndex: number } | null>(null);
  const [editingValues, setEditingValues] = useState<Record<string, string>>({});
  const [addingRowTable, setAddingRowTable] = useState<number | null>(null);
  const [addingValues, setAddingValues] = useState<Record<string, string>>({});
  const [appendingFiles, setAppendingFiles] = useState(false);
  const [undoingId, setUndoingId] = useState<string | null>(null);
  const [imported, setImported] = useState(false);

  const money = (amount?: number) => formatUserCurrency(amount || 0, user);
  const categoryName = (category: string) => t(`accounting.expenses_categories.${category}`, { defaultValue: category });
  const formatDate = (value?: string | null) => {
    if (!value) return '';
    const parsed = new Date(value.length === 10 ? `${value}T12:00:00` : value);
    return Number.isNaN(parsed.getTime()) ? value : parsed.toLocaleDateString(i18n.language);
  };

  const loadBatches = useCallback(async () => {
    try {
      const result = await dataMigration.batches();
      setBatches(result.batches || []);
    } catch {
      setBatches([]);
    }
  }, []);

  useEffect(() => {
    if (!visible) return;
    setStep('home');
    setQueuedFiles([]);
    setDraft(null);
    setReport(null);
    setEditingTable(null);
    setExpandedTables({});
    setEditingRow(null);
    setAddingRowTable(null);
    setAppendingFiles(false);
    setImported(false);
    loadBatches();
  }, [visible, loadBatches]);

  const close = () => {
    if (step === 'analyzing' || step === 'importing' || appendingFiles) return;
    if (imported) onImported?.();
    onClose();
  };

  const confirmClose = () => {
    if (step !== 'review' && queuedFiles.length === 0) {
      close();
      return;
    }
    Alert.alert(t('data_migration.leave_title'), t('data_migration.leave_message'), [
      { text: t('common.stay'), style: 'cancel' },
      { text: t('common.leave_without_saving'), style: 'destructive', onPress: close },
    ]);
  };

  const buildFormData = (files: QueuedFile[]) => {
    const formData = new FormData();
    files.forEach((item) => {
      // @ts-ignore format attendu par React Native pour l'envoi de fichiers multiples
      formData.append('files', { uri: item.uri, name: item.name, type: item.mimeType || 'application/octet-stream' });
    });
    return formData;
  };

  async function analyzeFiles(filesToAnalyze: QueuedFile[]) {
    if (filesToAnalyze.length === 0) return;
    setStep('analyzing');
    try {
      const result = await dataMigration.analyze(buildFormData(filesToAnalyze));
      setDraft(result);
      setQueuedFiles([]);
      setEditingTable(null);
      setEditingRow(null);
      setAddingRowTable(null);
      setExpandedTables({});
      setStep('review');
    } catch (error: any) {
      setStep('home');
      Alert.alert(t('data_migration.analyze_error_title'), error?.message || t('data_migration.analyze_error'));
    }
  }

  async function appendFilesToDraft(filesToAdd: QueuedFile[]) {
    if (!draft || filesToAdd.length === 0) return;
    setAppendingFiles(true);
    try {
      const updated = await dataMigration.append(draft.draft_id, buildFormData(filesToAdd));
      setDraft(updated);
      setEditingRow(null);
      setAddingRowTable(null);
    } catch (error: any) {
      Alert.alert(t('data_migration.analyze_error_title'), error?.message || t('data_migration.analyze_error'));
    } finally {
      setAppendingFiles(false);
    }
  }

  function addQueuedOrAppend(items: QueuedFile[]) {
    if (items.length === 0) return;
    if (step === 'review' && draft) {
      void appendFilesToDraft(items);
      return;
    }
    setQueuedFiles((prev) => {
      const seen = new Set(prev.map((f) => `${f.uri}:${f.name}`));
      const next = [...prev];
      items.forEach((item) => {
        const key = `${item.uri}:${item.name}`;
        if (!seen.has(key) && next.length < 10) {
          seen.add(key);
          next.push(item);
        }
      });
      return next;
    });
  }

  async function pickFile() {
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: FILE_TYPES,
        copyToCacheDirectory: true,
        multiple: true,
      });
      if (result.canceled || !result.assets?.length) return;
      const items: QueuedFile[] = result.assets.map((asset, idx) => ({
        id: `${Date.now()}-${idx}`,
        uri: asset.uri,
        name: asset.name || `document_${idx + 1}`,
        mimeType: asset.mimeType || 'application/octet-stream',
        isImage: Boolean(asset.mimeType?.startsWith('image/')),
      }));
      addQueuedOrAppend(items);
    } catch {
      Alert.alert(t('common.error'), t('data_migration.pick_error'));
    }
  }

  async function takePhoto(fromCamera: boolean) {
    try {
      if (fromCamera) {
        const permission = await ImagePicker.requestCameraPermissionsAsync();
        if (!permission.granted) {
          Alert.alert(t('common.error'), t('data_migration.camera_denied'));
          return;
        }
      }
      const options: ImagePicker.ImagePickerOptions = {
        mediaTypes: ['images'],
        quality: 0.85,
        allowsMultipleSelection: !fromCamera,
        selectionLimit: 10,
      };
      const result = fromCamera
        ? await ImagePicker.launchCameraAsync(options)
        : await ImagePicker.launchImageLibraryAsync(options);
      if (result.canceled || !result.assets?.length) return;
      const items: QueuedFile[] = result.assets.map((asset, idx) => ({
        id: `${Date.now()}-${idx}`,
        uri: asset.uri,
        name: asset.fileName || `photo_${queuedFiles.length + idx + 1}.jpg`,
        mimeType: asset.mimeType || 'image/jpeg',
        isImage: true,
      }));
      addQueuedOrAppend(items);
    } catch {
      Alert.alert(t('common.error'), t('data_migration.pick_error'));
    }
  }

  const replaceTable = (table: MigrationTable) => {
    setDraft((current) => current && {
      ...current,
      tables: current.tables.map((item) => (item.index === table.index ? table : item)),
    });
  };

  async function changeKind(table: MigrationTable, kind: MigrationKind) {
    if (!draft || table.kind === kind) return;
    setBusyTable(table.index);
    setEditingRow(null);
    setAddingRowTable(null);
    try {
      replaceTable(await dataMigration.setKind(draft.draft_id, table.index, kind));
    } catch (error: any) {
      Alert.alert(t('common.error'), error?.message || t('data_migration.update_error'));
    } finally {
      setBusyTable(null);
    }
  }

  async function changeColumn(table: MigrationTable, field: string, column: string | null) {
    if (!draft) return;
    const mapping = { ...table.mapping };
    if (column) {
      Object.keys(mapping).forEach((key) => { if (mapping[key] === column) delete mapping[key]; });
      mapping[field] = column;
    } else {
      delete mapping[field];
    }
    setBusyTable(table.index);
    try {
      replaceTable(await dataMigration.setMapping(draft.draft_id, table.index, mapping));
    } catch (error: any) {
      Alert.alert(t('common.error'), error?.message || t('data_migration.update_error'));
    } finally {
      setBusyTable(null);
    }
  }

  function startEditRow(tableIndex: number, rowIndex: number, values: Record<string, string>) {
    setAddingRowTable(null);
    setEditingRow({ tableIndex, rowIndex });
    setEditingValues({ ...values });
  }

  async function saveRowEdit(tableIndex: number, rowIndex: number) {
    if (!draft) return;
    setBusyTable(tableIndex);
    try {
      const updated = await dataMigration.updateRow(draft.draft_id, tableIndex, rowIndex, editingValues);
      replaceTable(updated);
      setEditingRow(null);
    } catch (error: any) {
      Alert.alert(t('common.error'), error?.message || t('data_migration.update_error'));
    } finally {
      setBusyTable(null);
    }
  }

  function confirmDeleteRow(tableIndex: number, rowIndex: number) {
    if (!draft) return;
    setBusyTable(tableIndex);
    void dataMigration
      .deleteRow(draft.draft_id, tableIndex, rowIndex)
      .then((updated) => {
        replaceTable(updated);
        if (editingRow?.tableIndex === tableIndex && editingRow?.rowIndex === rowIndex) {
          setEditingRow(null);
        }
      })
      .catch((error: any) => {
        Alert.alert(t('common.error'), error?.message || t('data_migration.update_error'));
      })
      .finally(() => setBusyTable(null));
  }

  function startAddRow(table: MigrationTable) {
    setEditingRow(null);
    const today = new Date().toISOString().slice(0, 10);
    const defaults: Record<string, string> =
      table.kind === 'sales' || table.kind === 'expenses'
        ? { date: table.last_date || today }
        : {};
    setAddingValues(defaults);
    setAddingRowTable(table.index);
  }

  async function saveNewRow(tableIndex: number) {
    if (!draft) return;
    setBusyTable(tableIndex);
    try {
      const updated = await dataMigration.addRow(draft.draft_id, tableIndex, addingValues);
      replaceTable(updated);
      setAddingRowTable(null);
      setAddingValues({});
    } catch (error: any) {
      Alert.alert(t('common.error'), error?.message || t('data_migration.update_error'));
    } finally {
      setBusyTable(null);
    }
  }

  async function runImport() {
    if (!draft) return;
    setStep('importing');
    try {
      const result = await dataMigration.confirm(draft.draft_id, t('data_migration.unnamed_sales_label'));
      setReport(result);
      setImported(true);
      setStep('report');
      loadBatches();
    } catch (error: any) {
      setStep('review');
      Alert.alert(t('data_migration.import_error_title'), error?.message || t('data_migration.import_error'));
    }
  }

  function undo(batch: MigrationBatch) {
    Alert.alert(
      t('data_migration.undo_title'),
      t('data_migration.undo_message', { file: batch.file_name }),
      [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: t('data_migration.undo_confirm'),
          style: 'destructive',
          onPress: async () => {
            setUndoingId(batch.batch_id);
            try {
              const result = await dataMigration.undo(batch.batch_id);
              setImported(true);
              Alert.alert(
                t('data_migration.undo_done_title'),
                [
                  t('data_migration.undo_done', { sales: result.sales_removed, expenses: result.expenses_removed || 0, products: result.products_removed, customers: result.customers_removed || 0 }),
                  result.products_kept ? t('data_migration.undo_kept', { count: result.products_kept }) : '',
                  result.customers_kept ? t('data_migration.undo_customers_kept', { count: result.customers_kept }) : '',
                ].filter(Boolean).join('\n\n'),
              );
              loadBatches();
            } catch (error: any) {
              Alert.alert(t('common.error'), error?.message || t('data_migration.undo_error'));
            } finally {
              setUndoingId(null);
            }
          },
        },
      ],
    );
  }

  const importableTables = (draft?.tables || []).filter((table) => table.kind !== 'ignore');
  const canImport = importableTables.length > 0
    && importableTables.every((table) => table.missing_fields.length === 0)
    && importableTables.some((table) => (table.products_ready || 0) + (table.sales_ready || 0) + (table.expenses_ready || 0) + (table.customers_ready || 0) > 0)
    && busyTable === null
    && !appendingFiles;

  const renderHome = () => (
    <>
      <Text style={styles.lead}>{t('data_migration.intro')}</Text>
      <View style={styles.tips}>
        {['tip_export', 'tip_notebook', 'tip_safe'].map((key) => (
          <View key={key} style={styles.tipRow}>
            <Ionicons name="checkmark-circle" size={18} color={colors.success} />
            <Text style={styles.tipText}>{t(`data_migration.${key}`)}</Text>
          </View>
        ))}
      </View>

      {queuedFiles.length > 0 && (
        <View style={styles.queueBox}>
          <View style={styles.queueHeader}>
            <Text style={styles.sectionTitle}>
              {queuedFiles.length === 1 ? '1 document prêt à analyser' : `${queuedFiles.length} documents prêts à analyser`}
            </Text>
            <TouchableOpacity onPress={() => setQueuedFiles([])}>
              <Text style={[styles.linkText, { color: colors.danger }]}>Tout retirer</Text>
            </TouchableOpacity>
          </View>
          {queuedFiles.map((item) => (
            <View key={item.id} style={styles.queueItem}>
              {item.isImage ? (
                <Image source={{ uri: item.uri }} style={styles.queueThumb} />
              ) : (
                <View style={styles.queueIcon}>
                  <Ionicons name="document-text-outline" size={18} color={colors.primary} />
                </View>
              )}
              <Text style={[styles.cardTitle, styles.flex, { fontSize: FontSize.sm }]} numberOfLines={1}>
                {item.name}
              </Text>
              <TouchableOpacity
                onPress={() => setQueuedFiles((prev) => prev.filter((f) => f.id !== item.id))}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <Ionicons name="close-circle" size={20} color={colors.textMuted} />
              </TouchableOpacity>
            </View>
          ))}
          <TouchableOpacity style={styles.primaryButton} onPress={() => void analyzeFiles(queuedFiles)}>
            <Ionicons name="sparkles-outline" size={20} color="#fff" />
            <Text style={styles.primaryText}>
              {queuedFiles.length === 1 ? 'Analyser ce document' : `Analyser les ${queuedFiles.length} documents`}
            </Text>
          </TouchableOpacity>
        </View>
      )}

      <TouchableOpacity style={queuedFiles.length > 0 ? styles.secondaryButton : styles.primaryButton} onPress={pickFile}>
        <Ionicons name="document-attach-outline" size={20} color={queuedFiles.length > 0 ? colors.primary : '#fff'} />
        <Text style={queuedFiles.length > 0 ? styles.secondaryText : styles.primaryText}>
          {queuedFiles.length > 0 ? 'Ajouter d’autres fichiers (Excel, CSV, PDF)' : t('data_migration.pick_file')}
        </Text>
      </TouchableOpacity>
      <View style={styles.row}>
        <TouchableOpacity style={[styles.secondaryButton, styles.flex]} onPress={() => takePhoto(true)}>
          <Ionicons name="camera-outline" size={18} color={colors.primary} />
          <Text style={styles.secondaryText}>{t('data_migration.take_photo')}</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[styles.secondaryButton, styles.flex]} onPress={() => takePhoto(false)}>
          <Ionicons name="images-outline" size={18} color={colors.primary} />
          <Text style={styles.secondaryText}>
            {queuedFiles.length > 0 ? 'Ajouter des photos' : 'Choisir des photos'}
          </Text>
        </TouchableOpacity>
      </View>
      <Text style={styles.hint}>
        Vous pouvez sélectionner plusieurs photos ou fichiers à la fois (jusqu’à 10 par lot). {t('data_migration.formats')}
      </Text>

      {batches.length > 0 && (
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>{t('data_migration.history_title')}</Text>
          {batches.map((batch) => (
            <View key={batch.batch_id} style={styles.card}>
              <View style={styles.flex}>
                <Text style={styles.cardTitle} numberOfLines={1}>{batch.file_name}</Text>
                <Text style={styles.meta}>
                  {formatDate(batch.created_at)} · {t('data_migration.history_counts', {
                    products: batch.report?.products_created || 0,
                    sales: batch.report?.sales_created || 0,
                    expenses: batch.report?.expenses_created || 0,
                    customers: batch.report?.customers_created || 0,
                  })}
                </Text>
                {batch.status === 'undone' && <Text style={[styles.meta, { color: colors.danger }]}>{t('data_migration.history_undone')}</Text>}
              </View>
              {batch.can_undo && (
                <TouchableOpacity style={styles.undoButton} disabled={undoingId === batch.batch_id} onPress={() => undo(batch)}>
                  {undoingId === batch.batch_id
                    ? <ActivityIndicator size="small" color={colors.danger} />
                    : <Text style={styles.undoText}>{t('data_migration.undo')}</Text>}
                </TouchableOpacity>
              )}
            </View>
          ))}
        </View>
      )}
    </>
  );

  const renderWaiting = (title: string, body: string) => (
    <View style={styles.waiting}>
      <ActivityIndicator size="large" color={colors.primary} />
      <Text style={styles.waitingTitle}>{title}</Text>
      <Text style={styles.hint}>{body}</Text>
    </View>
  );

  const getRowTitle = (kind: Exclude<MigrationKind, 'ignore'>, values: Record<string, string>, idx: number) => {
    if (kind === 'products') return values.name || `Produit #${idx + 1}`;
    if (kind === 'customers') return values.name || `Client #${idx + 1}`;
    if (kind === 'expenses') return values.description || categoryName(values.category || 'other') || `Dépense #${idx + 1}`;
    return values.product_name || values.customer_name || `Vente #${idx + 1}`;
  };

  const renderRowEditor = (table: MigrationTable, fieldsToEdit: string[], values: Record<string, string>, onChange: (field: string, val: string) => void, onSave: () => void, onCancel: () => void, saveLabel: string) => (
    <View style={styles.editorBox}>
      {fieldsToEdit.map((field) => (
        <View key={field} style={styles.editorField}>
          <Text style={styles.editorLabel}>{t(`data_migration.fields.${field}`)}</Text>
          <TextInput
            style={styles.editorInput}
            value={values[field] ?? ''}
            onChangeText={(text) => onChange(field, text)}
            placeholder={t(`data_migration.fields.${field}`)}
            placeholderTextColor={colors.textMuted}
            keyboardType={
              ['quantity', 'purchase_price', 'selling_price', 'unit_price', 'total', 'amount', 'debt'].includes(field)
                ? 'numeric'
                : 'default'
            }
          />
        </View>
      ))}
      <View style={styles.editorActions}>
        <TouchableOpacity style={styles.editorCancelBtn} onPress={onCancel}>
          <Text style={styles.editorCancelText}>{t('common.cancel')}</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.editorSaveBtn} onPress={onSave}>
          <Text style={styles.editorSaveText}>{saveLabel}</Text>
        </TouchableOpacity>
      </View>
    </View>
  );

  const renderTable = (table: MigrationTable) => {
    const busy = busyTable === table.index;
    const fields = table.kind === 'ignore' ? [] : FIELDS[table.kind];
    const editableFields = table.kind === 'ignore' ? [] : EDITABLE_FIELDS[table.kind];
    const editingCols = editingTable === table.index;
    const rows = table.editable_rows || table.preview.map((values, row_index) => ({ row_index, values }));
    const isExpanded = Boolean(expandedTables[table.index]);
    const visibleRows = isExpanded ? rows : rows.slice(0, PREVIEW_INITIAL_LIMIT);

    return (
      <View key={table.index} style={styles.tableCard}>
        <View style={styles.tableHeader}>
          <Ionicons name="grid-outline" size={18} color={colors.primary} />
          <Text style={[styles.cardTitle, styles.flex]} numberOfLines={1}>{table.name}</Text>
          <Text style={styles.meta}>{t('data_migration.rows', { count: table.row_count })}</Text>
        </View>

        <Text style={styles.label}>{t('data_migration.kind_question')}</Text>
        <View style={styles.row}>
          {(['products', 'customers', 'sales', 'expenses', 'ignore'] as MigrationKind[]).map((kind) => (
            <TouchableOpacity
              key={kind}
              disabled={busy}
              onPress={() => changeKind(table, kind)}
              style={[styles.chip, table.kind === kind && styles.chipActive]}
            >
              <Text style={[styles.chipText, table.kind === kind && styles.chipTextActive]}>{t(`data_migration.kind_${kind}`)}</Text>
            </TouchableOpacity>
          ))}
        </View>
        {table.method === 'ai' || table.method === 'ai_document' ? (
          <Text style={styles.aiBadge}>
            <Ionicons name="sparkles" size={12} color={colors.primary} /> {t(table.method === 'ai' ? 'data_migration.recognized_ai' : 'data_migration.read_by_ai')}
          </Text>
        ) : null}

        {!!table.note && table.kind !== 'ignore' && (
          <View style={styles.warningBox}>
            <Ionicons name="information-circle-outline" size={18} color={colors.warning} />
            <Text style={[styles.tipText, { color: colors.text, fontSize: FontSize.xs }]}>{table.note}</Text>
          </View>
        )}

        {busy && <ActivityIndicator style={{ marginVertical: Spacing.sm }} color={colors.primary} />}

        {!busy && table.kind !== 'ignore' && (
          <>
            {table.missing_fields.length > 0 ? (
              <View style={styles.warningBox}>
                <Ionicons name="alert-circle-outline" size={18} color={colors.warning} />
                <Text style={[styles.tipText, { color: colors.warning }]}>
                  {t('data_migration.missing_column', { field: table.missing_fields.map((field) => t(`data_migration.fields.${field}`)).join(', ') })}
                </Text>
              </View>
            ) : table.kind === 'customers' ? (
              <View style={styles.summary}>
                <Text style={styles.summaryLine}>{t('data_migration.customers_ready', { count: table.customers_ready || 0 })}</Text>
                {!!table.debtors && (
                  <Text style={styles.meta}>{t('data_migration.customers_debt', { count: table.debtors, amount: money(table.debt_total) })}</Text>
                )}
                {!!table.merged_lines && <Text style={styles.meta}>{t('data_migration.customers_merged', { count: table.merged_lines })}</Text>}
                {!!table.customers_skipped && <Text style={styles.meta}>{t('data_migration.customers_skipped', { count: table.customers_skipped })}</Text>}
                <Text style={styles.meta}>{t('data_migration.customers_rules')}</Text>
              </View>
            ) : table.kind === 'expenses' ? (
              <View style={styles.summary}>
                <Text style={styles.summaryLine}>{t('data_migration.expenses_ready', { count: table.expenses_ready || 0 })}</Text>
                {!!table.expenses_ready && (
                  <Text style={styles.meta}>
                    {t('data_migration.sales_period', { from: formatDate(table.first_date), to: formatDate(table.last_date), amount: money(table.expenses_total) })}
                  </Text>
                )}
                {(table.categories || []).slice(0, 5).map((item) => (
                  <Text key={item.category} style={styles.meta}>{categoryName(item.category)} : {money(item.amount)}</Text>
                ))}
                {!!table.already_imported && <Text style={styles.meta}>{t('data_migration.already_imported', { count: table.already_imported })}</Text>}
                {!!table.merchandise_total && (
                  <Text style={[styles.meta, { color: colors.info }]}>{t('data_migration.merchandise_warning', { amount: money(table.merchandise_total) })}</Text>
                )}
                <Text style={styles.meta}>{t('data_migration.expenses_rules')}</Text>
              </View>
            ) : table.kind === 'products' ? (
              <View style={styles.summary}>
                <Text style={styles.summaryLine}>{t('data_migration.products_ready', { count: table.products_ready || 0 })}</Text>
                {!!table.products_skipped && <Text style={styles.meta}>{t('data_migration.products_skipped', { count: table.products_skipped })}</Text>}
              </View>
            ) : (
              <View style={styles.summary}>
                <Text style={styles.summaryLine}>{t('data_migration.sales_ready', { count: table.sales_ready || 0 })}</Text>
                {!!table.sales_ready && (
                  <Text style={styles.meta}>
                    {t('data_migration.sales_period', { from: formatDate(table.first_date), to: formatDate(table.last_date), amount: money(table.revenue) })}
                  </Text>
                )}
                {!!table.already_imported && <Text style={styles.meta}>{t('data_migration.already_imported', { count: table.already_imported })}</Text>}
                {!!table.unmatched_lines && (
                  <Text style={styles.meta}>
                    {t('data_migration.unmatched', { count: table.unmatched_lines, names: (table.unmatched_names || []).slice(0, 3).join(', ') })}
                  </Text>
                )}
                <Text style={styles.meta}>{t('data_migration.sales_rules')}</Text>
              </View>
            )}
            {!!table.error_count && (
              <View style={styles.summary}>
                <Text style={[styles.meta, { color: colors.warning }]}>{t('data_migration.rows_rejected', { count: table.error_count })}</Text>
                {(table.errors || []).slice(0, 3).map((error, position) => (
                  <Text key={position} style={styles.meta}>
                    {error.row ? `${t('data_migration.line', { line: error.row })} : ` : ''}{error.error}
                  </Text>
                ))}
              </View>
            )}

            <TouchableOpacity onPress={() => setEditingTable(editingCols ? null : table.index)} style={styles.linkRow}>
              <Ionicons name={editingCols ? 'chevron-up' : 'options-outline'} size={16} color={colors.primary} />
              <Text style={styles.linkText}>{editingCols ? t('data_migration.hide_columns') : t('data_migration.check_columns')}</Text>
            </TouchableOpacity>

            {editingCols && fields.map((field) => (
              <View key={field} style={styles.fieldBlock}>
                <Text style={styles.label}>{t(`data_migration.fields.${field}`)}</Text>
                <View style={styles.wrap}>
                  <TouchableOpacity onPress={() => changeColumn(table, field, null)} style={[styles.smallChip, !table.mapping[field] && styles.chipActive]}>
                    <Text style={[styles.smallChipText, !table.mapping[field] && styles.chipTextActive]}>{t('data_migration.no_column')}</Text>
                  </TouchableOpacity>
                  {table.columns.map((column) => (
                    <TouchableOpacity
                      key={column}
                      disabled={table.method === 'ai_document'}
                      onPress={() => changeColumn(table, field, column)}
                      style={[styles.smallChip, table.mapping[field] === column && styles.chipActive]}
                    >
                      <Text style={[styles.smallChipText, table.mapping[field] === column && styles.chipTextActive]} numberOfLines={1}>
                        {table.method === 'ai_document' ? t(`data_migration.fields.${column}`) : column}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>
            ))}

            <View style={styles.previewSection}>
              <View style={styles.previewHeaderRow}>
                <Text style={styles.label}>
                  Aperçu détaillé ({rows.length}{table.row_count > rows.length ? ` sur ${table.row_count}` : ''})
                </Text>
                <TouchableOpacity onPress={() => startAddRow(table)} style={styles.addRowBtn}>
                  <Ionicons name="add-circle-outline" size={16} color={colors.primary} />
                  <Text style={styles.addRowText}>Ajouter une ligne</Text>
                </TouchableOpacity>
              </View>

              {addingRowTable === table.index && renderRowEditor(
                table,
                editableFields,
                addingValues,
                (field, val) => setAddingValues((prev) => ({ ...prev, [field]: val })),
                () => void saveNewRow(table.index),
                () => setAddingRowTable(null),
                'Ajouter',
              )}

              {visibleRows.map(({ row_index, values }) => {
                const isEditingThis = editingRow?.tableIndex === table.index && editingRow?.rowIndex === row_index;
                const detailFields = fields.filter((field) => values[field]);
                return (
                  <View key={row_index} style={styles.itemCard}>
                    <View style={styles.itemCardHead}>
                      <Text style={styles.itemCardTitle} numberOfLines={2}>
                        {getRowTitle(table.kind as Exclude<MigrationKind, 'ignore'>, values, row_index)}
                      </Text>
                      <View style={styles.itemCardActions}>
                        <TouchableOpacity
                          onPress={() => startEditRow(table.index, row_index, values)}
                          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                          accessibilityLabel="Modifier cette ligne"
                        >
                          <Ionicons name="create-outline" size={18} color={colors.primary} />
                        </TouchableOpacity>
                        <TouchableOpacity
                          onPress={() => confirmDeleteRow(table.index, row_index)}
                          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                          accessibilityLabel="Retirer cette ligne"
                        >
                          <Ionicons name="trash-outline" size={18} color={colors.danger} />
                        </TouchableOpacity>
                      </View>
                    </View>

                    {isEditingThis ? (
                      renderRowEditor(
                        table,
                        editableFields,
                        editingValues,
                        (field, val) => setEditingValues((prev) => ({ ...prev, [field]: val })),
                        () => void saveRowEdit(table.index, row_index),
                        () => setEditingRow(null),
                        'Enregistrer',
                      )
                    ) : (
                      <View style={styles.itemPillGrid}>
                        {detailFields.map((field) => (
                          <View key={field} style={styles.itemPill}>
                            <Text style={styles.itemPillLabel}>{t(`data_migration.fields.${field}`)} : </Text>
                            <Text style={styles.itemPillValue}>{values[field]}</Text>
                          </View>
                        ))}
                      </View>
                    )}
                  </View>
                );
              })}

              {rows.length > PREVIEW_INITIAL_LIMIT && (
                <TouchableOpacity
                  onPress={() => setExpandedTables((prev) => ({ ...prev, [table.index]: !isExpanded }))}
                  style={styles.expandBtn}
                >
                  <Ionicons name={isExpanded ? 'chevron-up' : 'chevron-down'} size={16} color={colors.primary} />
                  <Text style={styles.linkText}>
                    {isExpanded ? 'Afficher moins' : `Voir les ${rows.length} lignes`}
                  </Text>
                </TouchableOpacity>
              )}
            </View>
          </>
        )}
      </View>
    );
  };

  const renderReview = () => (
    <>
      <Text style={styles.lead}>{t('data_migration.review_intro', { file: draft?.file_name })}</Text>
      {!!draft?.warnings?.length && (
        <View style={[styles.warningBox, { marginBottom: Spacing.md }]}>
          <Ionicons name="alert-circle-outline" size={18} color={colors.warning} />
          <View style={styles.flex}>
            {draft.warnings.map((w, idx) => (
              <Text key={idx} style={[styles.tipText, { color: colors.warning, fontSize: FontSize.xs }]}>{w}</Text>
            ))}
          </View>
        </View>
      )}
      {(draft?.tables || []).map(renderTable)}

      <View style={[styles.row, { marginBottom: Spacing.xs }]}>
        <TouchableOpacity style={[styles.secondaryButton, styles.flex]} disabled={appendingFiles} onPress={() => takePhoto(false)}>
          <Ionicons name="images-outline" size={18} color={colors.primary} />
          <Text style={styles.secondaryText}>+ Ajouter des photos</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[styles.secondaryButton, styles.flex]} disabled={appendingFiles} onPress={pickFile}>
          <Ionicons name="document-attach-outline" size={18} color={colors.primary} />
          <Text style={styles.secondaryText}>+ Ajouter un fichier</Text>
        </TouchableOpacity>
      </View>
      {appendingFiles && (
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 6 }}>
          <ActivityIndicator size="small" color={colors.primary} />
          <Text style={styles.meta}>Analyse des documents supplémentaires…</Text>
        </View>
      )}

      <TouchableOpacity style={[styles.primaryButton, !canImport && styles.disabled]} disabled={!canImport} onPress={runImport}>
        <Ionicons name="cloud-download-outline" size={20} color="#fff" />
        <Text style={styles.primaryText}>{t('data_migration.import_button')}</Text>
      </TouchableOpacity>
      <Text style={styles.hint}>{t('data_migration.undo_hint')}</Text>
      <TouchableOpacity style={styles.secondaryButton} onPress={() => setStep('home')}>
        <Text style={styles.secondaryText}>{t('data_migration.other_file')}</Text>
      </TouchableOpacity>
    </>
  );

  const renderReport = () => (
    <>
      <View style={styles.doneIcon}>
        <Ionicons name="checkmark-circle" size={56} color={colors.success} />
      </View>
      <Text style={styles.waitingTitle}>{t('data_migration.done_title')}</Text>
      <View style={styles.summary}>
        {!!report?.products_created && <Text style={styles.summaryLine}>{t('data_migration.done_products', { count: report.products_created })}</Text>}
        {!!report?.sales_created && (
          <Text style={styles.summaryLine}>
            {t('data_migration.done_sales', { count: report.sales_created, from: formatDate(report.first_date), to: formatDate(report.last_date), amount: money(report.revenue) })}
          </Text>
        )}
        {!!report?.customers_created && (
          <Text style={styles.summaryLine}>
            {t('data_migration.done_customers', { count: report.customers_created, debtors: report.debtors || 0, amount: money(report.debt_total) })}
          </Text>
        )}
        {!!report?.sales_linked_to_customers && <Text style={styles.meta}>{t('data_migration.done_sales_linked', { count: report.sales_linked_to_customers })}</Text>}
        {!!report?.customers_skipped && <Text style={styles.meta}>{t('data_migration.customers_skipped', { count: report.customers_skipped })}</Text>}
        {!!report?.expenses_created && (
          <Text style={styles.summaryLine}>
            {t('data_migration.done_expenses', { count: report.expenses_created, from: formatDate(report.expenses_first_date), to: formatDate(report.expenses_last_date), amount: money(report.expenses_total) })}
          </Text>
        )}
        {!!report?.products_skipped && <Text style={styles.meta}>{t('data_migration.products_skipped', { count: report.products_skipped })}</Text>}
        {!!report?.expenses_already_imported && <Text style={styles.meta}>{t('data_migration.already_imported', { count: report.expenses_already_imported })}</Text>}
        {!!report?.sales_already_imported && <Text style={styles.meta}>{t('data_migration.already_imported', { count: report.sales_already_imported })}</Text>}
        {!!report?.error_count && <Text style={[styles.meta, { color: colors.warning }]}>{t('data_migration.rows_rejected', { count: report.error_count })}</Text>}
        {(report?.errors || []).slice(0, 8).map((error, position) => (
          <Text key={position} style={styles.meta}>
            {error.table}{error.row ? `, ${t('data_migration.line', { line: error.row })}` : ''} : {error.error}
          </Text>
        ))}
        {!!report?.unmatched_names?.length && (
          <Text style={styles.meta}>{t('data_migration.done_unmatched', { names: report.unmatched_names.slice(0, 5).join(', ') })}</Text>
        )}
      </View>
      <Text style={styles.hint}>{t('data_migration.undo_hint')}</Text>
      <TouchableOpacity style={styles.primaryButton} onPress={close}>
        <Text style={styles.primaryText}>{t('data_migration.finish')}</Text>
      </TouchableOpacity>
      <TouchableOpacity style={styles.secondaryButton} onPress={() => setStep('home')}>
        <Text style={styles.secondaryText}>{t('data_migration.add_another')}</Text>
      </TouchableOpacity>
    </>
  );

  if (!visible) return null;

  return (
    <KeyboardAwareModal visible={visible} onClose={confirmClose} backgroundColor={colors.bgMid} maxHeightRatio={0.95}>
      <View style={styles.header}>
        <Text style={styles.title}>{t('data_migration.title')}</Text>
        <TouchableOpacity onPress={confirmClose} disabled={step === 'analyzing' || step === 'importing' || appendingFiles} accessibilityLabel={t('common.close')}>
          <Ionicons name="close" size={24} color={colors.text} />
        </TouchableOpacity>
      </View>
      {step === 'home' && renderHome()}
      {step === 'analyzing' && renderWaiting(t('data_migration.analyzing_title'), t('data_migration.analyzing_body'))}
      {step === 'review' && renderReview()}
      {step === 'importing' && renderWaiting(t('data_migration.importing_title'), t('data_migration.importing_body'))}
      {step === 'report' && renderReport()}
    </KeyboardAwareModal>
  );
}

const getStyles = (colors: any) => StyleSheet.create({
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: Spacing.md },
  title: { fontSize: FontSize.lg, fontWeight: '700', color: colors.text, flex: 1, marginRight: Spacing.sm },
  lead: { fontSize: FontSize.sm, color: colors.textSecondary || colors.textMuted, lineHeight: 20, marginBottom: Spacing.md },
  tips: { gap: Spacing.sm, marginBottom: Spacing.lg },
  tipRow: { flexDirection: 'row', gap: Spacing.sm, alignItems: 'flex-start' },
  tipText: { flex: 1, fontSize: FontSize.sm, color: colors.text, lineHeight: 20 },
  row: { flexDirection: 'row', gap: Spacing.sm, flexWrap: 'wrap' },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  flex: { flex: 1 },
  queueBox: {
    padding: Spacing.md,
    borderRadius: BorderRadius.md,
    backgroundColor: colors.bgLight,
    borderWidth: 1,
    borderColor: colors.primary + '50',
    marginBottom: Spacing.sm,
    gap: Spacing.xs + 2,
  },
  queueHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 },
  queueItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    paddingVertical: 6,
    paddingHorizontal: Spacing.sm,
    borderRadius: BorderRadius.sm,
    backgroundColor: colors.bgMid,
    borderWidth: 1,
    borderColor: colors.divider,
  },
  queueThumb: { width: 32, height: 32, borderRadius: 6, backgroundColor: colors.bgLight },
  queueIcon: { width: 32, height: 32, borderRadius: 6, backgroundColor: colors.primary + '15', alignItems: 'center', justifyContent: 'center' },
  primaryButton: {
    backgroundColor: colors.primary, flexDirection: 'row', gap: Spacing.sm, alignItems: 'center', justifyContent: 'center',
    paddingVertical: Spacing.md, borderRadius: BorderRadius.md, marginTop: Spacing.sm,
  },
  primaryText: { color: '#fff', fontSize: FontSize.md, fontWeight: '700' },
  secondaryButton: {
    flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.primary,
    paddingVertical: Spacing.sm + 2, paddingHorizontal: Spacing.sm, borderRadius: BorderRadius.md, marginTop: Spacing.sm,
  },
  secondaryText: { color: colors.primary, fontSize: FontSize.sm, fontWeight: '600', textAlign: 'center' },
  disabled: { opacity: 0.5 },
  hint: { fontSize: FontSize.xs, color: colors.textMuted, marginTop: Spacing.sm, lineHeight: 18, textAlign: 'center' },
  section: { marginTop: Spacing.lg, gap: Spacing.sm },
  sectionTitle: { fontSize: FontSize.md, fontWeight: '700', color: colors.text },
  card: {
    flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, padding: Spacing.md, borderRadius: BorderRadius.md,
    backgroundColor: colors.bgLight, borderWidth: 1, borderColor: colors.divider,
  },
  cardTitle: { fontSize: FontSize.md, fontWeight: '600', color: colors.text },
  meta: { fontSize: FontSize.xs, color: colors.textMuted, lineHeight: 18, marginTop: 2 },
  undoButton: { paddingVertical: 6, paddingHorizontal: Spacing.sm, borderRadius: BorderRadius.sm, borderWidth: 1, borderColor: colors.danger },
  undoText: { color: colors.danger, fontSize: FontSize.xs, fontWeight: '700' },
  waiting: { alignItems: 'center', paddingVertical: Spacing.xl, gap: Spacing.sm },
  waitingTitle: { fontSize: FontSize.md, fontWeight: '700', color: colors.text, textAlign: 'center' },
  tableCard: {
    padding: Spacing.md, borderRadius: BorderRadius.md, backgroundColor: colors.bgLight, borderWidth: 1,
    borderColor: colors.divider, marginBottom: Spacing.md, gap: 6,
  },
  tableHeader: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  label: { fontSize: FontSize.xs, fontWeight: '700', color: colors.textSecondary || colors.textMuted, marginTop: 4 },
  chip: { paddingVertical: 6, paddingHorizontal: Spacing.md, borderRadius: BorderRadius.full, borderWidth: 1, borderColor: colors.divider },
  chipActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  chipText: { fontSize: FontSize.sm, color: colors.text },
  chipTextActive: { color: '#fff', fontWeight: '700' },
  smallChip: { paddingVertical: 4, paddingHorizontal: Spacing.sm, borderRadius: BorderRadius.full, borderWidth: 1, borderColor: colors.divider, maxWidth: 180 },
  smallChipText: { fontSize: FontSize.xs, color: colors.text },
  aiBadge: { fontSize: FontSize.xs, color: colors.primary, fontWeight: '600' },
  warningBox: { flexDirection: 'row', gap: Spacing.sm, alignItems: 'flex-start', padding: Spacing.sm, borderRadius: BorderRadius.sm, backgroundColor: colors.warning + '18' },
  summary: { gap: 2, marginTop: 4 },
  summaryLine: { fontSize: FontSize.sm, fontWeight: '700', color: colors.text },
  linkRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4, paddingVertical: 4 },
  linkText: { color: colors.primary, fontSize: FontSize.sm, fontWeight: '600' },
  fieldBlock: { gap: 4 },
  previewSection: { marginTop: 6, gap: Spacing.xs + 2 },
  previewHeaderRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  addRowBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 4 },
  addRowText: { color: colors.primary, fontSize: FontSize.xs, fontWeight: '700' },
  itemCard: {
    padding: Spacing.sm + 2,
    borderRadius: BorderRadius.sm,
    backgroundColor: colors.bgMid,
    borderWidth: 1,
    borderColor: colors.divider,
    gap: 6,
  },
  itemCardHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: Spacing.sm },
  itemCardTitle: { flex: 1, fontSize: FontSize.sm, fontWeight: '700', color: colors.text },
  itemCardActions: { flexDirection: 'row', gap: Spacing.md, alignItems: 'center', flexShrink: 0 },
  itemPillGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  itemPill: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingVertical: 3,
    paddingHorizontal: 8,
    borderRadius: BorderRadius.sm,
    backgroundColor: colors.bgLight,
    borderWidth: 1,
    borderColor: colors.divider,
  },
  itemPillLabel: { fontSize: FontSize.xs, color: colors.textMuted },
  itemPillValue: { fontSize: FontSize.xs, fontWeight: '600', color: colors.text },
  editorBox: {
    marginTop: 6,
    padding: Spacing.sm,
    borderRadius: BorderRadius.sm,
    backgroundColor: colors.bgLight,
    borderWidth: 1,
    borderColor: colors.primary + '45',
    gap: Spacing.xs + 2,
  },
  editorField: { gap: 3 },
  editorLabel: { fontSize: FontSize.xs, fontWeight: '600', color: colors.textMuted },
  editorInput: {
    backgroundColor: colors.bgMid,
    color: colors.text,
    borderWidth: 1,
    borderColor: colors.divider,
    borderRadius: BorderRadius.sm,
    paddingHorizontal: Spacing.sm,
    paddingVertical: 7,
    fontSize: FontSize.sm,
  },
  editorActions: { flexDirection: 'row', gap: Spacing.sm, marginTop: 4 },
  editorCancelBtn: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: BorderRadius.sm,
    borderWidth: 1,
    borderColor: colors.divider,
    alignItems: 'center',
  },
  editorCancelText: { fontSize: FontSize.sm, color: colors.text, fontWeight: '600' },
  editorSaveBtn: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: BorderRadius.sm,
    backgroundColor: colors.primary,
    alignItems: 'center',
  },
  editorSaveText: { fontSize: FontSize.sm, color: '#fff', fontWeight: '700' },
  expandBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 8 },
  doneIcon: { alignItems: 'center', marginBottom: Spacing.sm },
});
