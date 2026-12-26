import React, { useState } from 'react';
import { Modal, View, Text, TouchableOpacity, StyleSheet, Linking, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import QRCode from 'react-native-qrcode-svg';
import Constants from 'expo-constants';
import { Spacing, BorderRadius, FontSize } from '../constants/theme';
import { useTranslation } from 'react-i18next';
import { useTheme } from '../contexts/ThemeContext';
import { API_URL, Sale, Store, fiscal as fiscalApi, sales as salesApi } from '../services/api';
import { normalizeThermalPrinterConfig, type ThermalPrinterConfig } from '../utils/escpos';
import { openCashDrawerMobile, printReceiptMobileThermal } from '../utils/thermalPrinter';
import { generateSalePdf } from '../utils/pdfReports';
import { useAuth } from '../contexts/AuthContext';
import GuideTarget from '../onboarding/GuideTarget';
import GuideHost from '../onboarding/GuideHost';
import KeyboardOverlay from './KeyboardOverlay';

interface DigitalReceiptModalProps {
    visible: boolean;
    onClose: () => void;
    sale: Sale | null;
    store: Store | null;
    printerConfig?: Partial<ThermalPrinterConfig> | null;
}

export default function DigitalReceiptModal({ visible, onClose, sale, store, printerConfig }: DigitalReceiptModalProps) {
    const { t } = useTranslation();
    const { colors } = useTheme();
    const { user } = useAuth();
    const [sharing, setSharing] = useState(false);
    const [printingThermal, setPrintingThermal] = useState(false);
    const resolvedPrinter = normalizeThermalPrinterConfig(printerConfig ?? store?.thermal_printer_config);

    if (!sale) return null;

    const isTraining = Boolean((sale as any).is_training || sale.status === 'training');
    const isOfflineReceipt = Boolean((sale as any).is_offline || (sale as any).offline_pending || !sale.public_receipt_token);
    const receiptBaseUrl = String(Constants.expoConfig?.extra?.apiUrl || API_URL || '').replace(/\/+$/, '');
    const receiptUrl = sale.public_receipt_token && receiptBaseUrl
        ? `${receiptBaseUrl}/public/receipts/t/${sale.public_receipt_token}?download=1`
        : '';

    const handleSharePdf = async () => {
        if (!sale || !store) return;
        setSharing(true);
        try {
            let duplicateNumber: number | undefined;
            let fiscalSeq: number | undefined = (sale as any).fiscal_seq ?? undefined;
            let fiscalHashShort: string | undefined = (sale as any).fiscal_hash ? String((sale as any).fiscal_hash).slice(0, 12) : undefined;
            if (!isOfflineReceipt && sale.sale_id && !sale.sale_id.startsWith('offline')) {
                try {
                    const meta = await salesApi.recordReceiptPrint(sale.sale_id);
                    if (meta?.is_duplicate) duplicateNumber = meta.duplicate_number;
                    if (meta?.fiscal_seq) fiscalSeq = meta.fiscal_seq;
                    if (meta?.fiscal_hash_short) fiscalHashShort = meta.fiscal_hash_short;
                } catch {
                    // Hors ligne : repli sur le compteur déjà connu sur l'appareil.
                }
            }
            await generateSalePdf(sale, store, user?.currency, {
                duplicateNumber,
                fiscalSeq,
                fiscalHashShort,
                isTraining,
            });
        } catch (error) {
            console.error('Error sharing PDF:', error);
        } finally {
            setSharing(false);
        }
    };

    const handleThermalPrint = async () => {
        if (!sale || !store) return;
        setPrintingThermal(true);
        try {
            let copyLabel = 'ORIGINAL';
            let fiscalSeq: number | undefined = (sale as any).fiscal_seq ?? undefined;
            let fiscalHashShort: string | undefined = (sale as any).fiscal_hash ? String((sale as any).fiscal_hash).slice(0, 12) : undefined;
            if (!isOfflineReceipt && sale.sale_id && !sale.sale_id.startsWith('offline')) {
                try {
                    const meta = await salesApi.recordReceiptPrint(sale.sale_id);
                    if (meta?.label) copyLabel = meta.label;
                    if (meta?.fiscal_seq) fiscalSeq = meta.fiscal_seq;
                    if (meta?.fiscal_hash_short) fiscalHashShort = meta.fiscal_hash_short;
                } catch {
                    // hors ligne
                }
            }
            await printReceiptMobileThermal(sale, resolvedPrinter, {
                businessName: store.receipt_business_name || store.name,
                footer: store.receipt_footer,
                currency: user?.currency || store.currency,
                copyLabel,
                fiscalSeq,
                fiscalHashShort,
                receiptUrl,
                isTraining,
            });
        } catch (err: any) {
            console.error('Thermal print error:', err);
        } finally {
            setPrintingThermal(false);
        }
    };

    const handleOpenDrawer = async () => {
        try {
            await openCashDrawerMobile(resolvedPrinter);
            await fiscalApi.logCashDrawerOpen('manual', sale?.sale_id).catch(() => {});
        } catch (err: any) {
            console.error('Drawer error:', err);
        }
    };

    const shareToWhatsAppLegacy = () => {
        if (!receiptUrl) return;
        const text = t('modals.receipt_whatsapp_text', { url: receiptUrl });
        const url = `whatsapp://send?text=${encodeURIComponent(text)}`;
        Linking.canOpenURL(url).then(supported => {
            if (supported) {
                Linking.openURL(url);
            } else {
                Linking.openURL(`https://wa.me/?text=${encodeURIComponent(text)}`);
            }
        });
    };

    return (
        <Modal visible={visible} animationType="fade" transparent>
            <KeyboardOverlay style={styles.modalOverlay}>
                <View style={[styles.modalContent, { backgroundColor: colors.bgMid, borderColor: colors.glassBorder }]}>
                    <View style={styles.modalHeader}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
                            <Text style={[styles.modalTitle, { color: colors.text }]}>
                                {isTraining ? 'Ticket factice — Formation' : t('modals.receipt')}
                            </Text>
                            {Boolean(sale?.daily_order_number) && (
                                <View style={{ backgroundColor: colors.primary, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 2 }}>
                                    <Text style={{ color: '#fff', fontWeight: '900', fontSize: 13 }}>
                                        #{String(sale.daily_order_number).padStart(2, '0')}
                                    </Text>
                                </View>
                            )}
                        </View>
                        <TouchableOpacity onPress={onClose}>
                            <Ionicons name="close" size={24} color={colors.text} />
                        </TouchableOpacity>
                    </View>

                    {isTraining && (
                        <View style={{ width: '100%', padding: 8, borderRadius: 10, borderWidth: 1, borderStyle: 'dashed', borderColor: colors.danger, backgroundColor: colors.danger + '18', marginBottom: Spacing.sm }}>
                            <Text style={{ color: colors.danger, fontSize: 11, fontWeight: '800', textAlign: 'center' }}>
                                TICKET FACTICE — MODE FORMATION (HORS COMPTABILITÉ)
                            </Text>
                        </View>
                    )}

                    {(sale as any).fiscal_seq ? (
                        <Text style={{ fontSize: 11, color: colors.textMuted, marginBottom: Spacing.xs }}>
                            N° fiscal #{(sale as any).fiscal_seq}
                            {(sale as any).fiscal_hash ? ` · Empreinte ${String((sale as any).fiscal_hash).slice(0, 12)}` : ''}
                        </Text>
                    ) : null}

                    <Text style={[styles.receiptSubtitle, { color: colors.textSecondary }]}>
                        {isOfflineReceipt
                            ? t('common.offline_mode', { defaultValue: 'Mode hors ligne' })
                            : t('modals.receipt_qr_subtitle')}
                    </Text>

                    <View style={styles.qrContainer}>
                        {isOfflineReceipt ? (
                            <View style={styles.offlineReceiptState}>
                                <Ionicons name="cloud-offline-outline" size={42} color={colors.warning || '#F59E0B'} />
                                <Text style={[styles.offlineReceiptTitle, { color: colors.text }]}>
                                    {t('digital_receipt.vente_enregistree_hors_ligne')}
                                </Text>
                                <Text style={[styles.offlineReceiptText, { color: colors.textSecondary }]}>
                                    {t('digital_receipt.le_recu_partageable_sera_disponible_apres')}
                                </Text>
                            </View>
                        ) : (
                            <QRCode
                                value={receiptUrl || 'receipt-unavailable'}
                                size={180}
                                color="#000"
                                backgroundColor="#fff"
                            />
                        )}
                    </View>

                    <TouchableOpacity
                        style={[styles.shareBtn, { backgroundColor: isOfflineReceipt ? colors.textMuted : colors.primary, opacity: isOfflineReceipt ? 0.6 : 1 }]}
                        onPress={handleSharePdf}
                        disabled={sharing || isOfflineReceipt}
                    >
                        {sharing ? (
                            <ActivityIndicator color="#fff" size="small" />
                        ) : (
                            <>
                                <Ionicons name="share-outline" size={20} color="#fff" />
                                <Text style={styles.shareBtnText}>{t('modals.receipt_share_pdf')}</Text>
                            </>
                        )}
                    </TouchableOpacity>

                    {resolvedPrinter.enabled && (
                        <TouchableOpacity
                            style={[styles.secondaryShareBtn, { marginTop: Spacing.sm, borderColor: '#0ea5e955', borderWidth: 1, borderRadius: BorderRadius.full, paddingVertical: 10, paddingHorizontal: 16, width: '100%', justifyContent: 'center', backgroundColor: '#0ea5e915' }]}
                            onPress={() => void handleThermalPrint()}
                            disabled={printingThermal}
                        >
                            {printingThermal ? (
                                <ActivityIndicator size="small" color="#0ea5e9" />
                            ) : (
                                <>
                                    <Ionicons name="print-outline" size={18} color="#0ea5e9" />
                                    <Text style={[styles.secondaryShareBtnText, { color: '#0ea5e9', fontWeight: '700' }]}>
                                        {`Imprimer ticket (${resolvedPrinter.paper_width} mm)`}
                                    </Text>
                                </>
                            )}
                        </TouchableOpacity>
                    )}

                    {resolvedPrinter.cash_drawer_enabled && (
                        <TouchableOpacity
                            style={[styles.secondaryShareBtn, { marginTop: Spacing.sm, borderColor: '#f59e0b55', borderWidth: 1, borderRadius: BorderRadius.full, paddingVertical: 10, paddingHorizontal: 16, width: '100%', justifyContent: 'center', backgroundColor: '#f59e0b15' }]}
                            onPress={() => void handleOpenDrawer()}
                        >
                            <Ionicons name="file-tray-outline" size={18} color="#f59e0b" />
                            <Text style={[styles.secondaryShareBtnText, { color: '#f59e0b', fontWeight: '700' }]}>
                                Ouvrir tiroir-caisse
                            </Text>
                        </TouchableOpacity>
                    )}

                    <TouchableOpacity
                        style={[styles.secondaryShareBtn, { marginTop: Spacing.sm }]}
                        onPress={shareToWhatsAppLegacy}
                        disabled={isOfflineReceipt}
                    >
                        <Ionicons name="logo-whatsapp" size={18} color="#25D366" />
                        <Text style={[styles.secondaryShareBtnText, { color: colors.textSecondary }]}>{t('modals.receipt_whatsapp_link')}</Text>
                    </TouchableOpacity>

                    <GuideTarget id="receipt.done">
                        <TouchableOpacity style={styles.closeBtn} onPress={onClose}>
                            <Text style={[styles.closeBtnText, { color: colors.primary }]}>{t('modals.receipt_done')}</Text>
                        </TouchableOpacity>
                    </GuideTarget>
                </View>
            </KeyboardOverlay>
            {visible && <GuideHost id="receipt" />}
        </Modal>
    );
}

const styles = StyleSheet.create({
    modalOverlay: {
        flex: 1,
        backgroundColor: 'rgba(0,0,0,0.7)',
        justifyContent: 'center',
        alignItems: 'center',
        padding: Spacing.lg,
    },
    modalContent: {
        width: '100%',
        maxWidth: 400,
        borderRadius: BorderRadius.lg,
        padding: Spacing.lg,
        borderWidth: 1,
        alignItems: 'center',
    },
    modalHeader: {
        width: '100%',
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: Spacing.md,
    },
    modalTitle: {
        fontSize: FontSize.lg,
        fontWeight: '700',
    },
    receiptSubtitle: {
        fontSize: FontSize.sm,
        marginBottom: Spacing.lg,
        textAlign: 'center',
    },
    qrContainer: {
        padding: Spacing.lg,
        backgroundColor: '#fff',
        borderRadius: BorderRadius.md,
        marginBottom: Spacing.xl,
        minHeight: 220,
        minWidth: 220,
        justifyContent: 'center',
        alignItems: 'center',
    },
    offlineReceiptState: {
        alignItems: 'center',
        justifyContent: 'center',
        gap: 10,
        paddingHorizontal: Spacing.md,
    },
    offlineReceiptTitle: {
        fontSize: FontSize.md,
        fontWeight: '700',
        textAlign: 'center',
    },
    offlineReceiptText: {
        fontSize: FontSize.sm,
        textAlign: 'center',
        lineHeight: 20,
    },
    shareBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        paddingHorizontal: Spacing.xl,
        paddingVertical: Spacing.md,
        borderRadius: BorderRadius.full,
        width: '100%',
        justifyContent: 'center',
    },
    shareBtnText: {
        color: '#fff',
        fontSize: FontSize.md,
        fontWeight: '700',
    },
    secondaryShareBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        paddingVertical: Spacing.xs,
    },
    secondaryShareBtnText: {
        fontSize: FontSize.xs,
        fontWeight: '500',
    },
    closeBtn: {
        marginTop: Spacing.xl,
        paddingVertical: Spacing.sm,
    },
    closeBtnText: {
        fontSize: FontSize.md,
        fontWeight: '600',
    },
});
