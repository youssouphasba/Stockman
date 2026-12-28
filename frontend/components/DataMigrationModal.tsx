// Reprise des données d'un ancien logiciel, d'un cahier, de captures d'écran ou d'une dictée vocale :
// produits (et variantes), fournisseurs, clients et dettes, ventes et dépenses.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { useAudioRecorder, requestRecordingPermissionsAsync, setAudioModeAsync, RecordingPresets } from 'expo-audio';
import { useTranslation } from 'react-i18next';
import KeyboardAwareModal from './KeyboardAwareModal';
import { useTheme } from '../contexts/ThemeContext';
import { useAuth } from '../contexts/AuthContext';
import {
  ai,
  dataMigration,
  getToken,
  MigrationBatch,
  MigrationDraft,
  MigrationKind,
  MigrationReport,
  MigrationTable,
  WebsiteImportJob,
} from '../services/api';
import { BorderRadius, FontSize, Spacing } from '../constants/theme';
import { formatUserCurrency } from '../utils/format';

export type MigrationQueuedFile = {
  id: string;
  uri: string;
  name: string;
  mimeType: string;
  isImage: boolean;
};

type Props = {
  visible: boolean;
  onClose: () => void;
  onImported?: () => void;
  initialFiles?: MigrationQueuedFile[];
  initialMode?: 'home' | 'website';
  initialWebsiteUrl?: string;
  initialDraft?: MigrationDraft | null;
};

type Step = 'home' | 'analyzing' | 'review' | 'importing' | 'report';

const FILE_TYPES = [
  'text/csv',
  'text/comma-separated-values',
  'text/tab-separated-values',
  'text/plain',
  'application/vnd.ms-excel',
  'application/vnd.ms-excel.sheet.binary.macroEnabled.12',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.oasis.opendocument.spreadsheet',
  'application/pdf',
  'image/*',
  'application/octet-stream',
];

const FIELDS: Record<Exclude<MigrationKind, 'ignore'>, string[]> = {
  products: [
    'name', 'sku', 'barcode', 'quantity', 'purchase_price', 'selling_price', 'compare_at_price',
    'category_name', 'subcategory', 'unit', 'weight_kg', 'min_stock', 'tax_rate', 'plu_code', 'image_url',
    'variant_name', 'option1_name', 'option1_value', 'option2_name', 'option2_value',
    'option3_name', 'option3_value', 'description',
  ],
  suppliers: ['name', 'phone', 'email', 'address', 'contact_name', 'products_supplied', 'payment_conditions', 'delivery_delay', 'balance_due', 'notes'],
  customers: ['name', 'phone', 'email', 'address', 'debt', 'debt_date', 'credit_balance', 'loyalty_points', 'category', 'notes'],
  sales: ['date', 'time', 'reference', 'product_name', 'quantity', 'unit_price', 'total', 'purchase_price', 'payment_method', 'customer_name'],
  expenses: ['date', 'amount', 'category', 'description', 'reference'],
};

const EDITABLE_FIELDS: Record<Exclude<MigrationKind, 'ignore'>, string[]> = {
  products: ['name', 'quantity', 'selling_price', 'purchase_price', 'unit', 'category_name', 'sku', 'barcode', 'tax_rate', 'plu_code'],
  suppliers: ['name', 'phone', 'email', 'contact_name', 'balance_due', 'products_supplied', 'payment_conditions', 'notes'],
  customers: ['name', 'phone', 'email', 'debt', 'debt_date', 'credit_balance', 'loyalty_points', 'address', 'category', 'notes'],
  sales: ['product_name', 'quantity', 'unit_price', 'total', 'date', 'payment_method', 'customer_name'],
  expenses: ['description', 'amount', 'category', 'date', 'reference'],
};

const EXPORT_GUIDES = [
  {
    name: 'Loyverse',
    steps: [
      'Back Office Loyverse > Articles > Liste d’articles.',
      'Appuyez sur « Exporter » (CSV avec variantes, codes-barres et coûts).',
      'Pour les clients ou tickets : Clients > Exporter ou Rapports > Reçus > Exporter.',
    ],
  },
  {
    name: 'SumUp',
    steps: [
      'Tableau de bord SumUp > Articles.',
      'Menu « Plus » > « Exporter les articles » (.xlsx ou .csv).',
      'Pour les ventes : Ventes > Exporter les transactions.',
    ],
  },
  {
    name: 'Zettle',
    steps: [
      'my.zettle.com > Produits.',
      'Cliquez sur « Exporter » (variantes et TVA incluses).',
      'Pour les ventes : Rapports > Exporter en Excel.',
    ],
  },
  {
    name: 'Square',
    steps: [
      'Tableau de bord Square > Articles > Catalogue.',
      'Actions > « Exporter le catalogue » (.csv ou .xlsx).',
      'Les variations et codes GTIN sont reconnus automatiquement.',
    ],
  },
  {
    name: 'Shopify / WooCommerce',
    steps: [
      'Shopify : Produits > Exporter > Tous les produits (CSV).',
      'WooCommerce : Produits > Tous les produits > Exporter.',
      'Les images HTTPS, variantes, prix et stocks sont repris automatiquement.',
    ],
  },
  {
    name: 'Cahier / WhatsApp',
    steps: [
      'Photographiez votre cahier ou copiez vos messages WhatsApp.',
      'Jusqu’à 10 photos d’un coup, ou utilisez la dictée vocale.',
      'Relisez chaque montant avant de valider l’import.',
    ],
  },
];

const PREVIEW_INITIAL_LIMIT = 10;

