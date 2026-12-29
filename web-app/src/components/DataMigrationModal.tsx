'use client';

// Reprise des données d'un ancien logiciel, d'un cahier, de captures d'écran ou d'une dictée vocale :
// produits (et variantes), fournisseurs, clients et dettes, ventes, dépenses.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
    AlertCircle,
    BookOpen,
    CheckCircle2,
    ChevronDown,
    ChevronUp,
    Download,
    Edit2,
    FileUp,
    Globe,
    Loader2,
    Mic,
    MicOff,
    Package,
    Plus,
    Sparkles,
    Table2,
    Trash2,
    X,
} from 'lucide-react';
import Modal from './Modal';
import Button from './ui/Button';
import { useFeedback } from './ui/Feedback';
import { useDateFormatter } from '../hooks/useDateFormatter';
import {
    ai as aiApi,
    dataMigration,
    MigrationAdminTarget,
    MigrationBatch,
    MigrationDraft,
    MigrationKind,
    MigrationReport,
    MigrationTable,
    WebsiteImportJob,
} from '../services/api';
import { trWeb } from '../lib/webText';

type Props = {
    isOpen: boolean;
    onClose: () => void;
    onImported?: () => void;
    initialFiles?: File[];
    initialMode?: 'home' | 'website';
    initialWebsiteUrl?: string;
    initialDraft?: MigrationDraft | null;
    adminTarget?: MigrationAdminTarget;
};

type Step = 'home' | 'analyzing' | 'review' | 'importing' | 'report';

const ACCEPTED_FILES = '.xlsx,.xlsm,.xlsb,.xls,.ods,.csv,.tsv,.txt,.pdf,image/*';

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

const KINDS: MigrationKind[] = ['products', 'suppliers', 'customers', 'sales', 'expenses', 'ignore'];
const PREVIEW_INITIAL_LIMIT = 10;

const EXPORT_GUIDES = [
    {
        name: 'Loyverse',
        get steps() { return [
            trWeb('web_text.ouvrez_le_back_office_loyverse_articles_693444', 'Ouvrez le Back Office Loyverse > Articles > Liste d’articles.'),
            trWeb('web_text.cliquez_sur_exporter_pour_recuperer_le_3a027a', 'Cliquez sur « Exporter » pour récupérer le CSV (variantes, codes-barres et coûts inclus).'),
            trWeb('web_text.pour_les_clients_ou_tickets_allez_1ee6ac', 'Pour les clients ou tickets : allez dans Clients > Exporter ou Rapports > Reçus > Exporter.'),
        ]; },
    },
    {
        name: 'SumUp',
        get steps() { return [
            trWeb('web_text.connectez_vous_a_votre_tableau_de_cb5e08', 'Connectez-vous à votre tableau de bord SumUp > Articles.'),
            trWeb('web_text.ouvrez_le_menu_plus_puis_choisissez_1b7904', 'Ouvrez le menu « Plus » puis choisissez « Exporter les articles » (.xlsx ou .csv).'),
            trWeb('web_text.pour_l_historique_ventes_exporter_le_66d1a1', 'Pour l’historique : Ventes > Exporter le rapport des transactions.'),
        ]; },
    },
    {
        name: 'Zettle',
        get steps() { return [
            trWeb('web_text.allez_sur_my_zettle_com_produits_5b9c3e', 'Allez sur my.zettle.com > Produits.'),
            trWeb('web_text.cliquez_sur_exporter_pour_telecharger_votre_7e2b2d', 'Cliquez sur « Exporter » pour télécharger votre catalogue avec variantes et TVA.'),
            trWeb('web_text.pour_les_ventes_rapports_exporter_les_7fc1a0', 'Pour les ventes : Rapports > Exporter les transactions au format Excel.'),
        ]; },
    },
    {
        name: 'Square',
        get steps() { return [
            trWeb('web_text.ouvrez_le_tableau_de_bord_square_b89a1b', 'Ouvrez le Tableau de bord Square > Articles > Catalogue.'),
            trWeb('web_text.cliquez_sur_actions_puis_exporter_le_1aa81f', 'Cliquez sur « Actions » puis « Exporter le catalogue » (.csv ou .xlsx).'),
            trWeb('web_text.deposez_directement_le_fichier_les_variations_6e1b19', 'Déposez directement le fichier : les variations et codes GTIN sont reconnus automatiquement.'),
        ]; },
    },
    {
        name: 'Shopify / WooCommerce',
        get steps() { return [
            trWeb('web_text.shopify_produits_exporter_tous_les_produits_b187ba', 'Shopify : Produits > Exporter > Tous les produits (CSV).'),
            trWeb('web_text.woocommerce_produits_tous_les_produits_exporter_ef46ed', 'WooCommerce : Produits > Tous les produits > Exporter.'),
            trWeb('web_text.les_images_https_variantes_prix_et_42a92a', 'Les images HTTPS, variantes, prix et quantités sont repris automatiquement.'),
        ]; },
    },
    {
        name: 'Cahier / WhatsApp',
        get steps() { return [
            trWeb('web_text.prenez_une_photo_nette_et_bien_79753d', 'Prenez une photo nette et bien éclairée de votre cahier ou copiez vos messages WhatsApp.'),
            trWeb('web_text.vous_pouvez_envoyer_jusqu_a_10_12530b', 'Vous pouvez envoyer jusqu’à 10 photos d’un coup, ou utiliser la dictée vocale.'),
            trWeb('web_text.verifiez_toujours_les_montants_lus_avant_96670f', 'Vérifiez toujours les montants lus avant de cliquer sur « Importer ».'),
        ]; },
    },
];

