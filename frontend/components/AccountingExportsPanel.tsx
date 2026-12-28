import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Platform, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { useTheme } from '../contexts/ThemeContext';
import { accounting as accountingApi, API_URL, getToken } from '../services/api';
import i18n from '../services/i18n';

type Standard = 'fec' | 'syscohada' | 'standard';

const STANDARD_LABELS: Record<Standard, { title: string; pickerLabel: string; subtitle: string }> = {
  fec: {
    get title() { return i18n.t('accounting_exports.export_comptable_fec_france', { defaultValue: "Export comptable FEC (France)" }); },
    get pickerLabel() { return i18n.t('accounting_exports.fec_france', { defaultValue: "FEC (France)" }); },
    get subtitle() { return i18n.t('accounting_exports.fichier_dgfip_18_colonnes_et_classeur_excel_pcg_mode_for', { defaultValue: "Fichier DGFiP 18 colonnes et classeur Excel PCG (mode formation et annulations exclus)." }); },
  },
  syscohada: {
    get title() { return i18n.t('accounting_exports.export_comptable_syscohada', { defaultValue: "Export comptable SYSCOHADA" }); },
    get pickerLabel() { return i18n.t('accounting_exports.syscohada_ohada', { defaultValue: "SYSCOHADA (OHADA)" }); },
    get subtitle() { return i18n.t('accounting_exports.journal_balance_generale_et_synthese_tva_adaptes_a_la_zo', { defaultValue: "Journal, Balance Générale et Synthèse TVA adaptés à la zone OHADA / UEMOA." }); },
  },
  standard: {
    get title() { return i18n.t('accounting_exports.export_comptable_standard', { defaultValue: "Export comptable standard" }); },
    get pickerLabel() { return i18n.t('accounting_exports.journal_standard', { defaultValue: "Journal standard" }); },
    get subtitle() { return i18n.t('accounting_exports.ecritures_en_partie_double_debit_credit_pretes_pour_votr', { defaultValue: "Écritures en partie double (Débit = Crédit) prêtes pour votre expert-comptable." }); },
  },
};