export default function DataMigrationModal({ visible, onClose, onImported, initialFiles, initialMode = 'home', initialWebsiteUrl = '', initialDraft = null }: Props) {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
  const { user } = useAuth();
  const styles = getStyles(colors);
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const autoAnalyzedRef = useRef(false);
  const websitePollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const [step, setStep] = useState<Step>('home');
  const [queuedFiles, setQueuedFiles] = useState<MigrationQueuedFile[]>([]);
  const [draft, setDraft] = useState<MigrationDraft | null>(null);
  const [report, setReport] = useState<MigrationReport | null>(null);
  const [batches, setBatches] = useState<MigrationBatch[]>([]);
  const [busyTable, setBusyTable] = useState<number | null>(null);
  const [enrichingTable, setEnrichingTable] = useState<number | null>(null);
  const [editingTable, setEditingTable] = useState<number | null>(null);
  const [expandedTables, setExpandedTables] = useState<Record<number, boolean>>({});
  const [errorsOnlyTables, setErrorsOnlyTables] = useState<Record<number, boolean>>({});
  const [extraRowsByTable, setExtraRowsByTable] = useState<Record<number, { row_index: number; values: Record<string, string> }[]>>({});
  const [editingRow, setEditingRow] = useState<{ tableIndex: number; rowIndex: number } | null>(null);
  const [editingValues, setEditingValues] = useState<Record<string, string>>({});
  const [addingRowTable, setAddingRowTable] = useState<number | null>(null);
  const [addingValues, setAddingValues] = useState<Record<string, string>>({});
  const [appendingFiles, setAppendingFiles] = useState(false);
  const [undoingId, setUndoingId] = useState<string | null>(null);
  const [imported, setImported] = useState(false);

  // Outils gratuits : texte / dictée vocale, modèle Excel, guides d'export
  const [showTextPanel, setShowTextPanel] = useState(false);
  const [freeText, setFreeText] = useState('');
  const [isRecording, setIsRecording] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [downloadingTemplate, setDownloadingTemplate] = useState(false);
  const [showGuides, setShowGuides] = useState(false);

  // Import automatique depuis un site web externe
  const [showWebsitePanel, setShowWebsitePanel] = useState(false);
  const [websiteUrl, setWebsiteUrl] = useState('');
  const [websiteDefaultQty, setWebsiteDefaultQty] = useState('1');
  const [websiteCreateCollections, setWebsiteCreateCollections] = useState(true);
  const [websitePreserveStock, setWebsitePreserveStock] = useState(true);
  const [websiteOwnerConfirmed, setWebsiteOwnerConfirmed] = useState(false);
  const [websiteStarting, setWebsiteStarting] = useState(false);
  const [websiteJob, setWebsiteJob] = useState<WebsiteImportJob | null>(null);
  const [websiteError, setWebsiteError] = useState<string | null>(null);
  const [websiteBlocked, setWebsiteBlocked] = useState(false);

  const stopWebsitePolling = useCallback(() => {
    if (websitePollRef.current) {
      clearInterval(websitePollRef.current);
      websitePollRef.current = null;
    }
  }, []);

  const money = (amount?: number) => formatUserCurrency(amount || 0, user);
  const categoryName = (category: string) => t(`accounting.expenses_categories.${category}`, { defaultValue: category });
  const fieldLabel = (field: string) => t(`data_migration.fields.${field}`, { defaultValue: field });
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

  const buildFormData = (files: MigrationQueuedFile[]) => {
    const formData = new FormData();
    files.forEach((item) => {
      // @ts-ignore format attendu par React Native pour l'envoi de fichiers multiples
      formData.append('files', { uri: item.uri, name: item.name, type: item.mimeType || 'application/octet-stream' });
    });
    return formData;
  };

  const analyzeFiles = useCallback(async (filesToAnalyze: MigrationQueuedFile[]) => {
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
      setErrorsOnlyTables({});
      setExtraRowsByTable({});
      setStep('review');
    } catch (error: any) {
      setStep('home');
      Alert.alert(t('data_migration.analyze_error_title'), error?.message || t('data_migration.analyze_error'));
    }
  }, [t]);

  useEffect(() => {
    if (!visible) {
      autoAnalyzedRef.current = false;
      stopWebsitePolling();
      return;
    }
    stopWebsitePolling();
    setStep('home');
    setQueuedFiles([]);
    setDraft(null);
    setReport(null);
    setEditingTable(null);
    setExpandedTables({});
    setErrorsOnlyTables({});
    setExtraRowsByTable({});
    setEditingRow(null);
    setAddingRowTable(null);
    setAppendingFiles(false);
    setImported(false);
    setShowTextPanel(false);
    setFreeText('');
    setShowWebsitePanel(initialMode === 'website');
    setWebsiteUrl(initialWebsiteUrl || '');
    setWebsiteDefaultQty('1');
    setWebsiteCreateCollections(true);
    setWebsitePreserveStock(true);
    setWebsiteOwnerConfirmed(false);
    setWebsiteStarting(false);
    setWebsiteJob(null);
    setWebsiteError(null);
    setWebsiteBlocked(false);
    void loadBatches();
    if (initialDraft) {
      setDraft(initialDraft);
      setShowWebsitePanel(false);
      setStep('review');
    } else if (initialFiles && initialFiles.length > 0 && !autoAnalyzedRef.current) {
      autoAnalyzedRef.current = true;
      void analyzeFiles(initialFiles);
    }
  }, [visible, loadBatches, initialFiles, initialMode, initialWebsiteUrl, initialDraft, analyzeFiles, stopWebsitePolling]);

  useEffect(() => () => stopWebsitePolling(), [stopWebsitePolling]);

  const close = () => {
    if ((step === 'analyzing' && !websiteJob) || step === 'importing' || appendingFiles) return;
    stopWebsitePolling();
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

  const waitForRecordingUri = async () => {
    for (let attempt = 0; attempt < 8; attempt++) {
      const uri = recorder.uri;
      if (uri) return uri;
      await new Promise((resolve) => setTimeout(resolve, 120));
    }
    return null;
  };

  async function toggleRecording() {
    if (isRecording) {
      setIsRecording(false);
      setIsTranscribing(true);
      try {
        await recorder.stop();
        const uri = await waitForRecordingUri();
        if (!uri) throw new Error('Audio introuvable');
        const base64 = await FileSystem.readAsStringAsync(uri, {
          encoding: FileSystem.EncodingType.Base64,
        });
        const res = await ai.voiceToText(base64, i18n.language || 'fr');
        if (res.transcription) {
          setFreeText((prev) => (prev ? `${prev}\n${res.transcription}` : res.transcription));
          setShowTextPanel(true);
        }
      } catch (err: any) {
        Alert.alert(t('common.error'), err?.message || 'Transcription vocale impossible pour le moment.');
      } finally {
        setIsTranscribing(false);
        await setAudioModeAsync({ allowsRecording: false }).catch(() => {});
      }
      return;
    }

    try {
      const { status } = await requestRecordingPermissionsAsync();
      if (status !== 'granted') {
        Alert.alert(t('common.error'), 'Autorisez le micro pour utiliser la dictée vocale.');
        return;
      }
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.record();
      setIsRecording(true);
    } catch {
      Alert.alert(t('common.error'), "Impossible de démarrer l'enregistrement vocal.");
    }
  }

  async function analyzeFreeText() {
    const trimmed = freeText.trim();
    if (!trimmed) return;
    const isAppending = step === 'review' && Boolean(draft);
    if (isAppending) {
      setAppendingFiles(true);
    } else {
      setStep('analyzing');
    }
    try {
      const result = await dataMigration.analyzeText(trimmed, isAppending ? draft?.draft_id : undefined);
      setDraft(result);
      setFreeText('');
      setShowTextPanel(false);
      setEditingRow(null);
      setAddingRowTable(null);
      setStep('review');
    } catch (error: any) {
      if (isAppending) {
        Alert.alert(t('data_migration.analyze_error_title'), error?.message || t('data_migration.analyze_error'));
      } else {
        setStep('home');
        Alert.alert(t('data_migration.analyze_error_title'), error?.message || t('data_migration.analyze_error'));
      }
    } finally {
      setAppendingFiles(false);
    }
  }

  async function downloadTemplate() {
    setDownloadingTemplate(true);
    try {
      const token = await getToken();
      const baseDir = FileSystem.cacheDirectory || FileSystem.documentDirectory;
      if (!baseDir) throw new Error('Stockage local indisponible.');
      const targetUri = `${baseDir}modele_reprise_stockman.xlsx`;
      const dl = await FileSystem.downloadAsync(dataMigration.templateUrl(), targetUri, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (dl.status < 200 || dl.status >= 300) {
        throw new Error('Téléchargement du modèle impossible.');
      }
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(dl.uri, {
          mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          dialogTitle: 'Modèle Excel Stockman',
        });
      } else {
        Alert.alert('Modèle téléchargé', dl.uri);
      }
    } catch (err: any) {
      Alert.alert(t('common.error'), err?.message || 'Téléchargement du modèle impossible.');
    } finally {
      setDownloadingTemplate(false);
    }
  }

  async function appendFilesToDraft(filesToAdd: MigrationQueuedFile[]) {
    if (!draft || filesToAdd.length === 0) return;
    setAppendingFiles(true);
    try {
      const updated = await dataMigration.append(draft.draft_id, buildFormData(filesToAdd));
      setDraft(updated);
      setEditingRow(null);
      setAddingRowTable(null);
      setExtraRowsByTable({});
    } catch (error: any) {
      Alert.alert(t('data_migration.analyze_error_title'), error?.message || t('data_migration.analyze_error'));
    } finally {
      setAppendingFiles(false);
    }
  }

  function addQueuedOrAppend(items: MigrationQueuedFile[]) {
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
      const items: MigrationQueuedFile[] = result.assets.map((asset, idx) => ({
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
      const items: MigrationQueuedFile[] = result.assets.map((asset, idx) => ({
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
    setExtraRowsByTable((prev) => {
      if (!prev[table.index]) return prev;
      const copy = { ...prev };
      delete copy[table.index];
      return copy;
    });
  };

  async function changeKind(table: MigrationTable, kind: MigrationKind) {
    if (!draft || table.kind === kind) return;
    setBusyTable(table.index);
    setEditingRow(null);
    setAddingRowTable(null);
    setErrorsOnlyTables((prev) => ({ ...prev, [table.index]: false }));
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

  const pollWebsiteJob = useCallback((jobId: string) => {
    stopWebsitePolling();
    const check = async () => {
      try {
        const job = await dataMigration.getWebsiteJob(jobId);
        setWebsiteJob(job);
        if (job.status === 'completed' && job.draft) {
          stopWebsitePolling();
          setDraft(job.draft);
          setShowWebsitePanel(false);
          setWebsiteJob(null);
          setEditingTable(null);
          setEditingRow(null);
          setAddingRowTable(null);
          setExpandedTables({});
          setErrorsOnlyTables({});
          setExtraRowsByTable({});
          setStep('review');
        } else if (job.status === 'failed') {
          stopWebsitePolling();
          setWebsiteError(job.error || "L'analyse de ce site n'a pas abouti.");
          setWebsiteBlocked(Boolean(job.blocked));
          setWebsiteJob(null);
          setShowWebsitePanel(true);
          setStep('home');
        }
      } catch (err: any) {
        stopWebsitePolling();
        setWebsiteError(err?.message || "Impossible de suivre l'analyse du site.");
        setWebsiteBlocked(false);
        setWebsiteJob(null);
        setShowWebsitePanel(true);
        setStep('home');
      }
    };
    void check();
    websitePollRef.current = setInterval(() => void check(), 2000);
  }, [stopWebsitePolling]);

  async function startWebsiteImport() {
    const trimmedUrl = websiteUrl.trim();
    if (!trimmedUrl) {
      setWebsiteError('Saisissez l’adresse de votre site web (exemple : https://maboutique.com).');
      setWebsiteBlocked(false);
      return;
    }
    if (!websiteOwnerConfirmed) {
      setWebsiteError('Confirmez que vous êtes propriétaire ou autorisé à importer les produits de ce site.');
      setWebsiteBlocked(false);
      return;
    }
    const trimmedQty = websiteDefaultQty.trim().replace(',', '.');
    const parsedQty = trimmedQty === '' ? 1 : Number(trimmedQty);
    const defaultQty = Number.isFinite(parsedQty) && parsedQty >= 0 ? parsedQty : 1;
    setWebsiteStarting(true);
    setWebsiteError(null);
    setWebsiteBlocked(false);
    try {
      const started = await dataMigration.analyzeWebsite({
        url: trimmedUrl,
        default_in_stock_qty: defaultQty,
        default_out_of_stock_qty: 0,
        create_collections: websiteCreateCollections,
        preserve_stock_on_update: websitePreserveStock,
        duplicate_mode: 'skip',
        owner_confirmed: true,
        draft_id: step === 'review' && draft ? draft.draft_id : undefined,
      });
      setWebsiteJob({
        job_id: started.job_id,
        status: 'running',
        source_url: started.normalized_url,
        stage: 'Connexion au site…',
      });
      setStep('analyzing');
      pollWebsiteJob(started.job_id);
    } catch (err: any) {
      setWebsiteError(err?.message || "Impossible de lancer l'analyse de ce site.");
      setWebsiteBlocked(false);
    } finally {
      setWebsiteStarting(false);
    }
  }

  async function changeOption(
    table: MigrationTable,
    options: { duplicate_mode?: 'skip' | 'update'; preserve_stock_on_update?: boolean; import_negative_debt_as_credit?: boolean },
  ) {
    if (!draft) return;
    setBusyTable(table.index);
    try {
      replaceTable(await dataMigration.setOptions(draft.draft_id, table.index, options));
    } catch (error: any) {
      Alert.alert(t('common.error'), error?.message || t('data_migration.update_error'));
    } finally {
      setBusyTable(null);
    }
  }

  async function enrichBarcodes(table: MigrationTable) {
    if (!draft) return;
    setEnrichingTable(table.index);
    try {
      const updated = await dataMigration.enrichBarcodes(draft.draft_id, table.index);
      replaceTable(updated);
      const count = updated.enriched_count || 0;
      Alert.alert(
        'Enrichissement terminé',
        count > 0
          ? `${count} fiche(s) produit enrichie(s) à partir du code-barres.`
          : 'Aucune nouvelle fiche trouvée pour ces codes-barres.',
      );
    } catch (error: any) {
      Alert.alert(t('common.error'), error?.message || 'Enrichissement indisponible pour le moment.');
    } finally {
      setEnrichingTable(null);
    }
  }

  async function loadMoreRows(table: MigrationTable) {
    if (!draft) return;
    const currentRows = extraRowsByTable[table.index] || table.editable_rows || [];
    setBusyTable(table.index);
    try {
      const page = await dataMigration.getRows(draft.draft_id, table.index, {
        offset: currentRows.length,
        limit: 100,
        errors_only: Boolean(errorsOnlyTables[table.index]),
      });
      setExtraRowsByTable((prev) => ({
        ...prev,
        [table.index]: [...currentRows, ...page.rows.map((r) => ({ row_index: r.row_index, values: r.values }))],
      }));
      setExpandedTables((prev) => ({ ...prev, [table.index]: true }));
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
      void loadBatches();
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
                  t('data_migration.undo_done', {
                    sales: result.sales_removed,
                    expenses: result.expenses_removed || 0,
                    products: result.products_removed,
                    customers: result.customers_removed || 0,
                    suppliers: result.suppliers_removed || 0,
                  }),
                  (result.products_restored || result.customers_restored)
                    ? t('data_migration.undo_restored', { products: result.products_restored || 0, customers: result.customers_restored || 0 })
                    : '',
                  result.products_kept ? t('data_migration.undo_kept', { count: result.products_kept }) : '',
                  result.customers_kept ? t('data_migration.undo_customers_kept', { count: result.customers_kept }) : '',
                  result.suppliers_kept ? t('data_migration.undo_suppliers_kept', { count: result.suppliers_kept }) : '',
                  result.collections_restored ? t('data_migration.undo_collections_restored', { defaultValue: 'Collections e-commerce restaurées.' }) : '',
                ].filter(Boolean).join('\n\n'),
              );
              void loadBatches();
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

  const isWebsiteDraft = Boolean(draft?.website_source_url)
    || (draft?.tables || []).some((tb) => tb.method === 'website' || (typeof tb.detected_source === 'string' && tb.detected_source.startsWith('website_')));
  const importableTables = (draft?.tables || []).filter((table) => table.kind !== 'ignore');
  const totalProductsAction = importableTables.reduce((acc, tb) => acc + (tb.products_ready || 0) + (tb.products_to_update || 0), 0);
  const canImport = importableTables.length > 0
    && importableTables.every((table) => table.missing_fields.length === 0)
    && importableTables.some((table) =>
      (table.products_ready || 0)
      + (table.products_to_update || 0)
      + (table.suppliers_ready || 0)
      + (table.customers_ready || 0)
      + (table.customers_to_update || 0)
      + (table.sales_ready || 0)
      + (table.expenses_ready || 0) > 0,
    )
    && busyTable === null
    && enrichingTable === null
    && !appendingFiles;

  const renderTextPanel = () => (
    <View style={styles.textPanel}>
      <View style={styles.previewHeaderRow}>
        <Text style={styles.sectionTitleSmall}>Texte libre ou dictée vocale</Text>
        <TouchableOpacity
          style={[styles.micBtn, isRecording && { backgroundColor: colors.danger }]}
          disabled={isTranscribing}
          onPress={() => void toggleRecording()}
        >
          {isTranscribing
            ? <ActivityIndicator size="small" color="#fff" />
            : <Ionicons name={isRecording ? 'stop' : 'mic-outline'} size={15} color="#fff" />}
          <Text style={styles.micBtnText}>
            {isTranscribing ? 'Transcription…' : isRecording ? 'Arrêter' : 'Dicter'}
          </Text>
        </TouchableOpacity>
      </View>
      <TextInput
        style={styles.textArea}
        multiline
        value={freeText}
        onChangeText={setFreeText}
        placeholder="Une ligne par produit, client, fournisseur ou dépense (WhatsApp, Notes ou dictée)…"
        placeholderTextColor={colors.textMuted}
        textAlignVertical="top"
      />
      <View style={styles.editorActions}>
        <TouchableOpacity style={styles.editorCancelBtn} onPress={() => setShowTextPanel(false)}>
          <Text style={styles.editorCancelText}>Fermer</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.editorSaveBtn, (!freeText.trim() || appendingFiles) && styles.disabled]}
          disabled={!freeText.trim() || appendingFiles}
          onPress={() => void analyzeFreeText()}
        >
          <Text style={styles.editorSaveText}>Analyser ce texte</Text>
        </TouchableOpacity>
      </View>
    </View>
  );

  const renderWebsitePanel = () => (
    <View style={[styles.textPanel, { borderColor: colors.info + '55', backgroundColor: colors.info + '0D', marginBottom: Spacing.sm }]}>
      <View style={styles.previewHeaderRow}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}>
          <Ionicons name="globe-outline" size={18} color={colors.info} />
          <Text style={[styles.sectionTitleSmall, { flex: 1 }]}>
            {t('data_migration.website_title', 'Importer depuis mon site web')}
          </Text>
        </View>
        <TouchableOpacity onPress={() => setShowWebsitePanel(false)} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
          <Ionicons name="close" size={18} color={colors.textMuted} />
        </TouchableOpacity>
      </View>
      <Text style={styles.meta}>
        {t(
          'data_migration.website_intro',
          'Fonctionne avec Shopify, WooCommerce et la plupart des sites structurés (Schema.org). Les produits, catégories, variantes, photos (jusqu’à 10) et collections alimentent directement votre stock.',
        )}
      </Text>
      <View style={styles.editorField}>
        <Text style={styles.editorLabel}>{t('data_migration.website_url_label', 'Adresse du site web')}</Text>
        <TextInput
          style={styles.editorInput}
          value={websiteUrl}
          onChangeText={setWebsiteUrl}
          placeholder="https://maboutique.com"
          placeholderTextColor={colors.textMuted}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
        />
      </View>
      <View style={styles.editorField}>
        <Text style={styles.editorLabel}>{t('data_migration.website_default_qty', 'Quantité initiale (produits en stock)')}</Text>
        <TextInput
          style={styles.editorInput}
          value={websiteDefaultQty}
          onChangeText={setWebsiteDefaultQty}
          placeholder="1"
          placeholderTextColor={colors.textMuted}
          keyboardType="numeric"
        />
        <Text style={styles.meta}>
          La plupart des sites ne publient pas les quantités exactes. Vous pourrez ajuster chaque quantité avant l’import.
        </Text>
        {websiteDefaultQty.trim() === '0' && (
          <Text style={[styles.meta, { color: colors.warning, fontWeight: '600' }]}>
            Avec 0, tous les produits seront importés en rupture de stock (et masqués par défaut sur votre boutique en ligne).
          </Text>
        )}
      </View>
      <View style={[styles.switchRow, { backgroundColor: colors.bgMid, borderColor: colors.divider }]}>
        <Text style={[styles.meta, styles.flex, { color: colors.text, marginTop: 0 }]}>
          Créer aussi les collections e-commerce
        </Text>
        <Switch
          value={websiteCreateCollections}
          onValueChange={setWebsiteCreateCollections}
          trackColor={{ false: colors.divider, true: colors.primary }}
        />
      </View>
      <View style={[styles.switchRow, { backgroundColor: colors.bgMid, borderColor: colors.divider }]}>
        <Text style={[styles.meta, styles.flex, { color: colors.text, marginTop: 0 }]}>
          Ne pas écraser les quantités déjà en stock lors d’une mise à jour
        </Text>
        <Switch
          value={websitePreserveStock}
          onValueChange={setWebsitePreserveStock}
          trackColor={{ false: colors.divider, true: colors.primary }}
        />
      </View>
      <TouchableOpacity
        style={[styles.tipRow, { paddingVertical: 4 }]}
        onPress={() => setWebsiteOwnerConfirmed((v) => !v)}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: websiteOwnerConfirmed }}
      >
        <Ionicons
          name={websiteOwnerConfirmed ? 'checkbox' : 'square-outline'}
          size={22}
          color={websiteOwnerConfirmed ? colors.primary : colors.textMuted}
        />
        <Text style={[styles.meta, styles.flex, { color: colors.text, marginTop: 0 }]}>
          {t('data_migration.website_owner_confirm', 'Je confirme être propriétaire de ce site ou autorisé à importer son catalogue.')}
        </Text>
      </TouchableOpacity>
      {websiteError && (
        <View style={[styles.warningBox, { backgroundColor: (websiteBlocked ? colors.warning : colors.danger) + '1A' }]}>
          <Ionicons name="alert-circle-outline" size={18} color={websiteBlocked ? colors.warning : colors.danger} />
          <View style={styles.flex}>
            <Text style={[styles.meta, { color: websiteBlocked ? colors.warning : colors.danger, marginTop: 0 }]}>
              {websiteError}
            </Text>
            {websiteBlocked && (
              <TouchableOpacity
                style={{ marginTop: 6, alignSelf: 'flex-start' }}
                onPress={() => {
                  setShowWebsitePanel(false);
                  void pickFile();
                }}
              >
                <Text style={[styles.linkText, { color: colors.warning, fontSize: FontSize.xs }]}>
                  Importer un fichier CSV / Excel à la place
                </Text>
              </TouchableOpacity>
            )}
          </View>
        </View>
      )}
      <View style={styles.editorActions}>
        <TouchableOpacity style={styles.editorCancelBtn} onPress={() => setShowWebsitePanel(false)}>
          <Text style={styles.editorCancelText}>{t('common.cancel')}</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[
            styles.editorSaveBtn,
            (websiteStarting || !websiteUrl.trim() || !websiteOwnerConfirmed) && styles.disabled,
          ]}
          disabled={websiteStarting || !websiteUrl.trim() || !websiteOwnerConfirmed}
          onPress={() => void startWebsiteImport()}
        >
          {websiteStarting
            ? <ActivityIndicator size="small" color="#fff" />
            : <Text style={styles.editorSaveText}>{t('data_migration.website_analyze_button', 'Analyser mon site')}</Text>}
        </TouchableOpacity>
      </View>
    </View>
  );

  const renderHome = () => (
    <>
      {showWebsitePanel && renderWebsitePanel()}

      {!showWebsitePanel && (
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

          <TouchableOpacity
            style={[styles.card, { borderColor: colors.info + '55', backgroundColor: colors.info + '10', marginBottom: Spacing.sm }]}
            onPress={() => {
              setWebsiteError(null);
              setWebsiteBlocked(false);
              setShowWebsitePanel(true);
            }}
          >
            <View style={[styles.queueIcon, { backgroundColor: colors.info + '22' }]}>
              <Ionicons name="globe-outline" size={20} color={colors.info} />
            </View>
            <View style={styles.flex}>
              <Text style={styles.cardTitle}>{t('data_migration.website_card_title', 'Importer depuis un site web')}</Text>
              <Text style={styles.meta}>
                {t('data_migration.website_card_hint', 'Shopify, WooCommerce ou site structuré : produits, catégories, variantes, photos et collections.')}
              </Text>
            </View>
          </TouchableOpacity>
        </>
      )}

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

      <TouchableOpacity style={queuedFiles.length > 0 ? styles.secondaryButton : styles.primaryButton} onPress={() => void pickFile()}>
        <Ionicons name="document-attach-outline" size={20} color={queuedFiles.length > 0 ? colors.primary : '#fff'} />
        <Text style={queuedFiles.length > 0 ? styles.secondaryText : styles.primaryText}>
          {queuedFiles.length > 0 ? 'Ajouter d’autres fichiers (Excel, ODS, CSV, PDF)' : t('data_migration.pick_file')}
        </Text>
      </TouchableOpacity>
      <View style={styles.row}>
        <TouchableOpacity style={[styles.secondaryButton, styles.flex]} onPress={() => void takePhoto(true)}>
          <Ionicons name="camera-outline" size={18} color={colors.primary} />
          <Text style={styles.secondaryText}>{t('data_migration.take_photo')}</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[styles.secondaryButton, styles.flex]} onPress={() => void takePhoto(false)}>
          <Ionicons name="images-outline" size={18} color={colors.primary} />
          <Text style={styles.secondaryText}>
            {queuedFiles.length > 0 ? 'Ajouter des photos' : 'Choisir des photos'}
          </Text>
        </TouchableOpacity>
      </View>
      <View style={styles.row}>
        <TouchableOpacity style={[styles.secondaryButton, styles.flex]} onPress={() => setShowTextPanel((v) => !v)}>
          <Ionicons name="mic-outline" size={18} color={colors.primary} />
          <Text style={styles.secondaryText}>Texte ou dictée</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[styles.secondaryButton, styles.flex]} disabled={downloadingTemplate} onPress={() => void downloadTemplate()}>
          {downloadingTemplate
            ? <ActivityIndicator size="small" color={colors.primary} />
            : <Ionicons name="download-outline" size={18} color={colors.primary} />}
          <Text style={styles.secondaryText}>Modèle Excel</Text>
        </TouchableOpacity>
      </View>

      {showTextPanel && renderTextPanel()}

      <TouchableOpacity style={styles.guideToggle} onPress={() => setShowGuides((v) => !v)}>
        <Ionicons name="book-outline" size={16} color={colors.primary} />
        <Text style={[styles.linkText, styles.flex]}>Comment exporter depuis votre ancien logiciel ?</Text>
        <Ionicons name={showGuides ? 'chevron-up' : 'chevron-down'} size={16} color={colors.textMuted} />
      </TouchableOpacity>

      {showGuides && (
        <View style={styles.guideGrid}>
          {EXPORT_GUIDES.map((guide) => (
            <View key={guide.name} style={styles.guideCard}>
              <Text style={styles.cardTitle}>{guide.name}</Text>
              {guide.steps.map((s, idx) => (
                <Text key={idx} style={styles.meta}>{idx + 1}. {s}</Text>
              ))}
            </View>
          ))}
        </View>
      )}

      <Text style={styles.hint}>
        Jusqu’à 10 fichiers ou photos par lot. {t('data_migration.formats')}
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
                    suppliers: batch.report?.suppliers_created || 0,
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
    if (kind === 'suppliers') return values.name || `Fournisseur #${idx + 1}`;
    if (kind === 'customers') return values.name || `Client #${idx + 1}`;
    if (kind === 'expenses') return values.description || categoryName(values.category || 'other') || `Dépense #${idx + 1}`;
    return values.product_name || values.customer_name || `Vente #${idx + 1}`;
  };

  const renderRowEditor = (fieldsToEdit: string[], values: Record<string, string>, onChange: (field: string, val: string) => void, onSave: () => void, onCancel: () => void, saveLabel: string) => (
    <View style={styles.editorBox}>
      {fieldsToEdit.map((field) => (
        <View key={field} style={styles.editorField}>
          <Text style={styles.editorLabel}>{fieldLabel(field)}</Text>
          <TextInput
            style={styles.editorInput}
            value={values[field] ?? ''}
            onChangeText={(text) => onChange(field, text)}
            placeholder={fieldLabel(field)}
            placeholderTextColor={colors.textMuted}
            keyboardType={
              ['quantity', 'purchase_price', 'selling_price', 'unit_price', 'total', 'amount', 'debt', 'credit_balance', 'loyalty_points', 'balance_due', 'tax_rate'].includes(field)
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
    const enriching = enrichingTable === table.index;
    const fields = table.kind === 'ignore' ? [] : FIELDS[table.kind];
    const editableFields = table.kind === 'ignore' ? [] : EDITABLE_FIELDS[table.kind];
    const editingCols = editingTable === table.index;
    const errorsOnly = Boolean(errorsOnlyTables[table.index]);
    const errorRows = table.error_rows || [];
    const baseRows = errorsOnly
      ? errorRows.map((item) => ({ row_index: item.row_index, values: item.values, error: item.error, line: item.line ?? item.row }))
      : (extraRowsByTable[table.index] || table.editable_rows || table.preview.map((values, row_index) => ({ row_index, values })))
        .map((item) => ({ ...item, error: undefined as string | undefined, line: item.row_index + 2 }));
    const isExpanded = Boolean(expandedTables[table.index]);
    const visibleRows = isExpanded ? baseRows : baseRows.slice(0, PREVIEW_INITIAL_LIMIT);
    const dupMode = table.duplicate_mode || 'skip';
    const isWebsiteTable = table.method === 'website'
      || (typeof table.detected_source === 'string' && table.detected_source.startsWith('website_'))
      || Boolean(draft?.website_source_url);
    const detectedLabel = typeof table.detected_source === 'object' && table.detected_source?.label
      ? table.detected_source.label
      : null;
    const allPreviewOutOfStock = table.kind === 'products'
      && table.preview.length > 0
      && table.preview.every((row) => {
        const rawQty = String(row.quantity ?? '').trim().replace(',', '.');
        return rawQty !== '' && Number.isFinite(Number(rawQty)) && Number(rawQty) <= 0;
      });

    return (
      <View key={table.index} style={styles.tableCard}>
        <View style={styles.tableHeader}>
          <Ionicons name={isWebsiteTable ? 'globe-outline' : 'grid-outline'} size={18} color={colors.primary} />
          <Text style={[styles.cardTitle, styles.flex]} numberOfLines={1}>{table.name}</Text>
          <Text style={styles.meta}>{t('data_migration.rows', { count: table.row_count })}</Text>
        </View>
        {detectedLabel ? (
          <View style={styles.sourceBadge}>
            <Ionicons name="checkmark-done-outline" size={13} color={colors.success} />
            <Text style={styles.sourceBadgeText}>Export {detectedLabel} détecté</Text>
          </View>
        ) : null}

        {isWebsiteTable ? (
          table.kind !== 'products' ? (
            <View style={[styles.warningBox, { alignItems: 'center' }]}>
              <Ionicons name="alert-circle-outline" size={18} color={colors.warning} />
              <Text style={[styles.tipText, { color: colors.warning, fontSize: FontSize.xs }]}>
                Ce catalogue provient de votre site web : il contient uniquement des produits.
              </Text>
              <TouchableOpacity
                disabled={busy}
                onPress={() => void changeKind(table, 'products')}
                style={[styles.smallChip, styles.chipActive]}
              >
                <Text style={[styles.smallChipText, styles.chipTextActive]}>Rétablir en produits</Text>
              </TouchableOpacity>
            </View>
          ) : null
        ) : (
          <>
            <Text style={styles.label}>{t('data_migration.kind_question')}</Text>
            <View style={styles.row}>
              {(['products', 'suppliers', 'customers', 'sales', 'expenses', 'ignore'] as MigrationKind[]).map((kind) => (
                <TouchableOpacity
                  key={kind}
                  disabled={busy}
                  onPress={() => void changeKind(table, kind)}
                  style={[styles.chip, table.kind === kind && styles.chipActive]}
                >
                  <Text style={[styles.chipText, table.kind === kind && styles.chipTextActive]}>{t(`data_migration.kind_${kind}`)}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </>
        )}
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
                  {t('data_migration.missing_column', { field: table.missing_fields.map(fieldLabel).join(', ') })}
                </Text>
              </View>
            ) : table.kind === 'suppliers' ? (
              <View style={styles.summary}>
                <Text style={styles.summaryLine}>{t('data_migration.suppliers_ready', { count: table.suppliers_ready || 0 })}</Text>
                {!!table.suppliers_balance_total && <Text style={styles.meta}>{t('data_migration.suppliers_balance', { amount: money(table.suppliers_balance_total) })}</Text>}
                {!!table.suppliers_skipped && <Text style={styles.meta}>{t('data_migration.suppliers_skipped', { count: table.suppliers_skipped })}</Text>}
              </View>
            ) : table.kind === 'customers' ? (
              <View style={styles.summary}>
                <Text style={styles.summaryLine}>{t('data_migration.customers_ready', { count: table.customers_ready || 0 })}</Text>
                {!!table.customers_to_update && <Text style={[styles.meta, { color: colors.info }]}>{t('data_migration.customers_to_update', { count: table.customers_to_update })}</Text>}
                {!!table.debtors && (
                  <Text style={styles.meta}>{t('data_migration.customers_debt', { count: table.debtors, amount: money(table.debt_total) })}</Text>
                )}
                {!!table.credit_total && <Text style={[styles.meta, { color: colors.success }]}>{t('data_migration.credit_total', { amount: money(table.credit_total) })}</Text>}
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
                {!!table.products_to_update && <Text style={[styles.meta, { color: colors.info }]}>{t('data_migration.products_to_update', { count: table.products_to_update })}</Text>}
                {!!table.variants_count && <Text style={styles.meta}>{t('data_migration.variants_count', { count: table.variants_count })}</Text>}
                {!!table.products_skipped && <Text style={styles.meta}>{t('data_migration.products_skipped', { count: table.products_skipped })}</Text>}
                {allPreviewOutOfStock && (
                  <View style={[styles.warningBox, { marginTop: 6 }]}>
                    <Ionicons name="alert-circle-outline" size={16} color={colors.warning} />
                    <Text style={[styles.tipText, { color: colors.warning, fontSize: FontSize.xs }]}>
                      Ces articles ont une quantité à 0 : ils apparaîtront en rupture de stock tant que vous n’aurez pas saisi vos quantités.
                    </Text>
                  </View>
                )}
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

            {(table.kind === 'products' || table.kind === 'customers') && (
              <View style={styles.optionsBox}>
                <Text style={styles.label}>Doublons :</Text>
                <View style={styles.row}>
                  {(['skip', 'update'] as const).map((mode) => (
                    <TouchableOpacity
                      key={mode}
                      onPress={() => void changeOption(table, { duplicate_mode: mode })}
                      style={[styles.smallChip, dupMode === mode && styles.chipActive]}
                    >
                      <Text style={[styles.smallChipText, dupMode === mode && styles.chipTextActive]}>
                        {mode === 'skip' ? 'Ignorer' : 'Mettre à jour'}
                      </Text>
                    </TouchableOpacity>
                  ))}
                  {table.kind === 'products' && (
                    <TouchableOpacity
                      style={styles.enrichBtn}
                      disabled={enriching}
                      onPress={() => void enrichBarcodes(table)}
                    >
                      {enriching
                        ? <ActivityIndicator size="small" color={colors.primary} />
                        : <Ionicons name="sparkles-outline" size={14} color={colors.primary} />}
                      <Text style={styles.enrichBtnText}>Enrichir codes-barres</Text>
                    </TouchableOpacity>
                  )}
                </View>
                {table.kind === 'products' && dupMode === 'update' && (
                  <View style={[styles.switchRow, { backgroundColor: colors.info + '10', borderColor: colors.info + '35', marginTop: 4 }]}>
                    <Text style={[styles.meta, styles.flex, { color: colors.text, marginTop: 0 }]}>
                      Ne pas écraser les quantités en stock
                    </Text>
                    <Switch
                      value={Boolean(table.preserve_stock_on_update)}
                      onValueChange={(val) => void changeOption(table, { preserve_stock_on_update: val })}
                      trackColor={{ false: colors.divider, true: colors.primary }}
                    />
                  </View>
                )}
              </View>
            )}

            {table.kind === 'customers' && ((table.negative_debt_count || 0) > 0 || table.import_negative_debt_as_credit) && (
              <View style={styles.switchRow}>
                <Text style={[styles.meta, styles.flex, { color: colors.text }]}>
                  Convertir les soldes négatifs ({table.negative_debt_count || 0}) en avoirs clients
                </Text>
                <Switch
                  value={Boolean(table.import_negative_debt_as_credit)}
                  onValueChange={(val) => void changeOption(table, { import_negative_debt_as_credit: val })}
                  trackColor={{ false: colors.divider, true: colors.primary }}
                />
              </View>
            )}

            {!!table.error_count && (
              <View style={styles.summary}>
                <View style={styles.previewHeaderRow}>
                  <Text style={[styles.meta, { color: colors.warning }]}>{t('data_migration.rows_rejected', { count: table.error_count })}</Text>
                  {errorRows.length > 0 && (
                    <TouchableOpacity
                      style={[styles.smallChip, errorsOnly && styles.chipActive]}
                      onPress={() => {
                        setErrorsOnlyTables((prev) => ({ ...prev, [table.index]: !errorsOnly }));
                        setExpandedTables((prev) => ({ ...prev, [table.index]: true }));
                      }}
                    >
                      <Text style={[styles.smallChipText, errorsOnly && styles.chipTextActive]}>
                        {errorsOnly ? 'Toutes les lignes' : `À corriger (${errorRows.length})`}
                      </Text>
                    </TouchableOpacity>
                  )}
                </View>
                {!errorsOnly && (table.errors || []).slice(0, 3).map((error, position) => (
                  <Text key={position} style={styles.meta}>
                    {error.row ? `${t('data_migration.line', { line: error.row })} : ` : ''}{error.error}
                  </Text>
                ))}
              </View>
            )}

            {!isWebsiteTable && (
              <>
                <TouchableOpacity onPress={() => setEditingTable(editingCols ? null : table.index)} style={styles.linkRow}>
                  <Ionicons name={editingCols ? 'chevron-up' : 'options-outline'} size={16} color={colors.primary} />
                  <Text style={styles.linkText}>{editingCols ? t('data_migration.hide_columns') : t('data_migration.check_columns')}</Text>
                </TouchableOpacity>

                {editingCols && fields.map((field) => (
                  <View key={field} style={styles.fieldBlock}>
                    <Text style={styles.label}>{fieldLabel(field)}</Text>
                    <View style={styles.wrap}>
                      <TouchableOpacity onPress={() => void changeColumn(table, field, null)} style={[styles.smallChip, !table.mapping[field] && styles.chipActive]}>
                        <Text style={[styles.smallChipText, !table.mapping[field] && styles.chipTextActive]}>{t('data_migration.no_column')}</Text>
                      </TouchableOpacity>
                      {table.columns.map((column) => (
                        <TouchableOpacity
                          key={column}
                          disabled={table.method === 'ai_document'}
                          onPress={() => void changeColumn(table, field, column)}
                          style={[styles.smallChip, table.mapping[field] === column && styles.chipActive]}
                        >
                          <Text style={[styles.smallChipText, table.mapping[field] === column && styles.chipTextActive]} numberOfLines={1}>
                            {table.method === 'ai_document' ? fieldLabel(column) : column}
                          </Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                  </View>
                ))}
              </>
            )}

            <View style={styles.previewSection}>
              <View style={styles.previewHeaderRow}>
                <Text style={styles.label}>
                  {errorsOnly
                    ? `Lignes à corriger (${baseRows.length})`
                    : `Aperçu détaillé (${baseRows.length}${table.row_count > baseRows.length ? ` sur ${table.row_count}` : ''})`}
                </Text>
                <TouchableOpacity onPress={() => startAddRow(table)} style={styles.addRowBtn}>
                  <Ionicons name="add-circle-outline" size={16} color={colors.primary} />
                  <Text style={styles.addRowText}>Ajouter une ligne</Text>
                </TouchableOpacity>
              </View>

              {addingRowTable === table.index && renderRowEditor(
                editableFields,
                addingValues,
                (field, val) => setAddingValues((prev) => ({ ...prev, [field]: val })),
                () => void saveNewRow(table.index),
                () => setAddingRowTable(null),
                'Ajouter',
              )}

              {visibleRows.map(({ row_index, values, error: rowError, line }) => {
                const isEditingThis = editingRow?.tableIndex === table.index && editingRow?.rowIndex === row_index;
                const detailFields = fields.filter((field) => values[field]);
                const imgUri = (values.image_url || '').trim();
                const hasHttpImage = imgUri.startsWith('http://') || imgUri.startsWith('https://');
                const variantLabel = values.variant_name || [values.option1_value, values.option2_value, values.option3_value].filter(Boolean).join(' / ');
                const rawQtyStr = (values.quantity ?? '').trim();
                const hasQty = rawQtyStr !== '';
                const qtyNum = hasQty ? Number(rawQtyStr.replace(',', '.')) : NaN;
                const isOutOfStock = hasQty && Number.isFinite(qtyNum) && qtyNum <= 0;
                return (
                  <View key={`${errorsOnly ? 'err' : 'all'}-${row_index}`} style={[styles.itemCard, rowError ? { borderColor: colors.warning } : null]}>
                    {rowError ? (
                      <Text style={[styles.meta, { color: colors.warning, fontWeight: '600' }]}>Ligne {line} : {rowError}</Text>
                    ) : null}
                    {table.kind === 'products' && !isEditingThis ? (
                      <View style={{ flexDirection: 'row', gap: Spacing.sm, alignItems: 'flex-start' }}>
                        <View style={styles.productPreviewThumbBox}>
                          {hasHttpImage ? (
                            <Image
                              source={{ uri: imgUri }}
                              resizeMethod="resize"
                              fadeDuration={0}
                              style={styles.productPreviewThumb}
                            />
                          ) : (
                            <Ionicons name="cube-outline" size={20} color={colors.textMuted} />
                          )}
                        </View>
                        <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
                          <View style={styles.itemCardHead}>
                            <Text style={styles.itemCardTitle} numberOfLines={2}>
                              {getRowTitle('products', values, row_index)}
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
                          <View style={styles.itemPillGrid}>
                            {!!values.selling_price && (
                              <View style={styles.itemPill}>
                                <Text style={styles.itemPillLabel}>Prix : </Text>
                                <Text style={styles.itemPillValue}>{values.selling_price}</Text>
                              </View>
                            )}
                            {hasQty && (
                              <View style={[styles.itemPill, { borderColor: isOutOfStock ? colors.warning + '66' : colors.success + '55', backgroundColor: isOutOfStock ? colors.warning + '14' : colors.success + '12' }]}>
                                <Text style={[styles.itemPillValue, { color: isOutOfStock ? colors.warning : colors.success }]}>
                                  {isOutOfStock ? 'Rupture (0)' : `Stock : ${rawQtyStr}`}
                                </Text>
                              </View>
                            )}
                            {!!values.category_name && (
                              <View style={styles.itemPill}>
                                <Text style={styles.itemPillValue} numberOfLines={1}>{values.category_name}</Text>
                              </View>
                            )}
                            {!!variantLabel && (
                              <View style={styles.itemPill}>
                                <Text style={styles.itemPillValue} numberOfLines={1}>{variantLabel}</Text>
                              </View>
                            )}
                            {!!values.sku && (
                              <View style={styles.itemPill}>
                                <Text style={styles.itemPillLabel}>Réf. : </Text>
                                <Text style={styles.itemPillValue} numberOfLines={1}>{values.sku}</Text>
                              </View>
                            )}
                          </View>
                          {!!values.description && (
                            <Text style={[styles.meta, { marginTop: 0 }]} numberOfLines={2}>
                              {values.description}
                            </Text>
                          )}
                        </View>
                      </View>
                    ) : (
                      <>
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
                                <Text style={styles.itemPillLabel}>{fieldLabel(field)} : </Text>
                                <Text style={styles.itemPillValue}>{values[field]}</Text>
                              </View>
                            ))}
                          </View>
                        )}
                      </>
                    )}
                  </View>
                );
              })}

              {baseRows.length > PREVIEW_INITIAL_LIMIT && (
                <TouchableOpacity
                  onPress={() => setExpandedTables((prev) => ({ ...prev, [table.index]: !isExpanded }))}
                  style={styles.expandBtn}
                >
                  <Ionicons name={isExpanded ? 'chevron-up' : 'chevron-down'} size={16} color={colors.primary} />
                  <Text style={styles.linkText}>
                    {isExpanded ? 'Afficher moins' : `Voir les ${baseRows.length} lignes`}
                  </Text>
                </TouchableOpacity>
              )}
              {!errorsOnly && table.row_count > baseRows.length && (
                <TouchableOpacity onPress={() => void loadMoreRows(table)} style={styles.expandBtn}>
                  <Ionicons name="arrow-down-circle-outline" size={16} color={colors.info} />
                  <Text style={[styles.linkText, { color: colors.info }]}>
                    Charger la suite ({baseRows.length}/{table.row_count})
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
      {!!draft?.website_source_url && (
        <View style={[styles.warningBox, { backgroundColor: colors.info + '15', marginBottom: Spacing.sm }]}>
          <Ionicons name="globe-outline" size={18} color={colors.info} />
          <View style={styles.flex}>
            <Text style={[styles.meta, { color: colors.text, fontWeight: '700', marginTop: 0 }]}>
              Source : {draft.website_source_url}
              {draft.website_platform ? ` (${draft.website_platform === 'shopify' ? 'Shopify' : draft.website_platform === 'woocommerce' ? 'WooCommerce' : 'Site structuré'})` : ''}
            </Text>
            <Text style={[styles.meta, { marginTop: 2 }]}>
              Les photos seront copiées durablement dans votre bibliothèque Stockman (WebP) à la validation.
              {draft.website_collections_count ? ` ${draft.website_collections_count} collection(s) e-commerce détectée(s).` : ''}
            </Text>
          </View>
        </View>
      )}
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

      {!isWebsiteDraft && (
        <>
          <View style={[styles.row, { marginBottom: Spacing.xs }]}>
            <TouchableOpacity style={[styles.secondaryButton, styles.flex]} disabled={appendingFiles} onPress={() => void takePhoto(false)}>
              <Ionicons name="images-outline" size={18} color={colors.primary} />
              <Text style={styles.secondaryText}>+ Photos</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[styles.secondaryButton, styles.flex]} disabled={appendingFiles} onPress={() => void pickFile()}>
              <Ionicons name="document-attach-outline" size={18} color={colors.primary} />
              <Text style={styles.secondaryText}>+ Fichier</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[styles.secondaryButton, styles.flex]} disabled={appendingFiles} onPress={() => setShowTextPanel((v) => !v)}>
              <Ionicons name="mic-outline" size={18} color={colors.primary} />
              <Text style={styles.secondaryText}>+ Texte</Text>
            </TouchableOpacity>
          </View>
          {showTextPanel && renderTextPanel()}
          {appendingFiles && (
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 6 }}>
              <ActivityIndicator size="small" color={colors.primary} />
              <Text style={styles.meta}>Analyse des documents supplémentaires…</Text>
            </View>
          )}
        </>
      )}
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
        {!!report?.products_updated && <Text style={[styles.summaryLine, { color: colors.info }]}>{t('data_migration.done_products_updated', { count: report.products_updated })}</Text>}
        {!!report?.categories_created && <Text style={[styles.meta, { color: colors.success, fontWeight: '600' }]}>{t('data_migration.done_categories', { count: report.categories_created, defaultValue: `${report.categories_created} catégorie(s) créée(s)` })}</Text>}
        {!!report?.collections_created && <Text style={[styles.meta, { color: colors.info, fontWeight: '600' }]}>{t('data_migration.done_collections', { count: report.collections_created, defaultValue: `${report.collections_created} collection(s) e-commerce créée(s)` })}</Text>}
        {!!report?.images_repatriated && <Text style={[styles.meta, { color: colors.text, fontWeight: '600' }]}>{t('data_migration.done_images', { count: report.images_repatriated, defaultValue: `${report.images_repatriated} photo(s) rapatriée(s) dans votre boutique` })}</Text>}
        {!!report?.suppliers_created && <Text style={styles.summaryLine}>{t('data_migration.done_suppliers', { count: report.suppliers_created })}</Text>}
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
        {!!report?.customers_updated && <Text style={[styles.summaryLine, { color: colors.info }]}>{t('data_migration.done_customers_updated', { count: report.customers_updated })}</Text>}
        {!!report?.credit_total && <Text style={[styles.meta, { color: colors.success }]}>{t('data_migration.credit_total', { amount: money(report.credit_total) })}</Text>}
        {!!report?.sales_linked_to_customers && <Text style={styles.meta}>{t('data_migration.done_sales_linked', { count: report.sales_linked_to_customers })}</Text>}
        {!!report?.customers_skipped && <Text style={styles.meta}>{t('data_migration.customers_skipped', { count: report.customers_skipped })}</Text>}
        {!!report?.suppliers_skipped && <Text style={styles.meta}>{t('data_migration.suppliers_skipped', { count: report.suppliers_skipped })}</Text>}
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
    <KeyboardAwareModal visible={visible} onClose={confirmClose} backgroundColor={colors.bgMid} maxHeightRatio={0.95} scroll={step !== 'review'}>
      <View style={step === 'review' ? { flex: 1 } : undefined}>
        <View style={styles.header}>
          <Text style={styles.title}>{t('data_migration.title')}</Text>
          <TouchableOpacity onPress={confirmClose} disabled={step === 'analyzing' || step === 'importing' || appendingFiles} accessibilityLabel={t('common.close')}>
            <Ionicons name="close" size={24} color={colors.text} />
          </TouchableOpacity>
        </View>
        {step === 'home' && renderHome()}
        {step === 'analyzing' && (
          websiteJob ? (
            <View style={styles.waiting}>
              <ActivityIndicator size="large" color={colors.info} />
              <Text style={styles.waitingTitle}>{t('data_migration.website_analyzing_title', 'Analyse de votre site en cours…')}</Text>
              <Text style={[styles.meta, { color: colors.info, fontWeight: '600' }]}>{websiteJob.stage || 'Connexion au site…'}</Text>
              {websiteJob.platform ? (
                <View style={[styles.sourceBadge, { borderColor: colors.info + '50', backgroundColor: colors.info + '18' }]}>
                  <Text style={[styles.sourceBadgeText, { color: colors.info }]}>
                    {websiteJob.platform === 'shopify' ? 'Shopify' : websiteJob.platform === 'woocommerce' ? 'WooCommerce' : 'Site structuré'}
                  </Text>
                </View>
              ) : null}
              {(websiteJob.discovered || 0) > 0 && (
                <Text style={styles.meta}>
                  {websiteJob.extracted || 0} produit(s) lu(s) · {websiteJob.discovered} détecté(s)
                </Text>
              )}
              <Text style={styles.hint}>{websiteJob.source_url}</Text>
              <TouchableOpacity
                style={[styles.secondaryButton, { paddingHorizontal: Spacing.lg }]}
                onPress={() => {
                  stopWebsitePolling();
                  setWebsiteJob(null);
                  setShowWebsitePanel(true);
                  setStep('home');
                }}
              >
                <Text style={styles.secondaryText}>Revenir</Text>
              </TouchableOpacity>
            </View>
          ) : renderWaiting(t('data_migration.analyzing_title'), t('data_migration.analyzing_body'))
        )}
        {step === 'review' && (
          <>
            <ScrollView
              style={{ flex: 1 }}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
              contentContainerStyle={{ paddingBottom: Spacing.md }}
            >
              {renderReview()}
            </ScrollView>
            <View style={styles.reviewFooter}>
              <TouchableOpacity style={[styles.primaryButton, { marginTop: 0 }, !canImport && styles.disabled]} disabled={!canImport} onPress={() => void runImport()}>
                <Ionicons name="cloud-download-outline" size={20} color="#fff" />
                <Text style={styles.primaryText}>
                  {isWebsiteDraft && totalProductsAction > 0
                    ? `Importer (${totalProductsAction} produit${totalProductsAction > 1 ? 's' : ''})`
                    : t('data_migration.import_button')}
                </Text>
              </TouchableOpacity>
              <View style={styles.reviewFooterMetaRow}>
                <Text style={[styles.meta, styles.flex, { marginTop: 0 }]} numberOfLines={2}>
                  Annulable pendant 30 jours.
                </Text>
                <TouchableOpacity onPress={() => setStep('home')} style={styles.reviewFooterChangeBtn}>
                  <Text style={[styles.secondaryText, { fontSize: FontSize.xs }]}>
                    {isWebsiteDraft ? 'Changer de site' : t('data_migration.other_file')}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          </>
        )}
        {step === 'importing' && renderWaiting(t('data_migration.importing_title'), t('data_migration.importing_body'))}
        {step === 'report' && renderReport()}
      </View>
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
  sectionTitleSmall: { fontSize: FontSize.sm, fontWeight: '700', color: colors.text },
  textPanel: {
    marginTop: Spacing.sm,
    padding: Spacing.sm + 2,
    borderRadius: BorderRadius.md,
    backgroundColor: colors.bgLight,
    borderWidth: 1,
    borderColor: colors.divider,
    gap: Spacing.xs + 2,
  },
  textArea: {
    minHeight: 88,
    borderRadius: BorderRadius.sm,
    borderWidth: 1,
    borderColor: colors.divider,
    backgroundColor: colors.bgMid,
    color: colors.text,
    padding: Spacing.sm,
    fontSize: FontSize.sm,
  },
  micBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: colors.primary,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: BorderRadius.full,
  },
  micBtnText: { color: '#fff', fontSize: FontSize.xs, fontWeight: '700' },
  guideToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs + 2,
    marginTop: Spacing.sm,
    paddingVertical: Spacing.sm,
    paddingHorizontal: Spacing.sm + 2,
    borderRadius: BorderRadius.md,
    backgroundColor: colors.bgLight,
    borderWidth: 1,
    borderColor: colors.divider,
  },
  guideGrid: { gap: Spacing.xs + 2, marginTop: Spacing.xs },
  guideCard: {
    padding: Spacing.sm + 2,
    borderRadius: BorderRadius.sm,
    backgroundColor: colors.bgLight,
    borderWidth: 1,
    borderColor: colors.divider,
    gap: 2,
  },
  sourceBadge: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: BorderRadius.full,
    backgroundColor: colors.success + '18',
    borderWidth: 1,
    borderColor: colors.success + '45',
  },
  sourceBadgeText: { fontSize: FontSize.xs, fontWeight: '700', color: colors.success },
  optionsBox: { gap: 4, marginTop: 4 },
  enrichBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 4,
    paddingHorizontal: Spacing.sm,
    borderRadius: BorderRadius.full,
    borderWidth: 1,
    borderColor: colors.primary,
    backgroundColor: colors.primary + '12',
  },
  enrichBtnText: { fontSize: FontSize.xs, fontWeight: '700', color: colors.primary },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    padding: Spacing.sm,
    borderRadius: BorderRadius.sm,
    backgroundColor: colors.success + '10',
    borderWidth: 1,
    borderColor: colors.success + '35',
  },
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
  previewHeaderRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: Spacing.xs, flexWrap: 'wrap' },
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
  productPreviewThumbBox: {
    width: 44,
    height: 44,
    borderRadius: 8,
    backgroundColor: colors.bgLight,
    borderWidth: 1,
    borderColor: colors.divider,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    flexShrink: 0,
  },
  productPreviewThumb: { width: '100%', height: '100%', resizeMode: 'cover' },
  reviewFooter: {
    borderTopWidth: 1,
    borderTopColor: colors.divider,
    paddingTop: Spacing.sm,
    gap: 6,
    backgroundColor: colors.bgMid,
  },
  reviewFooterMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  reviewFooterChangeBtn: {
    paddingVertical: 4,
    paddingHorizontal: Spacing.sm,
    borderRadius: BorderRadius.sm,
    borderWidth: 1,
    borderColor: colors.primary + '66',
  },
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