export default function DataMigrationModal({ isOpen, onClose, onImported, initialFiles, initialMode = 'home', initialWebsiteUrl = '', initialDraft = null, adminTarget }: Props) {
    const { t, i18n } = useTranslation();
    const { confirm: confirmDialog, notify } = useFeedback();
    const { formatCurrency } = useDateFormatter();
    const fileInput = useRef<HTMLInputElement>(null);
    const mediaRecorderRef = useRef<MediaRecorder | null>(null);
    const audioChunksRef = useRef<Blob[]>([]);
    const autoAnalyzedRef = useRef(false);
    const websitePollRef = useRef<ReturnType<typeof setInterval> | null>(null);

    const [step, setStep] = useState<Step>('home');
    const [queuedFiles, setQueuedFiles] = useState<File[]>([]);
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
    const [error, setError] = useState<string | null>(null);

    // Outils complémentaires : modèle Excel, guides, texte / dictée vocale.
    const [downloadingTemplate, setDownloadingTemplate] = useState(false);
    const [showGuides, setShowGuides] = useState(false);
    const [showTextPanel, setShowTextPanel] = useState(false);
    const [freeText, setFreeText] = useState('');
    const [isRecording, setIsRecording] = useState(false);
    const [isTranscribing, setIsTranscribing] = useState(false);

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

    const money = (amount?: number) => formatCurrency(amount || 0);
    const categoryName = (category: string) => t(`accounting.expenses_categories.${category}`, { defaultValue: category });
    const formatDay = (value?: string | null) => {
        if (!value) return '';
        const parsed = new Date(value.length === 10 ? `${value}T12:00:00` : value);
        return Number.isNaN(parsed.getTime()) ? value : parsed.toLocaleDateString(i18n.language);
    };
    const fieldLabel = (field: string) => t(`data_migration.fields.${field}`, { defaultValue: field });

    const loadBatches = useCallback(async () => {
        try {
            const result = await dataMigration.batches(adminTarget);
            setBatches(result.batches || []);
        } catch {
            setBatches([]);
        }
    }, [adminTarget?.userId, adminTarget?.storeId]); // eslint-disable-line react-hooks/exhaustive-deps

    const analyze = useCallback(async (files: File[]) => {
        if (files.length === 0) return;
        setStep('analyzing');
        setError(null);
        try {
            const formData = new FormData();
            files.forEach((file) => formData.append('files', file, file.name));
            const result = await dataMigration.analyze(formData, adminTarget);
            setDraft(result);
            setQueuedFiles([]);
            setEditingTable(null);
            setEditingRow(null);
            setAddingRowTable(null);
            setExpandedTables({});
            setErrorsOnlyTables({});
            setExtraRowsByTable({});
            setStep('review');
        } catch (err: any) {
            setStep('home');
            setError(err?.message || t('data_migration.analyze_error'));
        }
    }, [adminTarget, t]);

    useEffect(() => {
        if (!isOpen) {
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
        setError(null);
        setShowTextPanel(false);
        setFreeText('');
        setShowWebsitePanel(initialMode === 'website' && !adminTarget);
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
            void analyze(initialFiles);
        }
    }, [isOpen, loadBatches, initialFiles, initialMode, initialWebsiteUrl, initialDraft, adminTarget, analyze, stopWebsitePolling]);

    useEffect(() => {
        return () => {
            stopWebsitePolling();
            if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
                mediaRecorderRef.current.stop();
            }
        };
    }, [stopWebsitePolling]);

    const close = () => {
        if ((step === 'analyzing' && !websiteJob) || step === 'importing' || appendingFiles) return;
        stopWebsitePolling();
        if (imported) onImported?.();
        onClose();
    };

    const requestClose = async () => {
        if (step !== 'review' && queuedFiles.length === 0) {
            close();
            return;
        }
        if (await confirmDialog({ title: t('data_migration.leave_title'), message: t('data_migration.leave_message') })) close();
    };

    const buildFormData = (files: File[]) => {
        const formData = new FormData();
        files.forEach((file) => formData.append('files', file, file.name));
        return formData;
    };

    const analyzeFreeText = async () => {
        const trimmed = freeText.trim();
        if (!trimmed) return;
        const isAppending = step === 'review' && Boolean(draft);
        if (isAppending) {
            setAppendingFiles(true);
        } else {
            setStep('analyzing');
            setError(null);
        }
        try {
            const result = await dataMigration.analyzeText(trimmed, isAppending ? draft?.draft_id : undefined, adminTarget);
            setDraft(result);
            setFreeText('');
            setShowTextPanel(false);
            setEditingRow(null);
            setAddingRowTable(null);
            setStep('review');
        } catch (err: any) {
            if (isAppending) {
                notify(err?.message || t('data_migration.analyze_error'), 'error');
            } else {
                setStep('home');
                setError(err?.message || t('data_migration.analyze_error'));
            }
        } finally {
            setAppendingFiles(false);
        }
    };

    const startRecording = async () => {
        if (typeof window === 'undefined' || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
            notify(trWeb('web_text.la_dictee_vocale_n_est_pas_16ece3', 'La dictée vocale n\'est pas prise en charge par ce navigateur.'), 'error');
            return;
        }
        try {
            const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
            const recorder = new MediaRecorder(stream);
            audioChunksRef.current = [];
            recorder.ondataavailable = (ev) => {
                if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
            };
            recorder.onstop = async () => {
                stream.getTracks().forEach((track) => track.stop());
                const blob = new Blob(audioChunksRef.current, { type: recorder.mimeType || 'audio/webm' });
                setIsTranscribing(true);
                try {
                    const dataUrl = await new Promise<string>((resolve, reject) => {
                        const reader = new FileReader();
                        reader.onloadend = () => resolve(String(reader.result || ''));
                        reader.onerror = () => reject(new Error('Lecture audio impossible.'));
                        reader.readAsDataURL(blob);
                    });
                    const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
                    const res = await aiApi.voiceToText(base64, i18n.language || 'fr');
                    if (res.transcription) {
                        setFreeText((prev) => (prev ? `${prev}\n${res.transcription}` : res.transcription));
                        setShowTextPanel(true);
                    }
                } catch (err: any) {
                    notify(err?.message || trWeb('web_text.transcription_vocale_impossible_pour_le_moment_439bdb', 'Transcription vocale impossible pour le moment.'), 'error');
                } finally {
                    setIsTranscribing(false);
                }
            };
            mediaRecorderRef.current = recorder;
            recorder.start();
            setIsRecording(true);
        } catch {
            notify(trWeb('web_text.autorisez_l_acces_au_micro_dans_64e9c6', 'Autorisez l\'accès au micro dans votre navigateur pour utiliser la dictée vocale.'), 'error');
        }
    };

    const stopRecording = () => {
        if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
            mediaRecorderRef.current.stop();
        }
        setIsRecording(false);
    };

    const handleDownloadTemplate = async () => {
        setDownloadingTemplate(true);
        try {
            const blob = await dataMigration.downloadTemplate();
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = 'modele_reprise_stockman.xlsx';
            document.body.appendChild(a);
            a.click();
            a.remove();
            URL.revokeObjectURL(url);
        } catch (err: any) {
            notify(err?.message || trWeb('web_text.telechargement_du_modele_impossible_e4837d', 'Téléchargement du modèle impossible.'), 'error');
        } finally {
            setDownloadingTemplate(false);
        }
    };

    const appendFiles = async (files: File[]) => {
        if (!draft || files.length === 0) return;
        setAppendingFiles(true);
        try {
            const updated = await dataMigration.append(draft.draft_id, buildFormData(files), adminTarget);
            setDraft(updated);
            setEditingRow(null);
            setAddingRowTable(null);
            setExtraRowsByTable({});
        } catch (err: any) {
            notify(err?.message || t('data_migration.analyze_error'), 'error');
        } finally {
            setAppendingFiles(false);
        }
    };

    const onFileChosen = (event: React.ChangeEvent<HTMLInputElement>) => {
        const files = Array.from(event.target.files || []);
        event.target.value = '';
        if (files.length === 0) return;
        if (step === 'review' && draft) {
            void appendFiles(files);
            return;
        }
        setQueuedFiles((prev) => {
            const seen = new Set(prev.map((f) => `${f.name}:${f.size}`));
            const next = [...prev];
            files.forEach((f) => {
                const key = `${f.name}:${f.size}`;
                if (!seen.has(key) && next.length < 10) {
                    seen.add(key);
                    next.push(f);
                }
            });
            return next;
        });
    };

    const replaceTable = (table: MigrationTable) => {
        setDraft((current) => current && { ...current, tables: current.tables.map((item) => (item.index === table.index ? table : item)) });
        setExtraRowsByTable((prev) => {
            if (!prev[table.index]) return prev;
            const copy = { ...prev };
            delete copy[table.index];
            return copy;
        });
    };

    const changeKind = async (table: MigrationTable, kind: MigrationKind) => {
        if (!draft || table.kind === kind) return;
        setBusyTable(table.index);
        setEditingRow(null);
        setAddingRowTable(null);
        setErrorsOnlyTables((prev) => ({ ...prev, [table.index]: false }));
        try {
            replaceTable(await dataMigration.setKind(draft.draft_id, table.index, kind, adminTarget));
        } catch (err: any) {
            notify(err?.message || t('data_migration.update_error'), 'error');
        } finally {
            setBusyTable(null);
        }
    };

    const changeColumn = async (table: MigrationTable, field: string, column: string) => {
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
            replaceTable(await dataMigration.setMapping(draft.draft_id, table.index, mapping, adminTarget));
        } catch (err: any) {
            notify(err?.message || t('data_migration.update_error'), 'error');
        } finally {
            setBusyTable(null);
        }
    };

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
                    setWebsiteError(job.error || trWeb('web_text.l_analyse_de_ce_site_n_2fc1ca', 'L\'analyse de ce site n\'a pas abouti.'));
                    setWebsiteBlocked(Boolean(job.blocked));
                    setWebsiteJob(null);
                    setShowWebsitePanel(true);
                    setStep('home');
                }
            } catch (err: any) {
                stopWebsitePolling();
                setWebsiteError(err?.message || trWeb('web_text.impossible_de_suivre_l_analyse_du_3d62ee', 'Impossible de suivre l\'analyse du site.'));
                setWebsiteBlocked(false);
                setWebsiteJob(null);
                setShowWebsitePanel(true);
                setStep('home');
            }
        };
        void check();
        websitePollRef.current = setInterval(() => void check(), 2000);
    }, [stopWebsitePolling]);

    const startWebsiteImport = async () => {
        const trimmedUrl = websiteUrl.trim();
        if (!trimmedUrl) {
            setWebsiteError(trWeb('web_text.saisissez_l_adresse_de_votre_site_544df4', 'Saisissez l’adresse de votre site web (exemple : https://maboutique.com).'));
            setWebsiteBlocked(false);
            return;
        }
        if (!websiteOwnerConfirmed) {
            setWebsiteError(trWeb('web_text.confirmez_que_vous_etes_proprietaire_ou_44f6c6', 'Confirmez que vous êtes propriétaire ou autorisé à importer les produits de ce site.'));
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
            setWebsiteError(err?.message || trWeb('web_text.impossible_de_lancer_l_analyse_de_03040a', 'Impossible de lancer l\'analyse de ce site.'));
            setWebsiteBlocked(false);
        } finally {
            setWebsiteStarting(false);
        }
    };

    const changeOption = async (
        table: MigrationTable,
        options: { duplicate_mode?: 'skip' | 'update'; preserve_stock_on_update?: boolean; import_negative_debt_as_credit?: boolean },
    ) => {
        if (!draft) return;
        setBusyTable(table.index);
        try {
            replaceTable(await dataMigration.setOptions(draft.draft_id, table.index, options, adminTarget));
        } catch (err: any) {
            notify(err?.message || t('data_migration.update_error'), 'error');
        } finally {
            setBusyTable(null);
        }
    };

    const enrichBarcodes = async (table: MigrationTable) => {
        if (!draft) return;
        setEnrichingTable(table.index);
        try {
            const updated = await dataMigration.enrichBarcodes(draft.draft_id, table.index, adminTarget);
            replaceTable(updated);
            const count = updated.enriched_count || 0;
            notify(
                count > 0
                    ? trWeb('web_text.fiche_s_produit_enrichie_s_a_233052', '{{v0}} fiche(s) produit enrichie(s) à partir du code-barres.', { v0: (count) })
                    : trWeb('web_text.aucune_nouvelle_fiche_trouvee_pour_ces_7b87a6', 'Aucune nouvelle fiche trouvée pour ces codes-barres.'),
                count > 0 ? 'success' : 'info',
            );
        } catch (err: any) {
            notify(err?.message || trWeb('web_text.enrichissement_par_code_barres_indisponible_d99303', 'Enrichissement par code-barres indisponible.'), 'error');
        } finally {
            setEnrichingTable(null);
        }
    };

    const loadMoreRows = async (table: MigrationTable) => {
        if (!draft) return;
        const currentRows = extraRowsByTable[table.index] || table.editable_rows || [];
        setBusyTable(table.index);
        try {
            const page = await dataMigration.getRows(draft.draft_id, table.index, {
                offset: currentRows.length,
                limit: 100,
                errors_only: Boolean(errorsOnlyTables[table.index]),
            }, adminTarget);
            setExtraRowsByTable((prev) => ({
                ...prev,
                [table.index]: [...currentRows, ...page.rows.map((r) => ({ row_index: r.row_index, values: r.values }))],
            }));
            setExpandedTables((prev) => ({ ...prev, [table.index]: true }));
        } catch (err: any) {
            notify(err?.message || t('data_migration.update_error'), 'error');
        } finally {
            setBusyTable(null);
        }
    };

    const saveRowEdit = async (tableIndex: number, rowIndex: number) => {
        if (!draft) return;
        setBusyTable(tableIndex);
        try {
            replaceTable(await dataMigration.updateRow(draft.draft_id, tableIndex, rowIndex, editingValues, adminTarget));
            setEditingRow(null);
        } catch (err: any) {
            notify(err?.message || t('data_migration.update_error'), 'error');
        } finally {
            setBusyTable(null);
        }
    };

    const deleteRow = async (tableIndex: number, rowIndex: number) => {
        if (!draft) return;
        setBusyTable(tableIndex);
        try {
            replaceTable(await dataMigration.deleteRow(draft.draft_id, tableIndex, rowIndex, adminTarget));
            if (editingRow?.tableIndex === tableIndex && editingRow?.rowIndex === rowIndex) {
                setEditingRow(null);
            }
        } catch (err: any) {
            notify(err?.message || t('data_migration.update_error'), 'error');
        } finally {
            setBusyTable(null);
        }
    };

    const startAddRow = (table: MigrationTable) => {
        setEditingRow(null);
        const today = new Date().toISOString().slice(0, 10);
        setAddingValues(table.kind === 'sales' || table.kind === 'expenses' ? { date: table.last_date || today } : {});
        setAddingRowTable(table.index);
    };

    const saveNewRow = async (tableIndex: number) => {
        if (!draft) return;
        setBusyTable(tableIndex);
        try {
            replaceTable(await dataMigration.addRow(draft.draft_id, tableIndex, addingValues, adminTarget));
            setAddingRowTable(null);
            setAddingValues({});
        } catch (err: any) {
            notify(err?.message || t('data_migration.update_error'), 'error');
        } finally {
            setBusyTable(null);
        }
    };

    const runImport = async () => {
        if (!draft) return;
        setStep('importing');
        try {
            const result = await dataMigration.confirm(draft.draft_id, t('data_migration.unnamed_sales_label'), adminTarget);
            setReport(result);
            setImported(true);
            setStep('report');
            void loadBatches();
        } catch (err: any) {
            setStep('review');
            notify(err?.message || t('data_migration.import_error'), 'error');
        }
    };

    const undo = async (batch: MigrationBatch) => {
        const ok = await confirmDialog({
            title: t('data_migration.undo_title'),
            message: t('data_migration.undo_message', { file: batch.file_name }),
            confirmLabel: t('data_migration.undo_confirm'),
        });
        if (!ok) return;
        setUndoingId(batch.batch_id);
        try {
            const result = await dataMigration.undo(batch.batch_id, adminTarget);
            setImported(true);
            notify([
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
            ].filter(Boolean).join(' '), 'success');
            void loadBatches();
        } catch (err: any) {
            notify(err?.message || t('data_migration.undo_error'), 'error');
        } finally {
            setUndoingId(null);
        }
    };

    const isWebsiteDraft = Boolean(draft?.website_source_url)
        || (draft?.tables || []).some((tb) => tb.method === 'website' || (typeof tb.detected_source === 'string' && tb.detected_source.startsWith('website_')));
    const importable = (draft?.tables || []).filter((table) => table.kind !== 'ignore');
    const totalProductsAction = importable.reduce((acc, tb) => acc + (tb.products_ready || 0) + (tb.products_to_update || 0), 0);
    const canImport = importable.length > 0
        && importable.every((table) => table.missing_fields.length === 0)
        && importable.some((table) =>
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

    const meta = 'text-xs leading-5 text-slate-400';

    const renderTextPanel = () => (
        <div className="space-y-2.5 rounded-2xl border border-white/10 bg-white/5 p-3.5">
            <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-bold text-white">{trWeb('web_text.coller_un_texte_ou_dicter_vos_8a2182', 'Coller un texte ou dicter vos données')}</p>
                <button
                    type="button"
                    onClick={isRecording ? stopRecording : () => void startRecording()}
                    disabled={isTranscribing}
                    className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold transition-colors ${isRecording ? 'bg-rose-500 text-white animate-pulse' : 'bg-white/10 text-slate-200 hover:bg-white/20'}`}
                >
                    {isTranscribing ? <Loader2 size={13} className="animate-spin" /> : isRecording ? <MicOff size={13} /> : <Mic size={13} />}
                    {isTranscribing ? 'Transcription…' : isRecording ? trWeb('web_text.arreter_la_dictee_8026b6', 'Arrêter la dictée') : 'Dicter'}
                </button>
            </div>
            <textarea
                rows={4}
                value={freeText}
                onChange={(e) => setFreeText(e.target.value)}
                placeholder={trWeb('web_text.ex_une_ligne_par_article_client_7500be', 'Ex. une ligne par article, client ou dépense (texte copié depuis WhatsApp, Notes ou dicté à la voix)…')}
                className="w-full rounded-xl border border-white/10 bg-slate-950/60 px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-primary focus:outline-none"
            />
            <div className="flex justify-end gap-2">
                <Button variant="secondary" size="sm" onClick={() => setShowTextPanel(false)}>
                    {trWeb('web_text.fermer_5ab4ec', 'Fermer')} </Button>
                <Button size="sm" disabled={!freeText.trim() || appendingFiles} loading={appendingFiles} onClick={() => void analyzeFreeText()}>
                    <Sparkles size={14} /> {trWeb('web_text.analyser_ce_texte_9f5e9f', 'Analyser ce texte')} </Button>
            </div>
        </div>
    );

    const renderWebsitePanel = () => (
        <div className="space-y-3 rounded-2xl border border-sky-400/30 bg-sky-500/[0.06] p-4">
            <div className="flex items-start justify-between gap-2">
                <div>
                    <p className="flex items-center gap-2 text-sm font-bold text-white">
                        <Globe size={16} className="text-sky-400" />
                        {t('data_migration.website_title', { defaultValue: 'Importer depuis mon site web' })}
                    </p>
                    <p className="mt-1 text-xs leading-5 text-slate-300">
                        {t('data_migration.website_intro', {
                            defaultValue: 'Fonctionne avec Shopify, WooCommerce et la plupart des sites structurés (Schema.org). Les produits, catégories, variantes, photos (jusqu’à 10) et collections alimentent directement votre stock.',
                        })}
                    </p>
                </div>
                <button
                    type="button"
                    onClick={() => setShowWebsitePanel(false)}
                    className="text-slate-400 hover:text-white"
                    aria-label={trWeb('web_text.fermer_5ab4ec', 'Fermer')}
                >
                    <X size={16} />
                </button>
            </div>
            <div className="grid gap-3 sm:grid-cols-[1fr_140px]">
                <label className="block text-xs font-bold text-slate-300">
                    {t('data_migration.website_url_label', { defaultValue: 'Adresse du site web' })}
                    <input
                        type="url"
                        value={websiteUrl}
                        onChange={(e) => setWebsiteUrl(e.target.value)}
                        placeholder="https://maboutique.com"
                        className="mt-1 w-full rounded-xl border border-white/15 bg-slate-950/60 px-3 py-2 text-sm font-normal text-white placeholder:text-slate-500 focus:border-sky-400 focus:outline-none"
                    />
                </label>
                <label className="block text-xs font-bold text-slate-300">
                    {t('data_migration.website_default_qty', { defaultValue: 'Qté en stock' })}
                    <input
                        type="number"
                        min={0}
                        step="1"
                        value={websiteDefaultQty}
                        onChange={(e) => setWebsiteDefaultQty(e.target.value)}
                        className="mt-1 w-full rounded-xl border border-white/15 bg-slate-950/60 px-3 py-2 text-sm font-normal text-white focus:border-sky-400 focus:outline-none"
                    />
                </label>
            </div>
            <p className="text-[11px] leading-4 text-slate-400">
                {trWeb('web_text.la_plupart_des_sites_ne_publient_6cf665', 'La plupart des sites ne publient pas les quantités exactes. Les articles indiqués « en stock » recevront cette quantité initiale (ajustable avant l’import ou en inventaire).')}
            </p>
            {websiteDefaultQty.trim() === '0' && (
                <p className="text-[11px] font-semibold leading-4 text-amber-300">
                    Avec 0, tous les produits seront importés en rupture de stock (et masqués par défaut sur votre boutique en ligne).
                </p>
            )}
            <div className="space-y-2 text-xs text-slate-200">
                <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2">
                    <span>{trWeb('web_text.creer_aussi_les_collections_e_commerce_6de832', 'Créer aussi les collections e-commerce')}</span>
                    <input
                        type="checkbox"
                        checked={websiteCreateCollections}
                        onChange={(e) => setWebsiteCreateCollections(e.target.checked)}
                        className="h-4 w-4 accent-primary"
                    />
                </label>
                <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2">
                    <span>{trWeb('web_text.ne_pas_ecraser_les_quantites_deja_cf11cf', 'Ne pas écraser les quantités déjà en stock lors d’une mise à jour')}</span>
                    <input
                        type="checkbox"
                        checked={websitePreserveStock}
                        onChange={(e) => setWebsitePreserveStock(e.target.checked)}
                        className="h-4 w-4 accent-primary"
                    />
                </label>
                <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2">
                    <input
                        type="checkbox"
                        checked={websiteOwnerConfirmed}
                        onChange={(e) => setWebsiteOwnerConfirmed(e.target.checked)}
                        className="mt-0.5 h-4 w-4 accent-primary"
                    />
                    <span className="leading-4">
                        {t('data_migration.website_owner_confirm', {
                            defaultValue: 'Je confirme être propriétaire de ce site ou autorisé à importer son catalogue.',
                        })}
                    </span>
                </label>
            </div>
            {websiteError && (
                <div className={`space-y-2 rounded-xl border p-3 text-xs ${websiteBlocked ? 'border-amber-400/40 bg-amber-500/10 text-amber-200' : 'border-rose-500/30 bg-rose-500/10 text-rose-200'}`}>
                    <div className="flex items-start gap-2">
                        <AlertCircle size={15} className="mt-0.5 shrink-0" />
                        <span>{websiteError}</span>
                    </div>
                    {websiteBlocked && (
                        <button
                            type="button"
                            onClick={() => {
                                setShowWebsitePanel(false);
                                fileInput.current?.click();
                            }}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400/40 bg-amber-500/20 px-2.5 py-1 font-bold text-amber-100 hover:bg-amber-500/30"
                        >
                            <FileUp size={13} /> {trWeb('web_text.importer_un_fichier_csv_excel_a_7fcefd', 'Importer un fichier CSV / Excel à la place')} </button>
                    )}
                </div>
            )}
            <div className="flex justify-end gap-2">
                <Button variant="secondary" size="sm" onClick={() => setShowWebsitePanel(false)}>
                    {t('common.cancel')}
                </Button>
                <Button
                    size="sm"
                    loading={websiteStarting}
                    disabled={websiteStarting || !websiteUrl.trim() || !websiteOwnerConfirmed}
                    onClick={() => void startWebsiteImport()}
                >
                    <Globe size={15} />
                    {t('data_migration.website_analyze_button', { defaultValue: 'Analyser mon site' })}
                </Button>
            </div>
        </div>
    );

    const renderHome = () => (
        <div className="space-y-4">
            {showWebsitePanel && !adminTarget && renderWebsitePanel()}

            {!showWebsitePanel && (
                <>
                    <p className="text-sm leading-relaxed text-slate-300">{t('data_migration.intro')}</p>
                    <ul className="space-y-1.5">
                        {['tip_export', 'tip_notebook', 'tip_safe'].map((key) => (
                            <li key={key} className="flex items-start gap-2 text-sm text-slate-200">
                                <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-emerald-400" />
                                <span>{t(`data_migration.${key}`)}</span>
                            </li>
                        ))}
                    </ul>
                </>
            )}

            <input ref={fileInput} type="file" multiple accept={ACCEPTED_FILES} className="hidden" onChange={onFileChosen} />

            {!adminTarget && !showWebsitePanel && (
                <button
                    type="button"
                    onClick={() => {
                        setWebsiteError(null);
                        setWebsiteBlocked(false);
                        setShowWebsitePanel(true);
                    }}
                    className="flex w-full items-center gap-3 rounded-2xl border border-sky-400/35 bg-sky-500/[0.08] p-4 text-left transition-colors hover:bg-sky-500/[0.14]"
                >
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sky-500/20 text-sky-300">
                        <Globe size={20} />
                    </div>
                    <div className="min-w-0 flex-1">
                        <p className="text-sm font-bold text-white">{t('data_migration.website_card_title', { defaultValue: 'Importer depuis un site web' })}</p>
                        <p className="mt-0.5 text-xs text-slate-300">
                            {t('data_migration.website_card_hint', { defaultValue: 'Shopify, WooCommerce ou site structuré : produits, catégories, variantes, photos et collections.' })}
                        </p>
                    </div>
                </button>
            )}

            {queuedFiles.length > 0 && (
                <div className="space-y-2 rounded-2xl border border-primary/30 bg-primary/5 p-4">
                    <div className="flex items-center justify-between">
                        <p className="text-sm font-bold text-white">
                            {queuedFiles.length === 1 ? trWeb('web_text.1_document_pret_a_analyser_bfcb55', '1 document prêt à analyser') : trWeb('web_text.documents_prets_a_analyser_22b74e', '{{v0}} documents prêts à analyser', { v0: (queuedFiles.length) })}
                        </p>
                        <button type="button" onClick={() => setQueuedFiles([])} className="text-xs font-semibold text-rose-300 hover:text-rose-200">
                            {trWeb('web_text.tout_retirer_0dfabe', 'Tout retirer')} </button>
                    </div>
                    <div className="max-h-40 space-y-1.5 overflow-y-auto">
                        {queuedFiles.map((file, idx) => (
                            <div key={`${file.name}-${idx}`} className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs text-slate-200">
                                <span className="truncate">{file.name}</span>
                                <button
                                    type="button"
                                    onClick={() => setQueuedFiles((prev) => prev.filter((_, i) => i !== idx))}
                                    className="text-slate-400 hover:text-white"
                                >
                                    <X size={14} />
                                </button>
                            </div>
                        ))}
                    </div>
                    <Button className="w-full" onClick={() => void analyze(queuedFiles)}>
                        <Sparkles size={16} />
                        {queuedFiles.length === 1 ? trWeb('web_text.analyser_ce_document_5fb72d', 'Analyser ce document') : trWeb('web_text.analyser_les_documents_41b953', 'Analyser les {{v0}} documents', { v0: (queuedFiles.length) })}
                    </Button>
                </div>
            )}

            <Button variant={queuedFiles.length > 0 ? 'secondary' : 'primary'} className="w-full" onClick={() => fileInput.current?.click()}>
                <FileUp size={18} />
                {queuedFiles.length > 0 ? trWeb('web_text.ajouter_d_autres_fichiers_ou_photos_56b321', 'Ajouter d’autres fichiers ou photos') : trWeb('web_text.choisir_un_ou_plusieurs_fichiers_photos_612df2', 'Choisir un ou plusieurs fichiers / photos')}
            </Button>

            <div className="grid gap-2 sm:grid-cols-2">
                <Button variant="secondary" size="sm" onClick={() => setShowTextPanel((v) => !v)}>
                    <Mic size={15} /> {trWeb('web_text.texte_ou_dictee_vocale_7111cd', 'Texte ou dictée vocale')} </Button>
                {!adminTarget ? (
                    <Button variant="secondary" size="sm" loading={downloadingTemplate} onClick={() => void handleDownloadTemplate()}>
                        <Download size={15} /> {trWeb('web_text.telecharger_le_modele_excel_70a5a1', 'Télécharger le modèle Excel')} </Button>
                ) : (
                    <Button variant="secondary" size="sm" onClick={() => setShowGuides((v) => !v)}>
                        <BookOpen size={15} /> Guides d’export
                    </Button>
                )}
            </div>

            {showTextPanel && renderTextPanel()}

            {!adminTarget && (
                <button
                    type="button"
                    onClick={() => setShowGuides((v) => !v)}
                    className="flex w-full items-center justify-between rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-2.5 text-xs font-semibold text-slate-300 hover:bg-white/5"
                >
                    <span className="flex items-center gap-2"><BookOpen size={14} className="text-primary" /> {trWeb('web_text.comment_exporter_depuis_votre_ancien_logiciel_7dd5dc', 'Comment exporter depuis votre ancien logiciel ?')}</span>
                    {showGuides ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                </button>
            )}

            {showGuides && (
                <div className="grid gap-2 sm:grid-cols-2">
                    {EXPORT_GUIDES.map((guide) => (
                        <div key={guide.name} className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
                            <p className="text-xs font-bold text-white">{guide.name}</p>
                            <ol className="mt-1.5 list-decimal space-y-1 pl-4 text-[11px] leading-4 text-slate-400">
                                {guide.steps.map((s, idx) => <li key={idx}>{s}</li>)}
                            </ol>
                        </div>
                    ))}
                </div>
            )}

            <p className="text-center text-xs text-slate-500">
                {trWeb('web_text.jusqu_a_10_fichiers_ou_photos_c79231', 'Jusqu’à 10 fichiers ou photos par lot.')} {t('data_migration.formats')}
            </p>
            {error && (
                <div className="flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-sm text-rose-200">
                    <AlertCircle size={16} className="mt-0.5 shrink-0" />
                    <span className="whitespace-pre-line">{error}</span>
                </div>
            )}
            {batches.length > 0 && (
                <div className="space-y-2 pt-2">
                    <h4 className="text-sm font-bold text-white">{t('data_migration.history_title')}</h4>
                    {batches.map((batch) => (
                        <div key={batch.batch_id} className="flex items-center gap-3 rounded-xl border border-white/10 bg-white/5 p-3">
                            <div className="min-w-0 flex-1">
                                <p className="truncate text-sm font-semibold text-white">{batch.file_name}</p>
                                <p className={meta}>
                                    {formatDay(batch.created_at)} · {t('data_migration.history_counts', {
                                        products: batch.report?.products_created || 0,
                                        suppliers: batch.report?.suppliers_created || 0,
                                        customers: batch.report?.customers_created || 0,
                                        sales: batch.report?.sales_created || 0,
                                        expenses: batch.report?.expenses_created || 0,
                                    })}
                                    {batch.concierge_admin_email ? ` · via ${batch.concierge_admin_email}` : ''}
                                </p>
                                {batch.status === 'undone' && <p className="text-xs text-rose-300">{t('data_migration.history_undone')}</p>}
                            </div>
                            {batch.can_undo && (
                                <Button variant="danger" size="sm" loading={undoingId === batch.batch_id} onClick={() => void undo(batch)}>
                                    {t('data_migration.undo')}
                                </Button>
                            )}
                        </div>
                    ))}
                </div>
            )}
        </div>
    );

    const renderWaiting = (title: string, body: string) => (
        <div className="flex flex-col items-center gap-3 py-12 text-center">
            <Loader2 size={32} className="animate-spin text-primary" />
            <p className="font-bold text-white">{title}</p>
            <p className="text-sm text-slate-400">{body}</p>
        </div>
    );

    const renderSummary = (table: MigrationTable) => {
        if (table.missing_fields.length > 0) {
            return (
                <div className="flex items-start gap-2 rounded-xl bg-amber-500/10 p-3 text-sm text-amber-200">
                    <AlertCircle size={16} className="mt-0.5 shrink-0" />
                    <span>{t('data_migration.missing_column', { field: table.missing_fields.map(fieldLabel).join(', ') })}</span>
                </div>
            );
        }
        if (table.kind === 'products') {
            const allPreviewOutOfStock = table.preview.length > 0 && table.preview.every((row) => {
                const rawQty = String(row.quantity ?? '').trim().replace(',', '.');
                return rawQty !== '' && Number.isFinite(Number(rawQty)) && Number(rawQty) <= 0;
            });
            return (
                <div className="space-y-1">
                    <p className="text-sm font-bold text-white">{t('data_migration.products_ready', { count: table.products_ready || 0 })}</p>
                    {!!table.products_to_update && <p className="text-xs font-semibold text-sky-300">{t('data_migration.products_to_update', { count: table.products_to_update })}</p>}
                    {!!table.variants_count && <p className={meta}>{t('data_migration.variants_count', { count: table.variants_count })}</p>}
                    {!!table.products_skipped && <p className={meta}>{t('data_migration.products_skipped', { count: table.products_skipped })}</p>}
                    {allPreviewOutOfStock && (
                        <div className="mt-2 flex items-start gap-2 rounded-xl border border-amber-400/30 bg-amber-500/10 p-2.5 text-xs text-amber-200">
                            <AlertCircle size={14} className="mt-0.5 shrink-0" />
                            <span>Ces articles ont une quantité à 0 : ils apparaîtront en rupture de stock tant que vous n’aurez pas saisi vos quantités.</span>
                        </div>
                    )}
                </div>
            );
        }
        if (table.kind === 'suppliers') {
            return (
                <div className="space-y-1">
                    <p className="text-sm font-bold text-white">{t('data_migration.suppliers_ready', { count: table.suppliers_ready || 0 })}</p>
                    {!!table.suppliers_balance_total && <p className={meta}>{t('data_migration.suppliers_balance', { amount: money(table.suppliers_balance_total) })}</p>}
                    {!!table.suppliers_skipped && <p className={meta}>{t('data_migration.suppliers_skipped', { count: table.suppliers_skipped })}</p>}
                </div>
            );
        }
        if (table.kind === 'customers') {
            return (
                <div className="space-y-1">
                    <p className="text-sm font-bold text-white">{t('data_migration.customers_ready', { count: table.customers_ready || 0 })}</p>
                    {!!table.customers_to_update && <p className="text-xs font-semibold text-sky-300">{t('data_migration.customers_to_update', { count: table.customers_to_update })}</p>}
                    {!!table.debtors && <p className={meta}>{t('data_migration.customers_debt', { count: table.debtors, amount: money(table.debt_total) })}</p>}
                    {!!table.credit_total && <p className="text-xs text-emerald-300">{t('data_migration.credit_total', { amount: money(table.credit_total) })}</p>}
                    {!!table.merged_lines && <p className={meta}>{t('data_migration.customers_merged', { count: table.merged_lines })}</p>}
                    {!!table.customers_skipped && <p className={meta}>{t('data_migration.customers_skipped', { count: table.customers_skipped })}</p>}
                    <p className={meta}>{t('data_migration.customers_rules')}</p>
                </div>
            );
        }
        if (table.kind === 'expenses') {
            return (
                <div>
                    <p className="text-sm font-bold text-white">{t('data_migration.expenses_ready', { count: table.expenses_ready || 0 })}</p>
                    {!!table.expenses_ready && (
                        <p className={meta}>{t('data_migration.sales_period', { from: formatDay(table.first_date), to: formatDay(table.last_date), amount: money(table.expenses_total) })}</p>
                    )}
                    {(table.categories || []).slice(0, 5).map((item) => (
                        <p key={item.category} className={meta}>{categoryName(item.category)} : {money(item.amount)}</p>
                    ))}
                    {!!table.already_imported && <p className={meta}>{t('data_migration.already_imported', { count: table.already_imported })}</p>}
                    {!!table.merchandise_total && <p className="text-xs leading-5 text-sky-300">{t('data_migration.merchandise_warning', { amount: money(table.merchandise_total) })}</p>}
                    <p className={meta}>{t('data_migration.expenses_rules')}</p>
                </div>
            );
        }
        return (
            <div>
                <p className="text-sm font-bold text-white">{t('data_migration.sales_ready', { count: table.sales_ready || 0 })}</p>
                {!!table.sales_ready && (
                    <p className={meta}>{t('data_migration.sales_period', { from: formatDay(table.first_date), to: formatDay(table.last_date), amount: money(table.revenue) })}</p>
                )}
                {!!table.already_imported && <p className={meta}>{t('data_migration.already_imported', { count: table.already_imported })}</p>}
                {!!table.unmatched_lines && (
                    <p className={meta}>{t('data_migration.unmatched', { count: table.unmatched_lines, names: (table.unmatched_names || []).slice(0, 3).join(', ') })}</p>
                )}
                <p className={meta}>{t('data_migration.sales_rules')}</p>
            </div>
        );
    };

    const renderRowForm = (fieldsList: string[], values: Record<string, string>, onChange: (field: string, val: string) => void, onSave: () => void, onCancel: () => void, saveLabel: string) => (
        <div className="space-y-3 rounded-xl border border-primary/30 bg-slate-950/60 p-3">
            <div className="grid gap-2.5 sm:grid-cols-2">
                {fieldsList.map((field) => (
                    <label key={field} className="block text-[11px] font-bold text-slate-400">
                        {fieldLabel(field)}
                        <input
                            type="text"
                            value={values[field] ?? ''}
                            onChange={(e) => onChange(field, e.target.value)}
                            className="mt-1 w-full rounded-lg border border-white/10 bg-white/5 px-2.5 py-1.5 text-xs font-normal text-white focus:border-primary focus:outline-none"
                        />
                    </label>
                ))}
            </div>
            <div className="flex justify-end gap-2">
                <button type="button" onClick={onCancel} className="rounded-lg border border-white/10 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-white/10">
                    {t('common.cancel')}
                </button>
                <button type="button" onClick={onSave} className="rounded-lg bg-primary px-3 py-1.5 text-xs font-bold text-white hover:bg-primary/90">
                    {saveLabel}
                </button>
            </div>
        </div>
    );

    const renderTable = (table: MigrationTable) => {
        const busy = busyTable === table.index;
        const enriching = enrichingTable === table.index;
        const editing = editingTable === table.index;
        const fields = table.kind === 'ignore' ? [] : FIELDS[table.kind];
        const editableFields = table.kind === 'ignore' ? [] : EDITABLE_FIELDS[table.kind];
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

        return (
            <div key={table.index} className="space-y-3 rounded-2xl border border-white/10 bg-white/5 p-4">
                <div className="flex flex-wrap items-center gap-2">
                    {isWebsiteTable ? <Globe size={18} className="text-primary" /> : <Table2 size={18} className="text-primary" />}
                    <p className="min-w-0 flex-1 truncate font-semibold text-white">{table.name}</p>
                    {detectedLabel && (
                        <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-bold text-emerald-300">
                            {trWeb('web_text.export_f3e4fa', 'Export')} {detectedLabel}
                        </span>
                    )}
                    <span className="text-xs text-slate-400">{t('data_migration.rows', { count: table.row_count })}</span>
                </div>

                {isWebsiteTable ? (
                    table.kind !== 'products' ? (
                        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-amber-400/30 bg-amber-500/10 p-3 text-xs text-amber-200">
                            <AlertCircle size={15} className="shrink-0" />
                            <span className="flex-1">Ce catalogue provient de votre site web : il contient uniquement des produits.</span>
                            <button
                                type="button"
                                disabled={busy}
                                onClick={() => void changeKind(table, 'products')}
                                className="rounded-full border border-primary bg-primary px-3 py-1 text-xs font-bold text-white"
                            >
                                Rétablir en produits
                            </button>
                        </div>
                    ) : null
                ) : (
                    <div>
                        <p className="mb-2 text-xs font-bold text-slate-400">{t('data_migration.kind_question')}</p>
                        <div className="flex flex-wrap gap-2">
                            {KINDS.map((kind) => (
                                <button
                                    key={kind}
                                    type="button"
                                    disabled={busy}
                                    onClick={() => void changeKind(table, kind)}
                                    className={`rounded-full border px-3 py-1.5 text-sm transition-colors ${table.kind === kind ? 'border-primary bg-primary font-bold text-white' : 'border-white/10 text-slate-200 hover:bg-white/10'}`}
                                >
                                    {t(`data_migration.kind_${kind}`)}
                                </button>
                            ))}
                        </div>
                        {(table.method === 'ai' || table.method === 'ai_document') && (
                            <p className="mt-2 flex items-center gap-1 text-xs font-semibold text-primary">
                                <Sparkles size={12} /> {t(table.method === 'ai' ? 'data_migration.recognized_ai' : 'data_migration.read_by_ai')}
                            </p>
                        )}
                    </div>
                )}

                {!!table.note && table.kind !== 'ignore' && (
                    <div className="flex items-start gap-2 rounded-xl border border-amber-400/30 bg-amber-500/10 p-3 text-xs text-amber-200">
                        <AlertCircle size={15} className="mt-0.5 shrink-0" />
                        <span>{table.note}</span>
                    </div>
                )}

                {busy && <Loader2 size={20} className="animate-spin text-primary" />}

                {!busy && table.kind !== 'ignore' && (
                    <>
                        {renderSummary(table)}

                        {(table.kind === 'products' || table.kind === 'customers') && (
                            <div className="space-y-2 rounded-xl border border-white/10 bg-black/20 p-2.5">
                                <div className="flex flex-wrap items-center gap-2">
                                    <span className="text-[11px] font-bold text-slate-400">Doublons :</span>
                                    {(['skip', 'update'] as const).map((mode) => (
                                        <button
                                            key={mode}
                                            type="button"
                                            onClick={() => void changeOption(table, { duplicate_mode: mode })}
                                            className={`rounded-full px-3 py-1 text-xs font-semibold transition-colors ${dupMode === mode ? 'bg-primary text-white' : 'bg-white/5 text-slate-300 hover:bg-white/10'}`}
                                        >
                                            {mode === 'skip' ? trWeb('web_text.ignorer_les_doublons_fb2da5', 'Ignorer les doublons') : trWeb('web_text.mettre_a_jour_les_existants_8b2d23', 'Mettre à jour les existants')}
                                        </button>
                                    ))}
                                    {table.kind === 'products' && (
                                        <button
                                            type="button"
                                            disabled={enriching}
                                            onClick={() => void enrichBarcodes(table)}
                                            className="ml-auto inline-flex items-center gap-1.5 rounded-full border border-primary/40 bg-primary/10 px-3 py-1 text-xs font-bold text-primary hover:bg-primary/20 disabled:opacity-50"
                                        >
                                            {enriching ? <Loader2 size={12} className="animate-spin" /> : <Sparkles size={12} />}
                                            {trWeb('web_text.enrichir_par_codes_barres_aef305', 'Enrichir par codes-barres')} </button>
                                    )}
                                </div>
                                {table.kind === 'products' && dupMode === 'update' && (
                                    <label className="flex cursor-pointer items-center justify-between gap-3 rounded-lg border border-sky-400/20 bg-sky-500/5 px-2.5 py-1.5 text-xs text-slate-200">
                                        <span>{trWeb('web_text.ne_pas_ecraser_les_quantites_en_324559', 'Ne pas écraser les quantités en stock')}</span>
                                        <input
                                            type="checkbox"
                                            checked={Boolean(table.preserve_stock_on_update)}
                                            onChange={(e) => void changeOption(table, { preserve_stock_on_update: e.target.checked })}
                                            className="h-4 w-4 accent-primary"
                                        />
                                    </label>
                                )}
                            </div>
                        )}

                        {table.kind === 'customers' && ((table.negative_debt_count || 0) > 0 || table.import_negative_debt_as_credit) && (
                            <label className="flex items-center justify-between gap-3 rounded-xl border border-emerald-500/20 bg-emerald-500/5 px-3 py-2 text-xs text-slate-200 cursor-pointer">
                                <span>
                                    {trWeb('web_text.convertir_les_soldes_negatifs_c3a111', 'Convertir les soldes négatifs (')}{table.negative_debt_count || 0}{trWeb('web_text.en_avoirs_clients_21ddd3', ') en avoirs clients')} </span>
                                <input
                                    type="checkbox"
                                    checked={Boolean(table.import_negative_debt_as_credit)}
                                    onChange={(e) => void changeOption(table, { import_negative_debt_as_credit: e.target.checked })}
                                    className="h-4 w-4 accent-primary"
                                />
                            </label>
                        )}

                        {!!table.error_count && (
                            <div className="space-y-1">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <p className="text-xs text-amber-300">{t('data_migration.rows_rejected', { count: table.error_count })}</p>
                                    {errorRows.length > 0 && (
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setErrorsOnlyTables((prev) => ({ ...prev, [table.index]: !errorsOnly }));
                                                setExpandedTables((prev) => ({ ...prev, [table.index]: true }));
                                            }}
                                            className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold transition-colors ${errorsOnly ? 'border-amber-400 bg-amber-500/20 text-amber-200' : 'border-white/10 text-slate-300 hover:bg-white/10'}`}
                                        >
                                            {errorsOnly ? trWeb('web_text.afficher_toutes_les_lignes_7fbe97', 'Afficher toutes les lignes') : trWeb('web_text.lignes_a_corriger_uniquement_a03817', 'Lignes à corriger uniquement ({{v0}})', { v0: (errorRows.length) })}
                                        </button>
                                    )}
                                </div>
                                {!errorsOnly && (table.errors || []).slice(0, 3).map((item, position) => (
                                    <p key={position} className={meta}>{item.row ? `${t('data_migration.line', { line: item.row })} : ` : ''}{item.error}</p>
                                ))}
                            </div>
                        )}

                        {!isWebsiteTable && (
                            <>
                                <button type="button" onClick={() => setEditingTable(editing ? null : table.index)} className="flex items-center gap-1 text-sm font-semibold text-primary">
                                    {editing ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                                    {editing ? t('data_migration.hide_columns') : t('data_migration.check_columns')}
                                </button>
                                {editing && (
                                    <div className="grid gap-3 sm:grid-cols-2">
                                        {fields.map((field) => (
                                            <label key={field} className="block text-xs font-bold text-slate-400">
                                                {fieldLabel(field)}
                                                <select
                                                    value={table.mapping[field] || ''}
                                                    disabled={table.method === 'ai_document'}
                                                    onChange={(event) => void changeColumn(table, field, event.target.value)}
                                                    className="mt-1 w-full rounded-xl border border-white/10 bg-slate-950/60 px-3 py-2 text-sm font-normal text-white"
                                                >
                                                    <option value="">{t('data_migration.no_column')}</option>
                                                    {table.columns.map((column) => (
                                                        <option key={column} value={column}>
                                                            {table.method === 'ai_document' ? fieldLabel(column) : column}
                                                        </option>
                                                    ))}
                                                </select>
                                            </label>
                                        ))}
                                    </div>
                                )}
                            </>
                        )}

                        <div className="space-y-2.5 pt-1">
                            <div className="flex items-center justify-between gap-2">
                                <p className="text-xs font-bold text-slate-400">
                                    {errorsOnly
                                        ? trWeb('web_text.lignes_a_corriger_fa2b98', 'Lignes à corriger ({{v0}})', { v0: (baseRows.length) })
                                        : trWeb('web_text.apercu_detaille_0112fb', 'Aperçu détaillé ({{v0}}{{v1}})', { v0: (baseRows.length), v1: (table.row_count > baseRows.length ? ` sur ${table.row_count}` : '') })}
                                </p>
                                <button
                                    type="button"
                                    onClick={() => startAddRow(table)}
                                    className="flex items-center gap-1 text-xs font-bold text-primary hover:underline"
                                >
                                    <Plus size={14} /> {trWeb('web_text.ajouter_une_ligne_ba241f', 'Ajouter une ligne')} </button>
                            </div>

                            {addingRowTable === table.index && renderRowForm(
                                editableFields,
                                addingValues,
                                (field, val) => setAddingValues((prev) => ({ ...prev, [field]: val })),
                                () => void saveNewRow(table.index),
                                () => setAddingRowTable(null),
                                'Ajouter',
                            )}

                            <div className="space-y-2">
                                {visibleRows.map(({ row_index, values, error: rowError, line }) => {
                                    const isEditingThis = editingRow?.tableIndex === table.index && editingRow?.rowIndex === row_index;
                                    const filled = fields.filter((field) => values[field]);
                                    const imgUrl = (values.image_url || '').trim();
                                    const hasHttpImage = imgUrl.startsWith('http://') || imgUrl.startsWith('https://');
                                    const variantLabel = values.variant_name || [values.option1_value, values.option2_value, values.option3_value].filter(Boolean).join(' / ');
                                    const rawQtyStr = (values.quantity ?? '').trim();
                                    const hasQty = rawQtyStr !== '';
                                    const qtyNum = hasQty ? Number(rawQtyStr.replace(',', '.')) : NaN;
                                    const isOutOfStock = hasQty && Number.isFinite(qtyNum) && qtyNum <= 0;
                                    return (
                                        <div key={`${errorsOnly ? 'err' : 'all'}-${row_index}`} className={`rounded-xl border p-3 space-y-2 ${rowError ? 'border-amber-500/30 bg-amber-500/5' : 'border-white/10 bg-slate-900/50'}`}>
                                            {rowError && (
                                                <p className="text-[11px] font-semibold text-amber-300">
                                                    Ligne {line} : {rowError}
                                                </p>
                                            )}
                                            {table.kind === 'products' && !isEditingThis ? (
                                                <div className="flex items-start gap-3">
                                                    <div className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-white/10 bg-white/5">
                                                        {hasHttpImage ? (
                                                            <img src={imgUrl} alt="" loading="lazy" className="h-full w-full object-cover" />
                                                        ) : (
                                                            <Package size={18} className="text-slate-500" />
                                                        )}
                                                    </div>
                                                    <div className="min-w-0 flex-1 space-y-1">
                                                        <div className="flex items-start justify-between gap-2">
                                                            <p className="line-clamp-2 text-sm font-semibold text-white">
                                                                {values.name || `Produit #${row_index + 1}`}
                                                            </p>
                                                            <div className="flex shrink-0 items-center gap-2">
                                                                <button
                                                                    type="button"
                                                                    onClick={() => {
                                                                        setAddingRowTable(null);
                                                                        setEditingRow({ tableIndex: table.index, rowIndex: row_index });
                                                                        setEditingValues({ ...values });
                                                                    }}
                                                                    className="text-slate-400 hover:text-primary"
                                                                    aria-label="Modifier cette ligne"
                                                                >
                                                                    <Edit2 size={14} />
                                                                </button>
                                                                <button
                                                                    type="button"
                                                                    onClick={() => void deleteRow(table.index, row_index)}
                                                                    className="text-slate-400 hover:text-rose-400"
                                                                    aria-label="Retirer cette ligne"
                                                                >
                                                                    <Trash2 size={14} />
                                                                </button>
                                                            </div>
                                                        </div>
                                                        <div className="flex flex-wrap gap-1.5 text-[11px]">
                                                            {!!values.selling_price && (
                                                                <span className="rounded-md border border-white/10 bg-slate-950/60 px-2 py-0.5 text-slate-200">
                                                                    Prix : <strong className="text-white">{values.selling_price}</strong>
                                                                </span>
                                                            )}
                                                            {hasQty && (
                                                                <span className={`rounded-md border px-2 py-0.5 font-semibold ${isOutOfStock ? 'border-amber-400/40 bg-amber-500/10 text-amber-300' : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'}`}>
                                                                    {isOutOfStock ? 'Rupture (0)' : `Stock : ${rawQtyStr}`}
                                                                </span>
                                                            )}
                                                            {!!values.category_name && (
                                                                <span className="rounded-md border border-white/10 bg-slate-950/60 px-2 py-0.5 text-slate-200">
                                                                    {values.category_name}
                                                                </span>
                                                            )}
                                                            {!!variantLabel && (
                                                                <span className="rounded-md border border-white/10 bg-slate-950/60 px-2 py-0.5 text-slate-200">
                                                                    {variantLabel}
                                                                </span>
                                                            )}
                                                            {!!values.sku && (
                                                                <span className="rounded-md border border-white/10 bg-slate-950/60 px-2 py-0.5 text-slate-300">
                                                                    Réf. : {values.sku}
                                                                </span>
                                                            )}
                                                        </div>
                                                        {!!values.description && (
                                                            <p className="line-clamp-2 text-[11px] leading-4 text-slate-300">
                                                                {values.description}
                                                            </p>
                                                        )}
                                                    </div>
                                                </div>
                                            ) : (
                                                <>
                                                    <div className="flex items-start justify-between gap-2">
                                                        <div className="min-w-0 flex-1 space-y-1">
                                                            <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs">
                                                                {filled.map((field) => (
                                                                    <span key={field} className="text-slate-300">
                                                                        <span className="text-slate-500">{fieldLabel(field)} : </span>
                                                                        <span className="font-semibold text-white">{values[field]}</span>
                                                                    </span>
                                                                ))}
                                                            </div>
                                                        </div>
                                                        <div className="flex shrink-0 items-center gap-2">
                                                            <button
                                                                type="button"
                                                                onClick={() => {
                                                                    setAddingRowTable(null);
                                                                    setEditingRow({ tableIndex: table.index, rowIndex: row_index });
                                                                    setEditingValues({ ...values });
                                                                }}
                                                                className="text-slate-400 hover:text-primary"
                                                                aria-label={trWeb('web_text.modifier_cette_ligne_390d3b', 'Modifier cette ligne')}
                                                            >
                                                                <Edit2 size={14} />
                                                            </button>
                                                            <button
                                                                type="button"
                                                                onClick={() => void deleteRow(table.index, row_index)}
                                                                className="text-slate-400 hover:text-rose-400"
                                                                aria-label={trWeb('web_text.retirer_cette_ligne_8206f6', 'Retirer cette ligne')}
                                                            >
                                                                <Trash2 size={14} />
                                                            </button>
                                                        </div>
                                                    </div>
                                                    {isEditingThis && renderRowForm(
                                                        editableFields,
                                                        editingValues,
                                                        (field, val) => setEditingValues((prev) => ({ ...prev, [field]: val })),
                                                        () => void saveRowEdit(table.index, row_index),
                                                        () => setEditingRow(null),
                                                        'Enregistrer',
                                                    )}
                                                </>
                                            )}
                                        </div>
                                    );
                                })}
                            </div>

                            <div className="flex flex-wrap items-center gap-4">
                                {baseRows.length > PREVIEW_INITIAL_LIMIT && (
                                    <button
                                        type="button"
                                        onClick={() => setExpandedTables((prev) => ({ ...prev, [table.index]: !isExpanded }))}
                                        className="flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
                                    >
                                        {isExpanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                                        {isExpanded ? trWeb('web_text.afficher_moins_efdc8c', 'Afficher moins') : trWeb('web_text.voir_les_lignes_00d4a6', 'Voir les {{v0}} lignes', { v0: (baseRows.length) })}
                                    </button>
                                )}
                                {!errorsOnly && table.row_count > baseRows.length && (
                                    <button
                                        type="button"
                                        onClick={() => void loadMoreRows(table)}
                                        className="text-xs font-semibold text-sky-300 hover:underline"
                                    >
                                        {trWeb('web_text.charger_les_lignes_suivantes_188bea', 'Charger les lignes suivantes (')}{baseRows.length}/{table.row_count})
                                    </button>
                                )}
                            </div>
                        </div>
                    </>
                )}
            </div>
        );
    };

    const renderReview = () => (
        <div className="space-y-4">
            <input ref={fileInput} type="file" multiple accept={ACCEPTED_FILES} className="hidden" onChange={onFileChosen} />
            <p className="text-sm text-slate-300">{t('data_migration.review_intro', { file: draft?.file_name })}</p>
            {!!draft?.website_source_url && (
                <div className="flex items-start gap-2 rounded-xl border border-sky-400/30 bg-sky-500/10 p-3 text-xs text-sky-100">
                    <Globe size={15} className="mt-0.5 shrink-0 text-sky-300" />
                    <div className="space-y-0.5">
                        <p className="font-bold">
                            Source : {draft.website_source_url}
                            {draft.website_platform ? ` (${draft.website_platform === 'shopify' ? 'Shopify' : draft.website_platform === 'woocommerce' ? 'WooCommerce' : trWeb('web_text.site_structure_99d486', 'Site structuré')})` : ''}
                        </p>
                        <p className="text-sky-200/90">
                            {trWeb('web_text.les_photos_seront_copiees_durablement_dans_c1a283', 'Les photos seront copiées durablement dans votre bibliothèque Stockman (WebP) lors de la validation.')} {draft.website_collections_count ? trWeb('web_text.collection_s_e_commerce_detectee_s_2bb0a6', '{{v0}} collection(s) e-commerce détectée(s).', { v0: (draft.website_collections_count) }) : ''}
                        </p>
                    </div>
                </div>
            )}
            {!!draft?.warnings?.length && (
                <div className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">
                    <AlertCircle size={16} className="mt-0.5 shrink-0" />
                    <div className="space-y-1">
                        {draft.warnings.map((w, i) => <p key={i}>{w}</p>)}
                    </div>
                </div>
            )}
            {(draft?.tables || []).map(renderTable)}
            {!isWebsiteDraft && (
                <>
                    <div className="grid gap-2 sm:grid-cols-2">
                        <Button variant="secondary" className="w-full" loading={appendingFiles} onClick={() => fileInput.current?.click()}>
                            <Plus size={16} /> {trWeb('web_text.ajouter_des_fichiers_photos_7c98cf', 'Ajouter des fichiers / photos')}
                        </Button>
                        <Button variant="secondary" className="w-full" onClick={() => setShowTextPanel((v) => !v)}>
                            <Mic size={16} /> {trWeb('web_text.ajouter_du_texte_dictee_26f8ef', 'Ajouter du texte / dictée')}
                        </Button>
                    </div>
                    {showTextPanel && renderTextPanel()}
                </>
            )}
        </div>
    );

    const renderReport = () => (
        <div className="space-y-4">
            <div className="flex flex-col items-center gap-2 text-center">
                <CheckCircle2 size={48} className="text-emerald-400" />
                <p className="text-lg font-bold text-white">{t('data_migration.done_title')}</p>
            </div>
            <div className="space-y-1">
                {!!report?.products_created && <p className="text-sm font-bold text-white">{t('data_migration.done_products', { count: report.products_created })}</p>}
                {!!report?.products_updated && <p className="text-sm font-bold text-sky-300">{t('data_migration.done_products_updated', { count: report.products_updated })}</p>}
                {!!report?.categories_created && <p className="text-xs font-semibold text-emerald-300">{t('data_migration.done_categories', { count: report.categories_created, defaultValue: `${report.categories_created} catégorie(s) créée(s)` })}</p>}
                {!!report?.collections_created && <p className="text-xs font-semibold text-sky-300">{t('data_migration.done_collections', { count: report.collections_created, defaultValue: `${report.collections_created} collection(s) e-commerce créée(s)` })}</p>}
                {!!report?.images_repatriated && <p className="text-xs font-semibold text-slate-200">{t('data_migration.done_images', { count: report.images_repatriated, defaultValue: `${report.images_repatriated} photo(s) rapatriée(s) dans votre boutique` })}</p>}
                {!!report?.suppliers_created && <p className="text-sm font-bold text-white">{t('data_migration.done_suppliers', { count: report.suppliers_created })}</p>}
                {!!report?.customers_created && (
                    <p className="text-sm font-bold text-white">{t('data_migration.done_customers', { count: report.customers_created, debtors: report.debtors || 0, amount: money(report.debt_total) })}</p>
                )}
                {!!report?.customers_updated && <p className="text-sm font-bold text-sky-300">{t('data_migration.done_customers_updated', { count: report.customers_updated })}</p>}
                {!!report?.credit_total && <p className="text-xs text-emerald-300">{t('data_migration.credit_total', { amount: money(report.credit_total) })}</p>}
                {!!report?.sales_created && (
                    <p className="text-sm font-bold text-white">{t('data_migration.done_sales', { count: report.sales_created, from: formatDay(report.first_date), to: formatDay(report.last_date), amount: money(report.revenue) })}</p>
                )}
                {!!report?.sales_linked_to_customers && <p className={meta}>{t('data_migration.done_sales_linked', { count: report.sales_linked_to_customers })}</p>}
                {!!report?.expenses_created && (
                    <p className="text-sm font-bold text-white">{t('data_migration.done_expenses', { count: report.expenses_created, from: formatDay(report.expenses_first_date), to: formatDay(report.expenses_last_date), amount: money(report.expenses_total) })}</p>
                )}
                {!!report?.products_skipped && <p className={meta}>{t('data_migration.products_skipped', { count: report.products_skipped })}</p>}
                {!!report?.suppliers_skipped && <p className={meta}>{t('data_migration.suppliers_skipped', { count: report.suppliers_skipped })}</p>}
                {!!report?.customers_skipped && <p className={meta}>{t('data_migration.customers_skipped', { count: report.customers_skipped })}</p>}
                {!!report?.sales_already_imported && <p className={meta}>{t('data_migration.already_imported', { count: report.sales_already_imported })}</p>}
                {!!report?.expenses_already_imported && <p className={meta}>{t('data_migration.already_imported', { count: report.expenses_already_imported })}</p>}
                {!!report?.error_count && <p className="text-xs text-amber-300">{t('data_migration.rows_rejected', { count: report.error_count })}</p>}
                {(report?.errors || []).slice(0, 8).map((item, position) => (
                    <p key={position} className={meta}>{item.table}{item.row ? `, ${t('data_migration.line', { line: item.row })}` : ''} : {item.error}</p>
                ))}
                {!!report?.unmatched_names?.length && <p className={meta}>{t('data_migration.done_unmatched', { names: report.unmatched_names.slice(0, 5).join(', ') })}</p>}
            </div>
            <p className="text-center text-xs text-slate-500">{t('data_migration.undo_hint_web')}</p>
            <Button className="w-full" onClick={close}>{t('data_migration.finish')}</Button>
            <Button variant="secondary" className="w-full" onClick={() => setStep('home')}>{t('data_migration.add_another')}</Button>
        </div>
    );

    const modalTitle = adminTarget
        ? `Reprise concierge${adminTarget.merchantName ? ` · ${adminTarget.merchantName}` : ''}`
        : t('data_migration.title');

    return (
        <Modal
            isOpen={isOpen}
            onClose={() => void requestClose()}
            title={modalTitle}
            maxWidth="2xl"
            footer={step === 'review' ? (
                <div className="flex w-full flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex items-center gap-3">
                        <Button variant="secondary" size="sm" onClick={() => setStep('home')}>
                            {isWebsiteDraft ? 'Changer de site' : t('data_migration.other_file')}
                        </Button>
                        <span className="text-xs text-slate-400">Annulable pendant 30 jours.</span>
                    </div>
                    <Button disabled={!canImport} onClick={() => void runImport()}>
                        {isWebsiteDraft && totalProductsAction > 0
                            ? `Importer (${totalProductsAction} produit${totalProductsAction > 1 ? 's' : ''})`
                            : t('data_migration.import_button')}
                    </Button>
                </div>
            ) : undefined}
        >
            {adminTarget && (
                <div className="mb-4 rounded-xl border border-primary/30 bg-primary/10 px-3.5 py-2.5 text-xs text-slate-200">
                    {trWeb('web_text.mode_concierge_admin_les_donnees_seront_ae8b05', 'Mode concierge admin : les données seront importées dans')}{' '}
                    <strong className="text-white">{adminTarget.storeName || adminTarget.storeId}</strong>
                    {adminTarget.merchantName ? <> {trWeb('web_text.pour_03c988', 'pour')} <strong className="text-white">{adminTarget.merchantName}</strong></> : null}.
                </div>
            )}
            {step === 'home' && renderHome()}
            {step === 'analyzing' && (
                websiteJob ? (
                    <div className="flex flex-col items-center gap-3 py-10 text-center">
                        <Loader2 size={32} className="animate-spin text-sky-400" />
                        <p className="font-bold text-white">{t('data_migration.website_analyzing_title', { defaultValue: 'Analyse de votre site en cours…' })}</p>
                        <p className="text-sm text-sky-200">{websiteJob.stage || trWeb('web_text.connexion_au_site_61390d', 'Connexion au site…')}</p>
                        {websiteJob.platform && (
                            <span className="rounded-full border border-sky-400/30 bg-sky-500/10 px-3 py-0.5 text-xs font-bold text-sky-300">
                                {websiteJob.platform === 'shopify' ? 'Shopify' : websiteJob.platform === 'woocommerce' ? 'WooCommerce' : trWeb('web_text.site_structure_99d486', 'Site structuré')}
                            </span>
                        )}
                        {(websiteJob.discovered || 0) > 0 && (
                            <p className="text-xs text-slate-400">
                                {websiteJob.extracted || 0} produit(s) lu(s) · {websiteJob.discovered} {trWeb('web_text.detecte_s_82a3f6', 'détecté(s)')} </p>
                        )}
                        <p className="text-xs text-slate-500">{websiteJob.source_url}</p>
                        <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => {
                                stopWebsitePolling();
                                setWebsiteJob(null);
                                setShowWebsitePanel(true);
                                setStep('home');
                            }}
                        >
                            Revenir
                        </Button>
                    </div>
                ) : renderWaiting(t('data_migration.analyzing_title'), t('data_migration.analyzing_body'))
            )}
            {step === 'review' && renderReview()}
            {step === 'importing' && renderWaiting(t('data_migration.importing_title'), t('data_migration.importing_body_web'))}
            {step === 'report' && renderReport()}
        </Modal>
    );
}