export default function AccountingExportsPanel({
  formatCurrency,
  days,
  startDate,
  endDate,
  storeId,
}: {
  formatCurrency: (value: number) => string;
  days?: number;
  startDate?: string;
  endDate?: string;
  storeId?: string;
}) {
  const { colors, glassStyle } = useTheme();
  const [standard, setStandard] = useState<Standard | null>(null);
  const [showPicker, setShowPicker] = useState(false);
  const [preview, setPreview] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [downloading, setDownloading] = useState<string | null>(null);

  const activeStandard: Standard = standard
    || (preview?.recommended_standard === 'fec' || preview?.recommended_standard === 'syscohada' || preview?.recommended_standard === 'standard'
      ? preview.recommended_standard
      : 'standard');
  const meta = STANDARD_LABELS[activeStandard];

  const loadPreview = useCallback(async (chosen?: Standard | null) => {
    setLoading(true);
    try {
      const data = await accountingApi.getExportPreview(chosen || undefined, days, startDate, endDate, storeId);
      setPreview(data);
      if (!chosen && (data?.recommended_standard === 'fec' || data?.recommended_standard === 'syscohada' || data?.recommended_standard === 'standard')) {
        setStandard(data.recommended_standard);
      }
    } catch {
      // laisser l'état discret si hors ligne
    } finally {
      setLoading(false);
    }
  }, [days, endDate, startDate, storeId]);

  useEffect(() => {
    void loadPreview(standard);
  }, [loadPreview, standard]);

  const downloadAndShare = async (
    endpoint: string,
    filename: string,
    mimeType: string,
    uti: string,
    tag: string,
  ) => {
    setDownloading(tag);
    try {
      const token = await getToken();
      if (!token) throw new Error(i18n.t('auth.session_expired_title', { defaultValue: "Session expirée" }));
      const fullUrl = `${API_URL}/api${endpoint}`;

      if (Platform.OS === 'web' && typeof window !== 'undefined') {
        const res = await fetch(fullUrl, { headers: { Authorization: `Bearer ${token}` } });
        if (!res.ok) throw new Error(i18n.t('accounting_exports.export_impossible', { defaultValue: "Export impossible" }));
        const blob = await res.blob();
        const url = window.URL.createObjectURL(blob);
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = filename;
        anchor.click();
        window.URL.revokeObjectURL(url);
        return;
      }

      const baseDir = FileSystem.cacheDirectory || FileSystem.documentDirectory;
      if (!baseDir) throw new Error(i18n.t('accounting_exports.stockage_indisponible', { defaultValue: "Stockage indisponible" }));
      const fileUri = `${baseDir}${filename}`;
      const result = await FileSystem.downloadAsync(fullUrl, fileUri, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (result.status !== 200) throw new Error(i18n.t('accounting_exports.export_impossible', { defaultValue: "Export impossible" }));
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(result.uri, { mimeType, UTI: uti });
      } else {
        Alert.alert(i18n.t('accounting_exports.export_pret', { defaultValue: "Export prêt" }), i18n.t('accounting_exports.fichier_enregistre', { filename, defaultValue: "Fichier enregistré : {{filename}}" }));
      }
    } catch (err: any) {
      Alert.alert(i18n.t('common.error', { defaultValue: "Erreur" }), err?.message || i18n.t('accounting_exports.impossible_de_telecharger_l_export_comptable', { defaultValue: "Impossible de télécharger l'export comptable." }));
    } finally {
      setDownloading(null);
    }
  };

  const buildQs = (extra?: Record<string, string>) => {
    const qs = new URLSearchParams();
    if (extra) {
      Object.entries(extra).forEach(([k, v]) => qs.set(k, v));
    }
    if (typeof days === 'number') qs.set('days', String(days));
    if (startDate) qs.set('start_date', startDate);
    if (endDate) qs.set('end_date', endDate);
    if (storeId) qs.set('store_id', storeId);
    return qs.toString();
  };

  return (
    <View style={[glassStyle, { padding: 16, borderRadius: 16, marginBottom: 16 }]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
          <Ionicons name="file-tray-full-outline" size={20} color={colors.primary} />
          <Text style={{ color: colors.text, fontSize: 15, fontWeight: '800', flex: 1 }} numberOfLines={1}>
            {meta.title}
          </Text>
        </View>
        {preview?.balanced != null && (
          <View
            style={{
              paddingHorizontal: 8,
              paddingVertical: 3,
              borderRadius: 999,
              backgroundColor: preview.balanced ? '#10b98122' : '#ef444422',
              borderWidth: 1,
              borderColor: preview.balanced ? '#10b98155' : '#ef444455',
            }}
          >
            <Text style={{ color: preview.balanced ? '#10b981' : '#ef4444', fontSize: 10, fontWeight: '800' }}>
              {preview.balanced ? i18n.t('accounting_exports.equilibre', { defaultValue: "Équilibré" }) : i18n.t('accounting_exports.a_verifier', { defaultValue: "À vérifier" })}
            </Text>
          </View>
        )}
      </View>

      <Text style={{ color: colors.textMuted, fontSize: 12, lineHeight: 17, marginBottom: 10 }}>
        {meta.subtitle}
      </Text>

      <TouchableOpacity
        onPress={() => setShowPicker((v) => !v)}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start', marginBottom: 10 }}
      >
        <Ionicons name="globe-outline" size={13} color={colors.textSecondary} />
        <Text style={{ color: colors.textSecondary, fontSize: 11, fontWeight: '700' }}>
          Changer de norme
        </Text>
        <Ionicons name={showPicker ? 'chevron-up' : 'chevron-down'} size={13} color={colors.textSecondary} />
      </TouchableOpacity>

      {showPicker && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 12 }}>
          {(['fec', 'syscohada', 'standard'] as const).map((opt) => {
            const active = activeStandard === opt;
            return (
              <TouchableOpacity
                key={opt}
                onPress={() => { setStandard(opt); setShowPicker(false); }}
                style={{
                  paddingHorizontal: 10,
                  paddingVertical: 7,
                  borderRadius: 10,
                  borderWidth: 1,
                  borderColor: active ? colors.primary : colors.divider,
                  backgroundColor: active ? colors.primary + '22' : 'transparent',
                }}
              >
                <Text style={{ color: active ? colors.primary : colors.textSecondary, fontSize: 11, fontWeight: '800' }}>
                  {STANDARD_LABELS[opt].pickerLabel}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      )}

      {loading ? (
        <ActivityIndicator size="small" color={colors.primary} style={{ marginVertical: 10 }} />
      ) : preview ? (
        <>
          <View style={{ flexDirection: 'row', gap: 8, marginBottom: 10 }}>
            <View style={{ flex: 1, padding: 10, borderRadius: 10, backgroundColor: colors.glass, borderWidth: 1, borderColor: colors.divider }}>
              <Text style={{ color: colors.textMuted, fontSize: 10, fontWeight: '700' }}>{i18n.t('accounting_exports.ecritures', { defaultValue: "ÉCRITURES" }) }</Text>
              <Text style={{ color: colors.text, fontSize: 15, fontWeight: '800', marginTop: 2 }}>
                {preview.entries_count ?? 0}
              </Text>
            </View>
            <View style={{ flex: 1, padding: 10, borderRadius: 10, backgroundColor: colors.glass, borderWidth: 1, borderColor: colors.divider }}>
              <Text style={{ color: colors.textMuted, fontSize: 10, fontWeight: '700' }}>{i18n.t('accounting_exports.debit_credit', { defaultValue: "DÉBIT = CRÉDIT" }) }</Text>
              <Text style={{ color: colors.text, fontSize: 14, fontWeight: '800', marginTop: 2 }} numberOfLines={1}>
                {formatCurrency(Number(preview.total_debit || 0))}
              </Text>
            </View>
          </View>

          {Array.isArray(preview.warnings) && preview.warnings.length > 0 && (
            <View style={{ marginBottom: 10, padding: 10, borderRadius: 10, backgroundColor: '#f59e0b18', borderWidth: 1, borderColor: '#f59e0b44' }}>
              {preview.warnings.map((w: string, idx: number) => (
                <Text key={idx} style={{ color: '#fbbf24', fontSize: 11, lineHeight: 16 }}>
                  • {w}
                </Text>
              ))}
            </View>
          )}
        </>
      ) : null}

      {activeStandard === 'fec' ? (
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <TouchableOpacity
            disabled={downloading !== null}
            onPress={() =>
              void downloadAndShare(
                `/accounting/exports/fec?${buildQs()}`,
                preview?.filename_fec || 'FEC.txt',
                'text/plain',
                'public.plain-text',
                'fec',
              )
            }
            style={{
              flex: 1.4,
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 6,
              paddingVertical: 12,
              borderRadius: 12,
              backgroundColor: colors.primary,
              opacity: downloading !== null ? 0.6 : 1,
            }}
          >
            {downloading === 'fec' ? <ActivityIndicator size="small" color="#fff" /> : <Ionicons name="download-outline" size={16} color="#fff" />}
            <Text style={{ color: '#fff', fontSize: 12, fontWeight: '800' }}>FEC (.txt)</Text>
          </TouchableOpacity>
          <TouchableOpacity
            disabled={downloading !== null}
            onPress={() =>
              void downloadAndShare(
                `/accounting/exports/spreadsheet?${buildQs({ format: 'xlsx', standard: 'fec' })}`,
                preview?.filename_spreadsheet_xlsx || 'COMPTABILITE_PCG.xlsx',
                'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
                'org.openxmlformats.spreadsheetml.sheet',
                'xlsx',
              )
            }
            style={{
              flex: 1,
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 6,
              paddingVertical: 12,
              borderRadius: 12,
              borderWidth: 1,
              borderColor: colors.divider,
              backgroundColor: colors.glass,
              opacity: downloading !== null ? 0.6 : 1,
            }}
          >
            {downloading === 'xlsx' ? <ActivityIndicator size="small" color={colors.text} /> : <Ionicons name="grid-outline" size={16} color={colors.text} />}
            <Text style={{ color: colors.text, fontSize: 12, fontWeight: '800' }}>Excel</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <TouchableOpacity
            disabled={downloading !== null}
            onPress={() =>
              void downloadAndShare(
                `/accounting/exports/spreadsheet?${buildQs({ format: 'xlsx', standard: activeStandard })}`,
                preview?.filename_spreadsheet_xlsx || (activeStandard === 'syscohada' ? 'SYSCOHADA.xlsx' : 'COMPTABILITE.xlsx'),
                'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
                'org.openxmlformats.spreadsheetml.sheet',
                'xlsx',
              )
            }
            style={{
              flex: 1.4,
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 6,
              paddingVertical: 12,
              borderRadius: 12,
              backgroundColor: colors.primary,
              opacity: downloading !== null ? 0.6 : 1,
            }}
          >
            {downloading === 'xlsx' ? <ActivityIndicator size="small" color="#fff" /> : <Ionicons name="grid-outline" size={16} color="#fff" />}
            <Text style={{ color: '#fff', fontSize: 12, fontWeight: '800' }}>Excel (.xlsx)</Text>
          </TouchableOpacity>
          <TouchableOpacity
            disabled={downloading !== null}
            onPress={() =>
              void downloadAndShare(
                `/accounting/exports/spreadsheet?${buildQs({ format: 'csv', standard: activeStandard })}`,
                preview?.filename_spreadsheet_csv || (activeStandard === 'syscohada' ? 'SYSCOHADA.csv' : 'COMPTABILITE.csv'),
                'text/csv',
                'public.comma-separated-values-text',
                'csv',
              )
            }
            style={{
              flex: 1,
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 6,
              paddingVertical: 12,
              borderRadius: 12,
              borderWidth: 1,
              borderColor: colors.divider,
              backgroundColor: colors.glass,
              opacity: downloading !== null ? 0.6 : 1,
            }}
          >
            {downloading === 'csv' ? <ActivityIndicator size="small" color={colors.text} /> : <Ionicons name="document-text-outline" size={16} color={colors.text} />}
            <Text style={{ color: colors.text, fontSize: 12, fontWeight: '800' }}>CSV</Text>
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
}
