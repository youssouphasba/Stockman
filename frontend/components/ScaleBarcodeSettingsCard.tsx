import React, { useMemo, useState } from 'react';
import { ActivityIndicator, Alert, Switch, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../contexts/ThemeContext';
import { settings as settingsApi } from '../services/api';
import {
  buildScalePresetEurope,
  buildScalePresetPlu4,
  buildScalePresetUemoa,
  isZeroDecimalCurrency,
  normalizeScaleBarcodeConfig,
  parseScaleBarcode,
  validateEan13CheckDigit,
  type ScaleBarcodeConfig,
} from '../utils/scaleBarcode';
import { getActiveLocale } from '../utils/activeLocale';
import i18n from '../services/i18n';

export default function ScaleBarcodeSettingsCard({
  initialConfig,
  currency,
  onSaved,
  onFeedback,
}: {
  initialConfig?: Partial<ScaleBarcodeConfig> | null;
  currency?: string | null;
  onSaved: (updated: any) => void;
  onFeedback?: (message: string, tone?: 'success' | 'error') => void;
}) {
  const { colors } = useTheme();
  const [savedSnapshot, setSavedSnapshot] = useState<ScaleBarcodeConfig>(() =>
    normalizeScaleBarcodeConfig(initialConfig, currency),
  );
  const [config, setConfig] = useState<ScaleBarcodeConfig>(() =>
    normalizeScaleBarcodeConfig(initialConfig, currency),
  );
  const [testCode, setTestCode] = useState('');
  const [saving, setSaving] = useState(false);
  const [savingReader, setSavingReader] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);

  const isScaleDirty =
    config.enabled !== savedSnapshot.enabled ||
    config.verify_check_digit !== savedSnapshot.verify_check_digit ||
    JSON.stringify(config.presets) !== JSON.stringify(savedSnapshot.presets);

  const currencyCode = String(currency || '').trim().toUpperCase();
  const zeroDec = isZeroDecimalCurrency(currencyCode);

  const presetButtons = useMemo(() => {
    if (zeroDec) {
      return [
        { id: 'uemoa' as const, label: i18n.t('scale_barcode_settings.sans_centimes_recommande', { currency: currencyCode || 'FCFA', defaultValue: "{{currency}} sans centimes (Recommandé)" }), recommended: true },
        { id: 'plu4' as const, label: i18n.t('scale_barcode_settings.code_article_a_4_chiffres', { defaultValue: "Code article à 4 chiffres" }), recommended: false },
        { id: 'europe' as const, label: i18n.t('scale_barcode_settings.format_2_decimales_eur_usd', { defaultValue: "Format 2 décimales (EUR / USD)" }), recommended: false },
      ];
    }
    if (currencyCode === 'EUR') {
      return [
        { id: 'europe' as const, label: i18n.t('scale_barcode_settings.france_europe_eur_recommande', { defaultValue: "France / Europe — EUR (Recommandé)" }), recommended: true },
        { id: 'plu4' as const, label: i18n.t('scale_barcode_settings.code_article_a_4_chiffres', { defaultValue: "Code article à 4 chiffres" }), recommended: false },
        { id: 'uemoa' as const, label: i18n.t('scale_barcode_settings.sans_centimes_fcfa', { defaultValue: "Sans centimes (FCFA)" }), recommended: false },
      ];
    }
    return [
      { id: 'europe' as const, label: i18n.t('scale_barcode_settings.standard_2_decimales_recommande', { currency: currencyCode || '', defaultValue: "Standard {{currency}} — 2 décimales (Recommandé)" }).replace(/\s+/g, ' '), recommended: true },
      { id: 'plu4' as const, label: i18n.t('scale_barcode_settings.code_article_a_4_chiffres', { defaultValue: "Code article à 4 chiffres" }), recommended: false },
      { id: 'uemoa' as const, label: i18n.t('scale_barcode_settings.sans_centimes', { defaultValue: "Sans centimes" }), recommended: false },
    ];
  }, [currencyCode, zeroDec]);

  const applyPreset = (id: 'europe' | 'uemoa' | 'plu4') => {
    const preset =
      id === 'europe'
        ? buildScalePresetEurope()
        : id === 'uemoa'
          ? buildScalePresetUemoa()
          : buildScalePresetPlu4(currency);
    setConfig((prev) => ({
      ...preset,
      enabled: prev.enabled,
      default_scanner_gun: prev.default_scanner_gun,
    }));
  };

  const testResult = useMemo(() => {
    const clean = testCode.replace(/\s+/g, '');
    if (!clean) return null;
    if (!/^\d{13}$/.test(clean)) {
      return { ok: false, text: i18n.t('scale_barcode_settings.saisissez_ou_scannez_les_13_chiffres_imprimes_sur_l_etiq', { defaultValue: "Saisissez ou scannez les 13 chiffres imprimés sur l'étiquette." }) };
    }
    const validDigit = validateEan13CheckDigit(clean);
    const parsed = parseScaleBarcode(clean, config, currency);
    if (!parsed) {
      return {
        ok: false,
        text: !validDigit && config.verify_check_digit
          ? i18n.t('scale_barcode_settings.ce_code_ne_semble_pas_valide_verifiez_les_13_chiffres_de', { defaultValue: "Ce code ne semble pas valide (vérifiez les 13 chiffres de l'étiquette)." })
          : !config.enabled
            ? i18n.t('scale_barcode_settings.la_lecture_des_etiquettes_de_balance_est_desactivee', { defaultValue: "La lecture des étiquettes de balance est désactivée." })
            : i18n.t('scale_barcode_settings.debut_non_reconnu', { prefix: clean.slice(0, 2), defaultValue: "Le début « {{prefix}} » n'est pas reconnu comme une étiquette de balance (attendu : 20 à 29)." }),
      };
    }
    return {
      ok: true,
      text: parsed.mode === 'weight'
        ? i18n.t('scale_barcode_settings.etiquette_reconnue_poids', { plu: parsed.plu, value: parsed.value, unit: parsed.unit, defaultValue: "Étiquette reconnue · Code produit {{plu}} · Poids {{value}} {{unit}}" })
        : i18n.t('scale_barcode_settings.etiquette_reconnue_prix', { plu: parsed.plu, value: parsed.value.toLocaleString(getActiveLocale()), currency: currency || '', defaultValue: "Étiquette reconnue · Code produit {{plu}} · Prix {{value}} {{currency}}" }),
    };
  }, [config, currency, testCode]);

  const handleToggleReaderDefault = async (nextValue: boolean) => {
    if (savingReader) return;
    const prevValue = Boolean(config.default_scanner_gun);
    const nextConfig: ScaleBarcodeConfig = { ...config, default_scanner_gun: nextValue };
    setConfig(nextConfig);
    setSavingReader(true);
    try {
      const payload: ScaleBarcodeConfig = { ...savedSnapshot, default_scanner_gun: nextValue };
      const updated = await settingsApi.update({ scale_barcode_config: payload } as any);
      setSavedSnapshot(normalizeScaleBarcodeConfig(payload, currency));
      onSaved(updated);
      const msg = nextValue
        ? i18n.t('scale_barcode_settings.mode_lecteur_par_defaut_active_en_caisse', { defaultValue: "Mode lecteur par défaut activé en caisse." })
        : i18n.t('scale_barcode_settings.mode_lecteur_par_defaut_desactive', { defaultValue: "Mode lecteur par défaut désactivé." });
      if (onFeedback) onFeedback(msg, 'success');
    } catch (err: any) {
      setConfig((prev) => ({ ...prev, default_scanner_gun: prevValue }));
      const msg = err?.message || i18n.t('scale_barcode_settings.impossible_d_enregistrer_le_mode_lecteur', { defaultValue: "Impossible d'enregistrer le mode lecteur." });
      if (onFeedback) onFeedback(msg, 'error');
      else Alert.alert(i18n.t('common.error', { defaultValue: "Erreur" }), msg);
    } finally {
      setSavingReader(false);
    }
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const updated = await settingsApi.update({ scale_barcode_config: config } as any);
      setSavedSnapshot(normalizeScaleBarcodeConfig(config, currency));
      onSaved(updated);
      if (onFeedback) onFeedback(i18n.t('scale_barcode_settings.reglages_des_balances_enregistres', { defaultValue: "Réglages des balances enregistrés." }), 'success');
      else Alert.alert(i18n.t('scale_barcode_settings.enregistre', { defaultValue: "Enregistré" }), i18n.t('scale_barcode_settings.reglages_des_balances_enregistres', { defaultValue: "Réglages des balances enregistrés." }));
    } catch (err: any) {
      if (onFeedback) onFeedback(err?.message || i18n.t('scale_barcode_settings.impossible_d_enregistrer_ces_reglages', { defaultValue: "Impossible d'enregistrer ces réglages." }), 'error');
      else Alert.alert(i18n.t('common.error', { defaultValue: "Erreur" }), err?.message || i18n.t('scale_barcode_settings.impossible_d_enregistrer_ces_reglages', { defaultValue: "Impossible d'enregistrer ces réglages." }));
    } finally {
      setSaving(false);
    }
  };

  const readerActive = Boolean(config.default_scanner_gun);

  return (
    <View style={{ gap: 14 }}>
      {/* Carte 1 : Lecteur de codes-barres externe */}
      <View
        style={{
          gap: 10,
          padding: 14,
          borderRadius: 14,
          borderWidth: 1,
          borderColor: colors.divider,
          backgroundColor: colors.glass,
        }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 }}>
          <View style={{ flex: 1 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <Text style={{ color: colors.text, fontSize: 14, fontWeight: '700' }}>
                Lecteur de codes-barres (USB / Bluetooth)
              </Text>
              <View
                style={{
                  paddingHorizontal: 8,
                  paddingVertical: 2,
                  borderRadius: 999,
                  borderWidth: 1,
                  borderColor: readerActive ? '#14b8a655' : colors.divider,
                  backgroundColor: readerActive ? '#14b8a618' : 'transparent',
                }}
              >
                <Text style={{ color: readerActive ? '#14b8a6' : colors.textMuted, fontSize: 10, fontWeight: '700' }}>
                  {readerActive ? i18n.t('scale_barcode_settings.actif_par_defaut', { defaultValue: "Actif par défaut" }) : 'Manuel'}
                </Text>
              </View>
            </View>
            <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 3, lineHeight: 17 }}>
              Active automatiquement le mode Lecteur à l&apos;ouverture de la caisse, sans afficher le clavier du téléphone.
            </Text>
          </View>
          <Switch
            value={readerActive}
            disabled={savingReader}
            onValueChange={(value) => void handleToggleReaderDefault(value)}
            trackColor={{ false: colors.divider, true: '#14b8a6' }}
          />
        </View>
      </View>

      {/* Carte 2 : Balances poids-prix */}
      <View
        style={{
          gap: 12,
          padding: 14,
          borderRadius: 14,
          borderWidth: 1,
          borderColor: colors.divider,
          backgroundColor: colors.glass,
        }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 }}>
          <View style={{ flex: 1 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <Text style={{ color: colors.text, fontSize: 14, fontWeight: '700' }}>
                Balances poids-prix
              </Text>
              <View
                style={{
                  paddingHorizontal: 8,
                  paddingVertical: 2,
                  borderRadius: 999,
                  borderWidth: 1,
                  borderColor: config.enabled ? '#14b8a655' : colors.divider,
                  backgroundColor: config.enabled ? '#14b8a618' : 'transparent',
                }}
              >
                <Text style={{ color: config.enabled ? '#14b8a6' : colors.textMuted, fontSize: 10, fontWeight: '700' }}>
                  {config.enabled ? 'Active' : i18n.t('shipping_promos.off', { defaultValue: "Désactivée" })}
                </Text>
              </View>
            </View>
            <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 3, lineHeight: 17 }}>
              Lit automatiquement le poids ou le prix imprimé par votre balance (boucherie, primeur, vrac) lors du scan.
            </Text>
          </View>
          <Switch
            value={config.enabled}
            onValueChange={(enabled) => setConfig((prev) => ({ ...prev, enabled }))}
            trackColor={{ false: colors.divider, true: '#14b8a6' }}
          />
        </View>

        {!config.enabled ? (
          isScaleDirty ? (
            <TouchableOpacity
              disabled={saving}
              onPress={() => void handleSave()}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 8,
                paddingVertical: 10,
                borderRadius: 10,
                borderWidth: 1,
                borderColor: colors.primary + '44',
                backgroundColor: colors.primary + '18',
                opacity: saving ? 0.6 : 1,
              }}
            >
              {saving ? <ActivityIndicator size="small" color={colors.primary} /> : <Ionicons name="save-outline" size={16} color={colors.primary} />}
              <Text style={{ color: colors.primary, fontSize: 13, fontWeight: '700' }}>
                Enregistrer
              </Text>
            </TouchableOpacity>
          ) : null
        ) : (
          <>
            <View style={{ gap: 6 }}>
              <Text style={{ color: colors.textSecondary, fontSize: 12, fontWeight: '700' }}>
                Format de votre balance
              </Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {presetButtons.map((btn) => (
                  <TouchableOpacity
                    key={btn.id}
                    onPress={() => applyPreset(btn.id)}
                    style={{
                      paddingHorizontal: 10,
                      paddingVertical: 8,
                      borderRadius: 10,
                      borderWidth: 1,
                      borderColor: btn.recommended ? '#14b8a6' : colors.divider,
                      backgroundColor: btn.recommended ? '#14b8a620' : 'transparent',
                    }}
                  >
                    <Text style={{ color: btn.recommended ? '#14b8a6' : colors.text, fontSize: 11, fontWeight: '700' }}>
                      {btn.label}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>

            <View style={{ gap: 6 }}>
              <Text style={{ color: colors.textSecondary, fontSize: 12, fontWeight: '700' }}>
                Tester une étiquette de balance
              </Text>
              <TextInput
                value={testCode}
                onChangeText={setTestCode}
                keyboardType="number-pad"
                placeholder={i18n.t('scale_barcode_settings.scannez_ou_saisissez_les_13_chiffres_d_une_etiquette', { defaultValue: "Scannez ou saisissez les 13 chiffres d'une étiquette…" })}
                placeholderTextColor={colors.textMuted}
                style={{
                  borderWidth: 1,
                  borderColor: colors.divider,
                  backgroundColor: 'transparent',
                  color: colors.text,
                  borderRadius: 10,
                  paddingHorizontal: 12,
                  paddingVertical: 10,
                  fontSize: 13,
                }}
              />
              {testResult && (
                <Text style={{ color: testResult.ok ? '#10b981' : '#f59e0b', fontSize: 11, fontWeight: '600', lineHeight: 16 }}>
                  {testResult.text}
                </Text>
              )}
            </View>

            {/* Options avancées (repliables) */}
            <View style={{ borderTopWidth: 1, borderTopColor: colors.divider, paddingTop: 8 }}>
              <TouchableOpacity
                accessibilityRole="button"
                onPress={() => setShowAdvanced((v) => !v)}
                style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 4 }}
              >
                <Text style={{ color: colors.textSecondary, fontSize: 12, fontWeight: '700' }}>
                  Options avancées
                </Text>
                <Ionicons name={showAdvanced ? 'chevron-up' : 'chevron-down'} size={16} color={colors.textSecondary} />
              </TouchableOpacity>

              {showAdvanced && (
                <View style={{ gap: 10, marginTop: 10 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                    <View style={{ flex: 1 }}>
                      <Text style={{ color: colors.textSecondary, fontSize: 12, fontWeight: '600' }}>
                        Vérifier la clé de contrôle (EAN-13)
                      </Text>
                      <Text style={{ color: colors.textMuted, fontSize: 11, marginTop: 2 }}>
                        Recommandé pour éviter les erreurs de lecture sur les étiquettes 13 chiffres.
                      </Text>
                    </View>
                    <Switch
                      value={Boolean(config.verify_check_digit)}
                      onValueChange={(value) => setConfig((prev) => ({ ...prev, verify_check_digit: value }))}
                      trackColor={{ false: colors.divider, true: '#14b8a6' }}
                    />
                  </View>
                  <Text style={{ color: colors.textMuted, fontSize: 11, lineHeight: 16 }}>
                    Les règles détaillées par préfixe (20 à 29) sont personnalisables depuis l&apos;interface web.
                  </Text>
                </View>
              )}
            </View>

            <TouchableOpacity
              disabled={saving}
              onPress={() => void handleSave()}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 8,
                paddingVertical: 11,
                borderRadius: 10,
                borderWidth: 1,
                borderColor: colors.primary + '44',
                backgroundColor: colors.primary + '18',
                opacity: saving ? 0.6 : 1,
              }}
            >
              {saving ? (
                <ActivityIndicator size="small" color={colors.primary} />
              ) : (
                <Ionicons name="save-outline" size={16} color={colors.primary} />
              )}
              <Text style={{ color: colors.primary, fontSize: 13, fontWeight: '700' }}>
                Enregistrer les réglages de balance
              </Text>
            </TouchableOpacity>
          </>
        )}
      </View>
    </View>
  );
}
