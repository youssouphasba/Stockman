import React, { useState } from 'react';
import { ActivityIndicator, Alert, Platform, Switch, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../contexts/ThemeContext';
import { fiscal as fiscalApi, settings as settingsApi } from '../services/api';
import {
  normalizeThermalPrinterConfig,
  type ThermalConnectionType,
  type ThermalEncoding,
  type ThermalPrinterConfig,
} from '../utils/escpos';
import {
  discoverMobilePrinters,
  isStockmanEscPosNativeAvailable,
  openCashDrawerMobile,
  printTestTicketMobile,
} from '../utils/thermalPrinter';
import type { EscPosBluetoothDevice } from '../modules/stockman-escpos';

export default function ThermalPrinterSettingsCard({
  initialConfig,
  storeName,
  onSaved,
  onFeedback,
}: {
  initialConfig?: Partial<ThermalPrinterConfig> | null;
  storeName?: string;
  onSaved: (updated: any) => void;
  onFeedback?: (message: string, tone?: 'success' | 'error') => void;
}) {
  const { colors } = useTheme();
  const [config, setConfig] = useState<ThermalPrinterConfig>(() =>
    normalizeThermalPrinterConfig(initialConfig),
  );
  const [devices, setDevices] = useState<EscPosBluetoothDevice[]>([]);
  const [scanning, setScanning] = useState(false);
  const [testing, setTesting] = useState<'print' | 'drawer' | null>(null);
  const [saving, setSaving] = useState(false);
  const nativeReady = isStockmanEscPosNativeAvailable();

  const handleScan = async () => {
    setScanning(true);
    try {
      const mode = Platform.OS === 'ios' ? 'ble' : 'bluetooth';
      const found = await discoverMobilePrinters(mode);
      setDevices(found);
      if (found.length === 0) {
        Alert.alert(
          'Aucune imprimante trouvée',
          Platform.OS === 'android'
            ? "Appairez d'abord l'imprimante dans les réglages Bluetooth du téléphone, puis relancez la recherche."
            : "Vérifiez que l'imprimante BLE est allumée à proximité et réessayez.",
        );
      }
    } catch (err: any) {
      Alert.alert('Bluetooth', err?.message || "Impossible de rechercher les imprimantes.");
    } finally {
      setScanning(false);
    }
  };

  const handleTestPrint = async () => {
    setTesting('print');
    try {
      const res = await printTestTicketMobile(storeName || 'Mon commerce', config);
      if (res.mode === 'escpos') {
        if (onFeedback) onFeedback('Ticket de test ESC/POS envoyé à votre imprimante.');
        else Alert.alert('Imprimé', 'Ticket de test ESC/POS envoyé à votre imprimante.');
      }
    } catch (err: any) {
      if (onFeedback) onFeedback(err?.message || "Impossible d'imprimer le ticket de test.", 'error');
      else Alert.alert('Erreur', err?.message || "Impossible d'imprimer le ticket de test.");
    } finally {
      setTesting(null);
    }
  };

  const handleTestDrawer = async () => {
    setTesting('drawer');
    try {
      await openCashDrawerMobile(config);
      await fiscalApi.logCashDrawerOpen('test').catch(() => {});
      if (onFeedback) onFeedback('Impulsion tiroir-caisse envoyée (journalisée dans le JET fiscal).');
      else Alert.alert('Tiroir-caisse', 'Impulsion envoyée (journalisée dans le JET fiscal).');
    } catch (err: any) {
      if (onFeedback) onFeedback(err?.message || "Impossible d'ouvrir le tiroir-caisse.", 'error');
      else Alert.alert('Tiroir-caisse', err?.message || "Impossible d'ouvrir le tiroir-caisse.");
    } finally {
      setTesting(null);
    }
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const updated = await settingsApi.update({ thermal_printer_config: config } as any);
      onSaved(updated);
      if (onFeedback) onFeedback("Réglages de l'imprimante thermique sauvegardés.");
      else Alert.alert('Enregistré', "Réglages de l'imprimante thermique sauvegardés.");
    } catch (err: any) {
      if (onFeedback) onFeedback(err?.message || "Impossible d'enregistrer ces réglages.", 'error');
      else Alert.alert('Erreur', err?.message || "Impossible d'enregistrer ces réglages.");
    } finally {
      setSaving(false);
    }
  };

  const connectionChoices: Array<{ id: ThermalConnectionType; label: string }> = [
    { id: 'system', label: 'Système 58/80' },
    { id: 'lan', label: 'Wi-Fi / LAN' },
    { id: Platform.OS === 'ios' ? 'ble' : 'bluetooth', label: Platform.OS === 'ios' ? 'Bluetooth LE' : 'Bluetooth' },
  ];

  return (
    <View style={{ gap: 12, marginTop: 14, paddingTop: 14, borderTopWidth: 1, borderTopColor: colors.divider }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <View style={{ flex: 1 }}>
          <Text style={{ color: colors.text, fontSize: 14, fontWeight: '700' }}>
            Imprimante thermique ESC/POS &amp; tiroir-caisse
          </Text>
          <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 2, lineHeight: 17 }}>
            Rouleaux 58 mm / 80 mm (Epson, Xprinter, Bixolon, Rongta…) et ouverture RJ11.
          </Text>
        </View>
        <Switch
          value={config.enabled}
          onValueChange={(enabled) => setConfig((prev) => ({ ...prev, enabled }))}
          trackColor={{ false: colors.divider, true: '#0ea5e9' }}
        />
      </View>

      <View
        style={{
          paddingHorizontal: 10,
          paddingVertical: 7,
          borderRadius: 10,
          borderWidth: 1,
          borderColor: nativeReady ? '#10b98144' : '#f59e0b44',
          backgroundColor: nativeReady ? '#10b98115' : '#f59e0b15',
          flexDirection: 'row',
          alignItems: 'center',
          gap: 6,
        }}
      >
        <Ionicons
          name={nativeReady ? 'checkmark-circle' : 'information-circle'}
          size={15}
          color={nativeReady ? '#10b981' : '#f59e0b'}
        />
        <Text style={{ color: nativeReady ? '#10b981' : '#f59e0b', fontSize: 11, fontWeight: '600', flex: 1 }}>
          {nativeReady
            ? 'Moteur natif ESC/POS actif (Bluetooth + Wi-Fi LAN 9100 + tiroir RJ11).'
            : 'Mode système 58/80 mm actif ; Bluetooth/LAN direct disponible après mise à jour store.'}
        </Text>
      </View>

      <View style={{ flexDirection: 'row', gap: 8 }}>
        {([58, 80] as const).map((w) => {
          const active = config.paper_width === w;
          return (
            <TouchableOpacity
              key={w}
              onPress={() => setConfig((prev) => ({ ...prev, paper_width: w, chars_per_line: w === 58 ? 32 : 48 }))}
              style={{
                flex: 1,
                paddingVertical: 8,
                borderRadius: 10,
                borderWidth: 1,
                borderColor: active ? '#0ea5e9' : colors.divider,
                backgroundColor: active ? '#0ea5e920' : colors.glass,
                alignItems: 'center',
              }}
            >
              <Text style={{ color: active ? '#0ea5e9' : colors.text, fontSize: 12, fontWeight: '700' }}>
                {w} mm ({w === 58 ? '32 col.' : '48 col.'})
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      <View style={{ flexDirection: 'row', gap: 6 }}>
        {([
          { id: 'cp1252', label: 'CP1252 (€)' },
          { id: 'cp858', label: 'CP858' },
          { id: 'ascii', label: 'ASCII' },
        ] as Array<{ id: ThermalEncoding; label: string }>).map((enc) => {
          const active = config.encoding === enc.id;
          return (
            <TouchableOpacity
              key={enc.id}
              onPress={() => setConfig((prev) => ({ ...prev, encoding: enc.id }))}
              style={{
                flex: 1,
                paddingVertical: 7,
                borderRadius: 9,
                borderWidth: 1,
                borderColor: active ? '#0ea5e9' : colors.divider,
                backgroundColor: active ? '#0ea5e920' : 'transparent',
                alignItems: 'center',
              }}
            >
              <Text style={{ color: active ? '#0ea5e9' : colors.textSecondary, fontSize: 11, fontWeight: '700' }}>
                {enc.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      <View style={{ flexDirection: 'row', gap: 6 }}>
        {connectionChoices.map((c) => {
          const active = config.connection_type === c.id;
          return (
            <TouchableOpacity
              key={c.id}
              onPress={() => setConfig((prev) => ({ ...prev, connection_type: c.id }))}
              style={{
                flex: 1,
                paddingVertical: 8,
                borderRadius: 10,
                borderWidth: 1,
                borderColor: active ? colors.primary : colors.divider,
                backgroundColor: active ? colors.primary + '20' : colors.glass,
                alignItems: 'center',
              }}
            >
              <Text style={{ color: active ? colors.primary : colors.text, fontSize: 11, fontWeight: '700' }}>
                {c.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {config.connection_type === 'lan' && (
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <TextInput
            value={config.lan_host}
            onChangeText={(lan_host) => setConfig((prev) => ({ ...prev, lan_host }))}
            placeholder="Adresse IP de l'imprimante"
            placeholderTextColor={colors.textMuted}
            autoCapitalize="none"
            style={{
              flex: 2,
              borderWidth: 1,
              borderColor: colors.divider,
              backgroundColor: colors.glass,
              color: colors.text,
              borderRadius: 10,
              paddingHorizontal: 12,
              paddingVertical: 9,
              fontSize: 13,
            }}
          />
          <TextInput
            value={String(config.lan_port || 9100)}
            onChangeText={(val) => setConfig((prev) => ({ ...prev, lan_port: Number(val.replace(/\D/g, '')) || 9100 }))}
            keyboardType="number-pad"
            placeholder="9100"
            placeholderTextColor={colors.textMuted}
            style={{
              flex: 1,
              borderWidth: 1,
              borderColor: colors.divider,
              backgroundColor: colors.glass,
              color: colors.text,
              borderRadius: 10,
              paddingHorizontal: 12,
              paddingVertical: 9,
              fontSize: 13,
            }}
          />
        </View>
      )}

      {(config.connection_type === 'bluetooth' || config.connection_type === 'ble') && (
        <View style={{ gap: 8 }}>
          {config.bluetooth_name ? (
            <Text style={{ color: '#10b981', fontSize: 12, fontWeight: '700' }}>
              Sélectionnée : {config.bluetooth_name}
            </Text>
          ) : null}
          <TouchableOpacity
            onPress={() => void handleScan()}
            disabled={scanning}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 8,
              paddingVertical: 9,
              borderRadius: 10,
              borderWidth: 1,
              borderColor: '#0ea5e955',
              backgroundColor: '#0ea5e915',
            }}
          >
            {scanning ? <ActivityIndicator size="small" color="#0ea5e9" /> : <Ionicons name="bluetooth-outline" size={16} color="#0ea5e9" />}
            <Text style={{ color: '#0ea5e9', fontSize: 12, fontWeight: '700' }}>
              {scanning ? 'Recherche…' : 'Rechercher mes imprimantes'}
            </Text>
          </TouchableOpacity>
          {devices.map((d) => (
            <TouchableOpacity
              key={d.address || d.id}
              onPress={() =>
                setConfig((prev) => ({
                  ...prev,
                  bluetooth_address: d.address || d.id,
                  bluetooth_name: d.name,
                }))
              }
              style={{
                padding: 10,
                borderRadius: 10,
                borderWidth: 1,
                borderColor: config.bluetooth_address === (d.address || d.id) ? '#10b981' : colors.divider,
                backgroundColor: config.bluetooth_address === (d.address || d.id) ? '#10b98118' : colors.glass,
              }}
            >
              <Text style={{ color: colors.text, fontSize: 12, fontWeight: '700' }}>{d.name}</Text>
              <Text style={{ color: colors.textMuted, fontSize: 10 }}>{d.address || d.id}</Text>
            </TouchableOpacity>
          ))}
        </View>
      )}

      <View style={{ gap: 8 }}>
        {[
          { key: 'auto_print_receipt' as const, label: 'Imprimer automatiquement après vente' },
          { key: 'auto_cut' as const, label: 'Coupe papier automatique' },
          { key: 'print_qr_code' as const, label: 'QR code du reçu numérique' },
          { key: 'cash_drawer_enabled' as const, label: 'Tiroir-caisse RJ11 activé' },
          { key: 'cash_drawer_auto_open' as const, label: 'Ouverture auto. sur espèces' },
        ].map((opt) => (
          <View key={opt.key} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <Text style={{ color: colors.textSecondary, fontSize: 12, fontWeight: '600', flex: 1 }}>{opt.label}</Text>
            <Switch
              value={Boolean(config[opt.key])}
              onValueChange={(val) => setConfig((prev) => ({ ...prev, [opt.key]: val }))}
              trackColor={{ false: colors.divider, true: '#0ea5e9' }}
            />
          </View>
        ))}

        {config.cash_drawer_enabled && (
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <Text style={{ color: colors.textSecondary, fontSize: 12, fontWeight: '600' }}>Broche tiroir RJ11</Text>
            <View style={{ flexDirection: 'row', gap: 6 }}>
              {([0, 1] as const).map((pin) => (
                <TouchableOpacity
                  key={pin}
                  onPress={() => setConfig((prev) => ({ ...prev, cash_drawer_pin: pin }))}
                  style={{
                    paddingHorizontal: 10,
                    paddingVertical: 5,
                    borderRadius: 8,
                    borderWidth: 1,
                    borderColor: config.cash_drawer_pin === pin ? '#f59e0b' : colors.divider,
                    backgroundColor: config.cash_drawer_pin === pin ? '#f59e0b22' : 'transparent',
                  }}
                >
                  <Text style={{ color: config.cash_drawer_pin === pin ? '#f59e0b' : colors.textSecondary, fontSize: 11, fontWeight: '700' }}>
                    Pin {pin === 0 ? '2' : '5'}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>
        )}
      </View>

      <View style={{ flexDirection: 'row', gap: 8 }}>
        <TouchableOpacity
          disabled={testing !== null}
          onPress={() => void handleTestPrint()}
          style={{
            flex: 1,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 6,
            paddingVertical: 10,
            borderRadius: 10,
            borderWidth: 1,
            borderColor: colors.divider,
            backgroundColor: colors.glass,
          }}
        >
          {testing === 'print' ? <ActivityIndicator size="small" color={colors.text} /> : <Ionicons name="print-outline" size={16} color={colors.text} />}
          <Text style={{ color: colors.text, fontSize: 12, fontWeight: '700' }}>Ticket test</Text>
        </TouchableOpacity>
        {config.cash_drawer_enabled && (
          <TouchableOpacity
            disabled={testing !== null}
            onPress={() => void handleTestDrawer()}
            style={{
              flex: 1,
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 6,
              paddingVertical: 10,
              borderRadius: 10,
              borderWidth: 1,
              borderColor: '#f59e0b55',
              backgroundColor: '#f59e0b18',
            }}
          >
            {testing === 'drawer' ? <ActivityIndicator size="small" color="#f59e0b" /> : <Ionicons name="file-tray-outline" size={16} color="#f59e0b" />}
            <Text style={{ color: '#f59e0b', fontSize: 12, fontWeight: '700' }}>Tester tiroir</Text>
          </TouchableOpacity>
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
        {saving ? <ActivityIndicator size="small" color={colors.primary} /> : <Ionicons name="save-outline" size={16} color={colors.primary} />}
        <Text style={{ color: colors.primary, fontSize: 13, fontWeight: '700' }}>
          Enregistrer l&apos;imprimante
        </Text>
      </TouchableOpacity>
    </View>
  );
}
