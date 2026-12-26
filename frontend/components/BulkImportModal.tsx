import React, { useEffect, useRef, useState } from 'react';
import {
    View,
    Text,
    StyleSheet,
    Modal,
    TouchableOpacity,
    ActivityIndicator,
    ScrollView,
    Alert,
    Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { ProductImportJob, products as productsApi } from '../services/api';
import { useTheme } from '../contexts/ThemeContext';
import { Spacing, BorderRadius, FontSize } from '../constants/theme';
import StepProgressBar from './StepProgressBar';
import * as DocumentPicker from 'expo-document-picker';
import KeyboardOverlay from './KeyboardOverlay';
import type { MigrationQueuedFile } from './DataMigrationModal';

interface BulkImportModalProps {
    visible: boolean;
    onClose: () => void;
    onSuccess: () => void;
    onJobUpdate?: (job: ProductImportJob | null) => void;
    onOpenDataMigration?: (files?: MigrationQueuedFile[]) => void;
}

const REQUIRED_FIELDS = [
    { key: 'name', labelKey: 'bulk_import.field_name' },
];

const OPTIONAL_FIELDS = [
    { key: 'sku', labelKey: 'bulk_import.field_sku' },
    { key: 'selling_price', labelKey: 'bulk_import.field_selling_price' },
    { key: 'category_name', labelKey: 'bulk_import.field_category' },
    { key: 'quantity', labelKey: 'bulk_import.field_quantity' },
    { key: 'purchase_price', labelKey: 'bulk_import.field_purchase_price' },
    { key: 'min_stock', labelKey: 'bulk_import.field_min_stock' },
    { key: 'description', labelKey: 'bulk_import.field_description' },
    { key: 'unit', labelKey: 'bulk_import.field_unit' },
    { key: 'location', labelKey: 'settings_workspace.stores.locations.title' },
];

type ImportProfile = {
    source: string;
    label: string;
    auto_mapping: boolean;
};

export default function BulkImportModal({ visible, onClose, onSuccess, onJobUpdate, onOpenDataMigration }: BulkImportModalProps) {
    const { t } = useTranslation();
    const { colors, glassStyle } = useTheme();
    const styles = getStyles(colors, glassStyle);

    const [step, setStep] = useState(0); // 0: Upload, 1: Mapping, 2: Preview, 3: Success
    const [loading, setLoading] = useState(false);
    const [file, setFile] = useState<DocumentPicker.DocumentPickerResult | null>(null);
    const [headers, setHeaders] = useState<string[]>([]);
    const [mapping, setMapping] = useState<Record<string, string>>({});
    const [rawData, setRawData] = useState<any[]>([]);
    const [importProfile, setImportProfile] = useState<ImportProfile | null>(null);
    const [importSummary, setImportSummary] = useState<{ count: number; errors?: any[] } | null>(null);
    const [importJob, setImportJob] = useState<ProductImportJob | null>(null);
    const pollRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    useEffect(() => {
        if (!visible) return;
        let cancelled = false;

        (async () => {
            try {
                const response = await productsApi.getActiveImportJob();
                if (!cancelled && response.job) {
                    setImportJob(response.job);
                    onJobUpdate?.(response.job);
                    if (response.job.status === 'completed') {
                        setImportSummary({ count: response.job.inserted_count, errors: response.job.errors });
                    }
                    setStep(3);
                }
            } catch (err) {
                console.error('Active import job lookup error:', err);
            }
        })();

        return () => {
            cancelled = true;
        };
    }, [visible, onJobUpdate]);

    useEffect(() => {
        if (!visible || step !== 3 || !importJob?.job_id) return;
        if (importJob.status === 'completed' || importJob.status === 'failed') return;

        if (pollRef.current) {
            clearTimeout(pollRef.current);
        }

        pollRef.current = setTimeout(async () => {
            try {
                const freshJob = await productsApi.getImportJob(importJob.job_id);
                setImportJob(freshJob);
                onJobUpdate?.(freshJob);
                if (freshJob.status === 'completed') {
                    setImportSummary({ count: freshJob.inserted_count, errors: freshJob.errors });
                }
            } catch (err) {
                console.error('Import job polling error:', err);
            }
        }, 1500);

        return () => {
            if (pollRef.current) {
                clearTimeout(pollRef.current);
                pollRef.current = null;
            }
        };
    }, [importJob, onJobUpdate, step, visible]);

    const confirmDiscardChanges = (onConfirm: () => void) => {
        Alert.alert(
            t('common.unsaved_changes_title'),
            t('common.unsaved_changes_message'),
            [
                { text: t('common.stay'), style: 'cancel' },
                { text: t('common.leave_without_saving'), style: 'destructive', onPress: onConfirm },
            ]
        );
    };

    const hasChanges = () => {
        if (step > 0) return true;
        if (file) return true;
        if (rawData.length > 0) return true;
        return Object.keys(mapping).length > 0;
    };

    async function handlePickFile() {
        try {
            const result = await DocumentPicker.getDocumentAsync({
                type: [
                    'text/comma-separated-values',
                    'text/csv',
                    'application/vnd.ms-excel',
                    'application/vnd.ms-excel.sheet.binary.macroEnabled.12',
                    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
                    'application/vnd.oasis.opendocument.spreadsheet',
                    'application/pdf',
                    'application/octet-stream',
                ],
                copyToCacheDirectory: true,
            });

            if (!result.canceled && result.assets?.[0]) {
                const asset = result.assets[0];
                const lower = (asset.name || '').toLowerCase();
                if (onOpenDataMigration && (lower.endsWith('.xlsx') || lower.endsWith('.xlsm') || lower.endsWith('.xlsb') || lower.endsWith('.xls') || lower.endsWith('.ods') || lower.endsWith('.pdf'))) {
                    reset();
                    onClose();
                    onOpenDataMigration([{
                        id: `${Date.now()}-0`,
                        uri: asset.uri,
                        name: asset.name || 'document',
                        mimeType: asset.mimeType || 'application/octet-stream',
                        isImage: false,
                    }]);
                    return;
                }
                setFile(result);
                await parseFile(asset);
            }
        } catch (err) {
            console.error('Pick file error:', err);
            Alert.alert(t('common.error'), t('bulk_import.error_pick_file'));
        }
    }

    async function parseFile(pickerResult: DocumentPicker.DocumentPickerAsset) {
        setLoading(true);
        try {
            const formData = new FormData();
            // @ts-ignore
            formData.append('file', {
                uri: pickerResult.uri,
                name: pickerResult.name,
                type: pickerResult.mimeType || 'text/csv',
            });

            const response = await productsApi.parseImport(formData);
            const csvHeaders: string[] = response.columns || [];
            const detectedProfile = response.import_profile || null;
            setHeaders(csvHeaders);
            setRawData(response.data || []);
            setImportProfile(detectedProfile);

            const initialMapping: Record<string, string> = { ...(response.ai_mapping || {}) };
            REQUIRED_FIELDS.concat(OPTIONAL_FIELDS).forEach(field => {
                if (initialMapping[field.key]) return;
                const label = t(field.labelKey).toLowerCase();
                const candidates =
                    field.key === 'category_name'
                        ? ['category_name', 'category', 'categorie', 'catégorie']
                        : field.key === 'location'
                            ? ['location', 'emplacement']
                            : [field.key];
                const suggested = csvHeaders.find((h: string) => {
                    const normalized = h.toLowerCase();
                    return candidates.some((candidate) => normalized === candidate || normalized.includes(candidate) || label.includes(normalized));
                });
                if (suggested) initialMapping[field.key] = suggested;
            });

            setMapping(initialMapping);
            setStep(detectedProfile?.auto_mapping && initialMapping.name ? 2 : 1);
        } catch (err) {
            console.error('Parse file error:', err);
            Alert.alert(t('common.error'), t('bulk_import.error_parse_file'));
        } finally {
            setLoading(false);
        }
    }

    async function handleConfirmMapping() {
        // Check if required fields are mapped
        const missing = REQUIRED_FIELDS.filter(f => !mapping[f.key]);
        if (missing.length > 0) {
            Alert.alert(t('bulk_import.required_fields_title'), t('bulk_import.required_fields_msg', { fields: missing.map(f => t(f.labelKey)).join(', ') }));
            return;
        }

        setStep(2);
    }

    async function handleFinalImport() {
        setLoading(true);
        try {
            const job = await productsApi.confirmImport({
                importData: rawData,
                mapping: mapping,
                fileName: file?.assets?.[0]?.name,
            });
            setImportJob(job);
            onJobUpdate?.(job);
            setStep(3);
        } catch (err) {
            console.error('Import error:', err);
            Alert.alert(t('common.error'), t('bulk_import.error_import_failed'));
        } finally {
            setLoading(false);
        }
    }

    async function handleResumeImport() {
        if (!importJob?.job_id) return;
        setLoading(true);
        try {
            const resumedJob = await productsApi.resumeImportJob(importJob.job_id);
            setImportJob(resumedJob);
            onJobUpdate?.(resumedJob);
        } catch (err) {
            console.error('Resume import error:', err);
            Alert.alert(t('common.error'), t('bulk_import.error_import_failed'));
        } finally {
            setLoading(false);
        }
    }

    function reset() {
        if (pollRef.current) {
            clearTimeout(pollRef.current);
            pollRef.current = null;
        }
        setStep(0);
        setFile(null);
        setHeaders([]);
        setMapping({});
        setRawData([]);
        setImportProfile(null);
        setImportSummary(null);
        setImportJob(null);
        onJobUpdate?.(null);
    }

    function handleClose() {
        if (!hasChanges()) {
            reset();
            onClose();
            return;
        }
        confirmDiscardChanges(() => {
            reset();
            onClose();
        });
    }

    function renderStep() {
        switch (step) {
            case 0:
                return (
                    <View style={styles.stepContent}>
                        {onOpenDataMigration && (
                            <TouchableOpacity
                                style={{
                                    width: '100%',
                                    marginBottom: Spacing.md,
                                    padding: Spacing.sm + 2,
                                    borderRadius: BorderRadius.md,
                                    borderWidth: 1,
                                    borderColor: colors.primary + '60',
                                    backgroundColor: colors.primary + '14',
                                    flexDirection: 'row',
                                    alignItems: 'center',
                                    gap: Spacing.sm,
                                }}
                                onPress={() => { reset(); onClose(); onOpenDataMigration(); }}
                            >
                                <Ionicons name="swap-horizontal-outline" size={20} color={colors.primary} />
                                <View style={{ flex: 1 }}>
                                    <Text style={{ color: colors.text, fontSize: FontSize.xs, fontWeight: '700' }}>
                                        Excel (.xlsx, .xlsb, .xls, .ods), PDF ou photo ?
                                    </Text>
                                    <Text style={{ color: colors.primary, fontSize: FontSize.xs, fontWeight: '600' }}>
                                        Ouvrir l’assistant « Reprendre mes données »
                                    </Text>
                                </View>
                            </TouchableOpacity>
                        )}
                        <Ionicons name="cloud-upload-outline" size={64} color={colors.primary} />
                        <Text style={styles.stepTitle}>{t('bulk_import.bulk_title')}</Text>
                        <Text style={styles.stepDesc}>
                            {t('bulk_import.upload_desc')}
                        </Text>
                        <TouchableOpacity style={styles.primaryBtn} onPress={handlePickFile} disabled={loading}>
                            {loading ? <ActivityIndicator color="#fff" /> : <Text style={styles.btnText}>{t('bulk_import.choose_file')}</Text>}
                        </TouchableOpacity>
                    </View>
                );
            case 1:
                return (
                    <ScrollView style={styles.scrollContent}>
                        <Text style={styles.sectionTitle}>{t('bulk_import.map_columns')}</Text>
                        <Text style={styles.stepDesc}>{t('bulk_import.map_columns_desc')}</Text>

                        <View style={styles.mappingList}>
                            {REQUIRED_FIELDS.map(field => (
                                <View key={field.key} style={styles.mappingRow}>
                                    <Text style={styles.fieldLabel}>{t(field.labelKey)} *</Text>
                                    <View style={styles.pickerWrapper}>
                                        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                                            {headers.map(h => (
                                                <TouchableOpacity
                                                    key={h}
                                                    style={[styles.chip, mapping[field.key] === h && styles.chipActive]}
                                                    onPress={() => setMapping({ ...mapping, [field.key]: h })}
                                                >
                                                    <Text style={[styles.chipText, mapping[field.key] === h && styles.chipTextActive]}>{h}</Text>
                                                </TouchableOpacity>
                                            ))}
                                        </ScrollView>
                                    </View>
                                </View>
                            ))}

                            <View style={styles.divider} />
                            <Text style={styles.sectionTitleSmall}>{t('bulk_import.optional_fields')}</Text>

                            {OPTIONAL_FIELDS.map(field => (
                                <View key={field.key} style={styles.mappingRow}>
                                    <Text style={styles.fieldLabel}>{t(field.labelKey)}</Text>
                                    <View style={styles.pickerWrapper}>
                                        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                                            <TouchableOpacity
                                                style={[styles.chip, !mapping[field.key] && styles.chipActive]}
                                                onPress={() => {
                                                    const newMapping = { ...mapping };
                                                    delete newMapping[field.key];
                                                    setMapping(newMapping);
                                                }}
                                            >
                                                <Text style={[styles.chipText, !mapping[field.key] && styles.chipTextActive]}>{t('bulk_import.skip')}</Text>
                                            </TouchableOpacity>
                                            {headers.map(h => (
                                                <TouchableOpacity
                                                    key={h}
                                                    style={[styles.chip, mapping[field.key] === h && styles.chipActive]}
                                                    onPress={() => setMapping({ ...mapping, [field.key]: h })}
                                                >
                                                    <Text style={[styles.chipText, mapping[field.key] === h && styles.chipTextActive]}>{h}</Text>
                                                </TouchableOpacity>
                                            ))}
                                        </ScrollView>
                                    </View>
                                </View>
                            ))}
                        </View>

                        <TouchableOpacity style={styles.primaryBtn} onPress={handleConfirmMapping}>
                            <Text style={styles.btnText}>{t('bulk_import.next')}</Text>
                        </TouchableOpacity>
                    </ScrollView>
                );
            case 2:
                const previewRows = rawData.slice(0, 5);
                return (
                    <ScrollView style={styles.scrollContent}>
                        <View style={{ alignItems: 'center', marginBottom: Spacing.lg }}>
                            <Ionicons name="eye-outline" size={48} color={colors.secondary} />
                            <Text style={styles.stepTitle}>{t('bulk_import.preview_title')}</Text>
                        </View>

                        <View style={styles.summaryCard}>
                            <Text style={styles.summaryText}>{t('bulk_import.file_label', { name: file?.assets?.[0]?.name || 'Products.csv' })}</Text>
                            {importProfile?.auto_mapping && (
                                <Text style={styles.summaryText}>{t('bulk_import.detected_source', { source: importProfile.label })}</Text>
                            )}
                            <Text style={styles.summaryText}>{t('bulk_import.products_to_import', { count: rawData.length })}</Text>
                            <Text style={styles.summaryText}>{t('bulk_import.mapped_columns', { count: Object.keys(mapping).length })}</Text>
                        </View>

                        {previewRows.length > 0 && (
                            <View style={{ marginBottom: Spacing.lg }}>
                                <Text style={styles.sectionTitleSmall}>{t('bulk_import.preview_count', { count: Math.min(5, rawData.length) })}</Text>
                                {previewRows.map((row, idx) => {
                                    const name = mapping.name ? row[mapping.name] : '—';
                                    const sku = mapping.sku ? row[mapping.sku] : '—';
                                    const price = mapping.selling_price ? row[mapping.selling_price] : '—';
                                    return (
                                        <View key={idx} style={[styles.summaryCard, { marginBottom: 8 }]}>
                                            <Text style={[styles.summaryText, { fontWeight: '600' }]}>{name}</Text>
                                            <Text style={[styles.summaryText, { fontSize: FontSize.xs }]}>
                                                SKU: {sku}  •  {t('bulk_import.price_label')}: {price}
                                            </Text>
                                        </View>
                                    );
                                })}
                            </View>
                        )}

                        <View style={styles.actionRow}>
                            <TouchableOpacity style={styles.secondaryBtn} onPress={() => setStep(1)}>
                                <Text style={styles.secondaryBtnText}>{t('bulk_import.back')}</Text>
                            </TouchableOpacity>
                            <TouchableOpacity style={[styles.primaryBtn, { flex: 1 }]} onPress={handleFinalImport}>
                                {loading ? <ActivityIndicator color="#fff" /> : <Text style={styles.btnText}>{t('bulk_import.start_import')}</Text>}
                            </TouchableOpacity>
                        </View>
                    </ScrollView>
                );
            case 3:
                if (importJob?.status !== 'completed') {
                    const progress = Math.max(0, Math.min(100, importJob?.progress_pct || 0));
                    return (
                        <View style={styles.stepContent}>
                            <Ionicons
                                name={importJob?.status === 'failed' ? 'alert-circle-outline' : 'cloud-upload-outline'}
                                size={64}
                                color={importJob?.status === 'failed' ? colors.danger : colors.primary}
                            />
                            <Text style={styles.stepTitle}>
                                {importJob?.status === 'failed'
                                    ? t('bulk_import.processing_failed_title')
                                    : t('bulk_import.processing_title')}
                            </Text>
                            <Text style={styles.stepDesc}>
                                {importJob?.status === 'failed'
                                    ? (importJob.last_error || t('bulk_import.processing_failed_desc'))
                                    : t('bulk_import.processing_desc', {
                                        processed: importJob?.processed_rows || 0,
                                        total: importJob?.total_rows || 0,
                                    })}
                            </Text>
                            <View style={styles.progressCard}>
                                <View style={styles.progressBarTrack}>
                                    <View style={[styles.progressBarFill, { width: `${progress}%` }]} />
                                </View>
                                <Text style={styles.progressMeta}>
                                    {t('bulk_import.processing_meta', {
                                        progress: Math.round(progress),
                                        inserted: importJob?.inserted_count || 0,
                                        errors: importJob?.error_count || 0,
                                    })}
                                </Text>
                            </View>
                            {importJob?.status === 'failed' && importJob?.can_resume && (
                                <TouchableOpacity style={styles.primaryBtn} onPress={handleResumeImport} disabled={loading}>
                                    {loading ? <ActivityIndicator color="#fff" /> : <Text style={styles.btnText}>{t('bulk_import.resume_import')}</Text>}
                                </TouchableOpacity>
                            )}
                        </View>
                    );
                }
                return (
                    <View style={styles.stepContent}>
                        <View style={styles.successCircle}>
                            <Ionicons name="checkmark" size={48} color={colors.success} />
                        </View>
                        <Text style={styles.stepTitle}>{t('bulk_import.success_title')}</Text>
                        <Text style={styles.stepDesc}>
                            {t('bulk_import.success_desc', { count: importSummary?.count || importJob?.inserted_count || 0 })}
                        </Text>
                        <TouchableOpacity
                            style={styles.primaryBtn}
                            onPress={() => {
                                onSuccess();
                                handleClose();
                            }}
                        >
                            <Text style={styles.btnText}>{t('bulk_import.back_to_products')}</Text>
                        </TouchableOpacity>
                    </View>
                );
            default:
                return null;
        }
    }

    if (!visible) return null;


    return (
        <Modal visible={visible} animationType="slide" transparent onRequestClose={handleClose}>
            <KeyboardOverlay style={styles.modalOverlay}>
                <View style={styles.modalContent}>
                    <View style={styles.modalHeader}>
                        <Text style={styles.modalTitle}>{t('bulk_import.title')}</Text>
                        <TouchableOpacity onPress={handleClose}>
                            <Ionicons name="close" size={24} color={colors.text} />
                        </TouchableOpacity>
                    </View>

                    <View style={styles.progressWrapper}>
                        <StepProgressBar
                            currentStep={step + 1}
                            totalSteps={4}
                            labels={[t('bulk_import.step_upload'), t('bulk_import.step_mapping'), t('bulk_import.step_preview'), t('bulk_import.step_done')]}
                        />
                    </View>

                    {renderStep()}
                </View>
            </KeyboardOverlay>
        </Modal>
    );
}

const getStyles = (colors: any, glassStyle: any) => StyleSheet.create({
    modalOverlay: {
        flex: 1,
        backgroundColor: 'rgba(0,0,0,0.7)',
        justifyContent: 'flex-end',
    },
    modalContent: {
        backgroundColor: colors.bgMid,
        borderTopLeftRadius: BorderRadius.xl,
        borderTopRightRadius: BorderRadius.xl,
        height: '90%',
        padding: Spacing.lg,
    },
    modalHeader: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: Spacing.lg,
    },
    modalTitle: {
        fontSize: FontSize.lg,
        fontWeight: '700',
        color: colors.text,
    },
    progressWrapper: {
        marginBottom: Spacing.xl,
    },
    stepContent: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: Spacing.xl,
    },
    scrollContent: {
        flex: 1,
    },
    stepTitle: {
        fontSize: FontSize.xl,
        fontWeight: '700',
        color: colors.text,
        marginTop: Spacing.lg,
        marginBottom: Spacing.sm,
        textAlign: 'center',
    },
    stepDesc: {
        fontSize: FontSize.md,
        color: colors.textSecondary,
        textAlign: 'center',
        marginBottom: Spacing.xl,
    },
    sectionTitle: {
        fontSize: FontSize.lg,
        fontWeight: '700',
        color: colors.text,
        marginBottom: Spacing.sm,
    },
    sectionTitleSmall: {
        fontSize: FontSize.md,
        fontWeight: '600',
        color: colors.textSecondary,
        marginBottom: Spacing.md,
        marginTop: Spacing.md,
    },
    mappingList: {
        marginBottom: Spacing.xl,
    },
    mappingRow: {
        marginBottom: Spacing.md,
    },
    fieldLabel: {
        fontSize: FontSize.sm,
        fontWeight: '600',
        color: colors.text,
        marginBottom: Spacing.xs,
    },
    pickerWrapper: {
        flexDirection: 'row',
    },
    chip: {
        paddingHorizontal: Spacing.md,
        paddingVertical: 8,
        borderRadius: 20,
        backgroundColor: 'rgba(255,255,255,0.05)',
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.1)',
        marginRight: 8,
    },
    chipActive: {
        backgroundColor: colors.primary + '20',
        borderColor: colors.primary,
    },
    chipText: {
        fontSize: FontSize.xs,
        color: colors.textSecondary,
    },
    chipTextActive: {
        color: colors.primary,
        fontWeight: '600',
    },
    divider: {
        height: 1,
        backgroundColor: 'rgba(255,255,255,0.1)',
        marginVertical: Spacing.md,
    },
    primaryBtn: {
        backgroundColor: colors.primary,
        paddingVertical: Spacing.md,
        paddingHorizontal: Spacing.xl,
        borderRadius: BorderRadius.md,
        alignItems: 'center',
        width: '100%',
        marginTop: Spacing.md,
    },
    btnText: {
        color: '#fff',
        fontSize: FontSize.md,
        fontWeight: '700',
    },
    actionRow: {
        flexDirection: 'row',
        gap: Spacing.md,
        width: '100%',
    },
    secondaryBtn: {
        flex: 1,
        paddingVertical: Spacing.md,
        borderRadius: BorderRadius.md,
        borderWidth: 1,
        borderColor: colors.divider,
        alignItems: 'center',
        marginTop: Spacing.md,
    },
    secondaryBtnText: {
        color: colors.text,
        fontSize: FontSize.md,
        fontWeight: '600',
    },
    summaryCard: {
        width: '100%',
        padding: Spacing.lg,
        backgroundColor: 'rgba(255,255,255,0.05)',
        borderRadius: BorderRadius.md,
        marginBottom: Spacing.xl,
    },
    summaryText: {
        color: colors.text,
        fontSize: FontSize.md,
        marginBottom: Spacing.xs,
    },
    progressCard: {
        width: '100%',
        padding: Spacing.lg,
        backgroundColor: 'rgba(255,255,255,0.05)',
        borderRadius: BorderRadius.md,
        marginBottom: Spacing.lg,
    },
    progressBarTrack: {
        width: '100%',
        height: 10,
        borderRadius: 999,
        backgroundColor: 'rgba(255,255,255,0.08)',
        overflow: 'hidden',
        marginBottom: Spacing.md,
    },
    progressBarFill: {
        height: '100%',
        borderRadius: 999,
        backgroundColor: colors.primary,
    },
    progressMeta: {
        color: colors.textSecondary,
        fontSize: FontSize.sm,
        textAlign: 'center',
    },
    successCircle: {
        width: 80,
        height: 80,
        borderRadius: 40,
        backgroundColor: colors.success + '20',
        justifyContent: 'center',
        alignItems: 'center',
        marginBottom: Spacing.md,
    },
});
