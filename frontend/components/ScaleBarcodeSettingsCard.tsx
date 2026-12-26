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
  const [config, setConfig] = useState<ScaleBarcodeConfig>(() =>
    normalizeScaleBarcodeConfig(initialConfig, currency),
  );
  const [testCode, setTestCode] = useState('');
  const [saving, setSaving] = useState(false);

  const currencyCode = String(currency || '').trim().toUpperCase();
  const zeroDec = isZeroDecimalCurrency(currencyCode);

  const presetButtons = useMemo(() => {
    if (zeroDec) {
      return [
        { id: 'uemoa' as const, label: `${currencyCode || 'FCFA'} · 0 déc. (Recommandé)`, recommended: true },
        { id: 'plu4' as const, label: 'PLU 4 chiffres', recommended: false },
        { id: 'europe' as const, label: '2 déc. (EUR / USD)', recommended: false },
      ];
    }
    if (currencyCode === 'EUR') {
      return [
        { id: 'europe' as const, label: 'EUR · 2 déc. (Recommandé)', recommended: true },
        { id: 'plu4' as const, label: 'PLU 4 chiffres', recommended: false },
        { id: 'uemoa' as const, label: '0 déc. (FCFA)', recommended: false },
      ];
    }
    return [
      { id: 'europe' as const, label: `${currencyCode || 'Standard'} · 2 déc. (Recommandé)`, recommended: true },
      { id: 'plu4' as const, label: 'PLU 4 chiffres', recommended: false },
      { id: 'uemoa' as const, label: '0 déc.', recommended: false },
    ];
  }, [currencyCode, zeroDec]);

  const applyPreset = (id: 'europe' | 'uemoa' | 'plu4') => {
    if (id === 'europe') setConfig(buildScalePresetEurope());
    else if (id === 'uemoa') setConfig(buildScalePresetUemoa());
    else setConfig(buildScalePresetPlu4(currency));
  };

  const testResult = useMemo(() => {
    const clean = testCode.replace(/\s+/g, '');
    if (!clean) return null;
    if (!/^\d{13}$/.test(clean)) {
      return { ok: false, text: 'Saisissez ou scannez un code-barres de 13 chiffres.' };
    }
    const validDigit = validateEan13CheckDigit(clean);
    const parsed = parseScaleBarcode(clean, config, currency);
    if (!parsed) {
      return {
        ok: false,
        text: !validDigit && config.verify_check_digit
          ? 'Clé de contrôle EAN-13 invalide.'
          : !config.enabled
            ? 'Le décodage des balances est désactivé.'
            : `Préfixe « ${clean.slice(0, 2)} » ignoré (attendu : 20 à 29).`,
      };
    }
    return {
      ok: true,
      text: parsed.mode === 'weight'
        ? `Valide · Préfixe ${parsed.prefix} · PLU ${parsed.plu} · Poids ${parsed.value} ${parsed.unit}`
        : `Valide · Préfixe ${parsed.prefix} · PLU ${parsed.plu} · Prix ${parsed.value.toLocaleString('fr-FR')} ${currency || ''}`,
    };
  }, [config, currency, testCode]);

  const handleSave = async () => {
    setSaving(true);
    try {
      const updated = await settingsApi.update({ scale_barcode_config: config } as any);
      onSaved(updated);
      if (onFeedback) onFeedback('Les règles des balances et de la douchette ont été enregistrées.', 'success');
      else Alert.alert('Enregistré', 'Les règles des balances poids-prix ont été sauvegardées.');
    } catch (err: any) {
      if (onFeedback) onFeedback(err?.message || "Impossible d'enregistrer ces réglages.", 'error');
      else Alert.alert('Erreur', err?.message || "Impossible d'enregistrer ces réglages.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={{ gap: 12, marginTop: 12, paddingTop: 12, borderTopWidth: 1, borderTopColor: colors.divider }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <View style={{ flex: 1 }}>
          <Text style={{ color: colors.text, fontSize: 14, fontWeight: '700' }}>
            Balances poids-prix (EAN-13 20–29)
          </Text>
          <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 2, lineHeight: 17 }}>
            Ajoute automatiquement le poids ou le prix imprimé par votre balance lors du scan en caisse.
          </Text>
        </View>
        <Switch
          value={config.enabled}
          onValueChange={(enabled) => setConfig((prev) => ({ ...prev, enabled }))}
          trackColor={{ false: colors.divider, true: '#14b8a6' }}
        />
      </View>

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {presetButtons.map((btn) => (
          <TouchableOpacity
            key={btn.id}
            onPress={() => applyPreset(btn.id)}
            style={{
              paddingHorizontal: 10,
              paddingVertical: 7,
              borderRadius: 10,
              borderWidth: 1,
              borderColor: btn.recommended ? '#14b8a6' : colors.divider,
              backgroundColor: btn.recommended ? '#14b8a620' : colors.glass,
            }}
          >
            <Text style={{ color: btn.recommended ? '#14b8a6' : colors.text, fontSize: 11, fontWeight: '700' }}>
              {btn.label}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      <View style={{ gap: 6 }}>
        <Text style={{ color: colors.textSecondary, fontSize: 11, fontWeight: '700' }}>
          Testeur d&apos;étiquette balance en direct
        </Text>
        <TextInput
          value={testCode}
          onChangeText={setTestCode}
          keyboardType="number-pad"
          placeholder="Scannez ou saisissez une vraie étiquette (13 chiffres)…"
          placeholderTextColor={colors.textMuted}
          style={{
            borderWidth: 1,
            borderColor: colors.divider,
            backgroundColor: colors.glass,
            color: colors.text,
            borderRadius: 10,
            paddingHorizontal: 12,
            paddingVertical: 10,
            fontSize: 13,
          }}
        />
        {testResult && (
          <Text style={{ color: testResult.ok ? '#10b981' : '#f59e0b', fontSize: 11, fontWeight: '600' }}>
            {testResult.text}
          </Text>
        )}
      </View>

      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <View style={{ flex: 1 }}>
          <Text style={{ color: colors.text, fontSize: 13, fontWeight: '700' }}>
            Mode douchette actif par défaut en caisse
          </Text>
          <Text style={{ color: colors.textMuted, fontSize: 11, marginTop: 2 }}>
            Ouvre automatiquement la caisse en écoute USB / Bluetooth sans clavier virtuel.
          </Text>
        </View>
        <Switch
          value={Boolean(config.default_scanner_gun)}
          onValueChange={(value) => setConfig((prev) => ({ ...prev, default_scanner_gun: value }))}
          trackColor={{ false: colors.divider, true: '#14b8a6' }}
        />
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
          Enregistrer les règles de balance
        </Text>
      </TouchableOpacity>
    </View>
  );
}
