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
import i18n from '../services/i18n';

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
  const [savedSnapshot, setSavedSnapshot] = useState<ThermalPrinterConfig>(() =>
    normalizeThermalPrinterConfig(initialConfig),
  );
  const [config, setConfig] = useState<ThermalPrinterConfig>(() =>
    normalizeThermalPrinterConfig(initialConfig),
  );
  const [devices, setDevices] = useState<EscPosBluetoothDevice[]>([]);
  const [scanning, setScanning] = useState(false);
  const [testing, setTesting] = useState<'print' | 'drawer' | null>(null);
  const [saving, setSaving] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const nativeReady = isStockmanEscPosNativeAvailable();
  const isDirty = JSON.stringify(config) !== JSON.stringify(savedSnapshot);

  const handleScan = async () => {
    setScanning(true);
    try {
      const mode = Platform.OS === 'ios' ? 'ble' : 'bluetooth';
      const found = await discoverMobilePrinters(mode);
      setDevices(found);
      if (found.length === 0) {
        Alert.alert(
          i18n.t('thermal_printer_settings.aucune_imprimante_trouvee', { defaultValue: "Aucune imprimante trouvée" }),
          Platform.OS === 'android'
            ? i18n.t('thermal_printer_settings.associez_d_abord_l_imprimante_dans_les_reglages_bluetoot', { defaultValue: "Associez d'abord l'imprimante dans les réglages Bluetooth du téléphone, puis relancez la recherche." })
            : i18n.t('thermal_printer_settings.verifiez_que_l_imprimante_bluetooth_est_allumee_a_proxim', { defaultValue: "Vérifiez que l'imprimante Bluetooth est allumée à proximité et réessayez." }),
        );
      }
    } catch (err: any) {
      Alert.alert('Bluetooth', err?.message || i18n.t('thermal_printer_settings.impossible_de_rechercher_les_imprimantes', { defaultValue: "Impossible de rechercher les imprimantes." }));
    } finally {
      setScanning(false);
    }
  };

  const handleTestPrint = async () => {
    setTesting('print');
    try {
      const res = await printTestTicketMobile(storeName || 'Mon commerce', config);
      if (res.mode === 'escpos') {
        if (onFeedback) onFeedback(i18n.t('thermal_printer_settings.ticket_de_test_envoye_a_votre_imprimante', { defaultValue: "Ticket de test envoyé à votre imprimante." }));
        else Alert.alert(i18n.t('thermal_printer_settings.imprime', { defaultValue: "Imprimé" }), i18n.t('thermal_printer_settings.ticket_de_test_envoye_a_votre_imprimante', { defaultValue: "Ticket de test envoyé à votre imprimante." }));
      }
    } catch (err: any) {
      if (onFeedback) onFeedback(err?.message || i18n.t('thermal_printer_settings.impossible_d_imprimer_le_ticket_de_test', { defaultValue: "Impossible d'imprimer le ticket de test." }), 'error');
      else Alert.alert(i18n.t('common.error', { defaultValue: "Erreur" }), err?.message || i18n.t('thermal_printer_settings.impossible_d_imprimer_le_ticket_de_test', { defaultValue: "Impossible d'imprimer le ticket de test." }));
    } finally {
      setTesting(null);
    }
  };

  const handleTestDrawer = async () => {
    setTesting('drawer');
    try {
      await openCashDrawerMobile(config);
      await fiscalApi.logCashDrawerOpen('test').catch(() => {});
      if (onFeedback) onFeedback(i18n.t('thermal_printer_settings.ouverture_du_tiroir_caisse_envoyee_enregistree_dans_le_j', { defaultValue: "Ouverture du tiroir-caisse envoyée (enregistrée dans le journal de caisse)." }));
      else Alert.alert(i18n.t('thermal_printer_settings.tiroir_caisse', { defaultValue: "Tiroir-caisse" }), i18n.t('thermal_printer_settings.ouverture_envoyee_enregistree_dans_le_journal_de_caisse', { defaultValue: "Ouverture envoyée (enregistrée dans le journal de caisse)." }));
    } catch (err: any) {
      if (onFeedback) onFeedback(err?.message || i18n.t('thermal_printer_settings.impossible_d_ouvrir_le_tiroir_caisse', { defaultValue: "Impossible d'ouvrir le tiroir-caisse." }), 'error');
      else Alert.alert(i18n.t('thermal_printer_settings.tiroir_caisse', { defaultValue: "Tiroir-caisse" }), err?.message || i18n.t('thermal_printer_settings.impossible_d_ouvrir_le_tiroir_caisse', { defaultValue: "Impossible d'ouvrir le tiroir-caisse." }));
    } finally {
      setTesting(null);
    }
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const updated = await settingsApi.update({ thermal_printer_config: config } as any);
      setSavedSnapshot(normalizeThermalPrinterConfig(config));
      onSaved(updated);
      if (onFeedback) onFeedback(i18n.t('thermal_printer_settings.reglages_de_l_imprimante_enregistres', { defaultValue: "Réglages de l'imprimante enregistrés." }));
      else Alert.alert(i18n.t('thermal_printer_settings.enregistre', { defaultValue: "Enregistré" }), i18n.t('thermal_printer_settings.reglages_de_l_imprimante_enregistres', { defaultValue: "Réglages de l'imprimante enregistrés." }));
    } catch (err: any) {
      if (onFeedback) onFeedback(err?.message || i18n.t('thermal_printer_settings.impossible_d_enregistrer_ces_reglages', { defaultValue: "Impossible d'enregistrer ces réglages." }), 'error');
      else Alert.alert(i18n.t('common.error', { defaultValue: "Erreur" }), err?.message || i18n.t('thermal_printer_settings.impossible_d_enregistrer_ces_reglages', { defaultValue: "Impossible d'enregistrer ces réglages." }));
    } finally {
      setSaving(false);
    }
  };

  const connectionChoices: Array<{ id: ThermalConnectionType; label: string }> = [
    { id: 'system', label: 'Standard' },
    { id: Platform.OS === 'ios' ? 'ble' : 'bluetooth', label: Platform.OS === 'ios' ? i18n.t('thermal_printer_settings.bluetooth_le', { defaultValue: "Bluetooth LE" }) : 'Bluetooth' },
    { id: 'lan', label: i18n.t('thermal_printer_settings.wi_fi_reseau', { defaultValue: "Wi-Fi / Réseau" }) },
  ];

  const statusColor = config.enabled ? '#10b981' : colors.textMuted;

  return (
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
              Imprimante de tickets &amp; tiroir-caisse
            </Text>
            <View
              style={{
                paddingHorizontal: 8,
                paddingVertical: 2,
                borderRadius: 999,
                borderWidth: 1,
                borderColor: config.enabled ? '#10b98155' : colors.divider,
                backgroundColor: config.enabled ? '#10b98118' : 'transparent',
              }}
            >
              <Text style={{ color: statusColor, fontSize: 10, fontWeight: '700' }}>
                {config.enabled ? 'Active' : i18n.t('shipping_promos.off', { defaultValue: "Désactivée" })}
              </Text>
            </View>
          </View>
          <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 3, lineHeight: 17 }}>
            Imprimez vos tickets (58 ou 80 mm) et ouvrez votre tiroir-caisse.
          </Text>
        </View>
        <Switch
          value={config.enabled}
          onValueChange={(enabled) => setConfig((prev) => ({ ...prev, enabled }))}
          trackColor={{ false: colors.divider, true: '#0ea5e9' }}
        />
      </View>

      {!config.enabled ? (
        isDirty ? (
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
          {!nativeReady && config.connection_type !== 'system' && (
            <View
              style={{
                paddingHorizontal: 10,
                paddingVertical: 8,
                borderRadius: 10,
                borderWidth: 1,
                borderColor: '#f59e0b55',
                backgroundColor: '#f59e0b15',
                flexDirection: 'row',
                alignItems: 'flex-start',
                gap: 6,
              }}
            >
              <Ionicons name="information-circle" size={16} color="#f59e0b" style={{ marginTop: 1 }} />
              <Text style={{ color: '#f59e0b', fontSize: 11, fontWeight: '600', flex: 1, lineHeight: 16 }}>
                L&apos;impression directe Bluetooth ou Wi-Fi nécessite la dernière mise à jour de l&apos;application ; en attendant, le mode Standard fonctionne immédiatement.
              </Text>
            </View>
          )}

          {/* Largeur du papier */}
          <View style={{ gap: 6 }}>
            <Text style={{ color: colors.textSecondary, fontSize: 12, fontWeight: '700' }}>
              Largeur du papier
            </Text>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              {([
                { w: 58 as const, label: 'Petit rouleau (58 mm)' },
                { w: 80 as const, label: 'Grand rouleau (80 mm)' },
              ]).map((item) => {
                const active = config.paper_width === item.w;
                return (
                  <TouchableOpacity
                    key={item.w}
                    onPress={() => setConfig((prev) => ({ ...prev, paper_width: item.w, chars_per_line: item.w === 58 ? 32 : 48 }))}
                    style={{
                      flex: 1,
                      paddingVertical: 9,
                      paddingHorizontal: 6,
                      borderRadius: 10,
                      borderWidth: 1,
                      borderColor: active ? '#0ea5e9' : colors.divider,
                      backgroundColor: active ? '#0ea5e920' : 'transparent',
                      alignItems: 'center',
                    }}
                  >
                    <Text style={{ color: active ? '#0ea5e9' : colors.text, fontSize: 11, fontWeight: '700', textAlign: 'center' }}>
                      {item.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>

          {/* Mode de connexion */}
          <View style={{ gap: 6 }}>
            <Text style={{ color: colors.textSecondary, fontSize: 12, fontWeight: '700' }}>
              Mode de connexion
            </Text>
            <View style={{ flexDirection: 'row', gap: 6 }}>
              {connectionChoices.map((c) => {
                const active = config.connection_type === c.id;
                return (
                  <TouchableOpacity
                    key={c.id}
                    onPress={() => setConfig((prev) => ({ ...prev, connection_type: c.id }))}
                    style={{
                      flex: 1,
                      paddingVertical: 9,
                      borderRadius: 10,
                      borderWidth: 1,
                      borderColor: active ? colors.primary : colors.divider,
                      backgroundColor: active ? colors.primary + '20' : 'transparent',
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
            {config.connection_type === 'system' && (
              <Text style={{ color: colors.textMuted, fontSize: 11 }}>
                Utilise l&apos;impression intégrée du téléphone.
              </Text>
            )}
          </View>

          {config.connection_type === 'lan' && (
            <View style={{ gap: 6 }}>
              <Text style={{ color: colors.textSecondary, fontSize: 12, fontWeight: '700' }}>
                Adresse IP de l&apos;imprimante
              </Text>
              <TextInput
                value={config.lan_host}
                onChangeText={(lan_host) => setConfig((prev) => ({ ...prev, lan_host }))}
                placeholder="Ex. 192.168.1.50"
                placeholderTextColor={colors.textMuted}
                autoCapitalize="none"
                style={{
                  borderWidth: 1,
                  borderColor: colors.divider,
                  backgroundColor: 'transparent',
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
                  {scanning ? 'Recherche…' : i18n.t('thermal_printer_settings.rechercher_mes_imprimantes', { defaultValue: "Rechercher mes imprimantes" })}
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
                    backgroundColor: config.bluetooth_address === (d.address || d.id) ? '#10b98118' : 'transparent',
                  }}
                >
                  <Text style={{ color: colors.text, fontSize: 12, fontWeight: '700' }}>{d.name}</Text>
                  <Text style={{ color: colors.textMuted, fontSize: 10 }}>{d.address || d.id}</Text>
                </TouchableOpacity>
              ))}
            </View>
          )}

          {/* Comportement en caisse */}
          <View style={{ gap: 8, paddingTop: 4, borderTopWidth: 1, borderTopColor: colors.divider }}>
            <Text style={{ color: colors.textSecondary, fontSize: 12, fontWeight: '700', marginTop: 4 }}>
              Comportement en caisse
            </Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
              <Text style={{ color: colors.text, fontSize: 12, fontWeight: '600', flex: 1 }}>
                Imprimer automatiquement après chaque vente
              </Text>
              <Switch
                value={Boolean(config.auto_print_receipt)}
                onValueChange={(val) => setConfig((prev) => ({ ...prev, auto_print_receipt: val }))}
                trackColor={{ false: colors.divider, true: '#0ea5e9' }}
              />
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
              <Text style={{ color: colors.text, fontSize: 12, fontWeight: '600', flex: 1 }}>
                Tiroir-caisse connecté à l&apos;imprimante
              </Text>
              <Switch
                value={Boolean(config.cash_drawer_enabled)}
                onValueChange={(val) => setConfig((prev) => ({ ...prev, cash_drawer_enabled: val }))}
                trackColor={{ false: colors.divider, true: '#0ea5e9' }}
              />
            </View>
            {config.cash_drawer_enabled && (
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                <Text style={{ color: colors.textSecondary, fontSize: 12, fontWeight: '600', flex: 1 }}>
                  Ouvrir le tiroir lors d&apos;un paiement en espèces
                </Text>
                <Switch
                  value={Boolean(config.cash_drawer_auto_open)}
                  onValueChange={(val) => setConfig((prev) => ({ ...prev, cash_drawer_auto_open: val }))}
                  trackColor={{ false: colors.divider, true: '#0ea5e9' }}
                />
              </View>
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
                  <Text style={{ color: colors.textSecondary, fontSize: 12, fontWeight: '600', flex: 1 }}>
                    Coupe papier automatique
                  </Text>
                  <Switch
                    value={Boolean(config.auto_cut)}
                    onValueChange={(val) => setConfig((prev) => ({ ...prev, auto_cut: val }))}
                    trackColor={{ false: colors.divider, true: '#0ea5e9' }}
                  />
                </View>

                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                  <Text style={{ color: colors.textSecondary, fontSize: 12, fontWeight: '600', flex: 1 }}>
                    Afficher le QR code du reçu sur le ticket
                  </Text>
                  <Switch
                    value={Boolean(config.print_qr_code)}
                    onValueChange={(val) => setConfig((prev) => ({ ...prev, print_qr_code: val }))}
                    trackColor={{ false: colors.divider, true: '#0ea5e9' }}
                  />
                </View>

                <View style={{ gap: 6 }}>
                  <Text style={{ color: colors.textSecondary, fontSize: 12, fontWeight: '600' }}>
                    Encodage des caractères
                  </Text>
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
                  <Text style={{ color: colors.textMuted, fontSize: 11 }}>
                    À modifier uniquement si les accents ou le symbole € s&apos;impriment mal.
                  </Text>
                </View>

                {config.connection_type === 'lan' && (
                  <View style={{ gap: 6 }}>
                    <Text style={{ color: colors.textSecondary, fontSize: 12, fontWeight: '600' }}>
                      Port réseau (par défaut : 9100)
                    </Text>
                    <TextInput
                      value={String(config.lan_port || 9100)}
                      onChangeText={(val) => setConfig((prev) => ({ ...prev, lan_port: Number(val.replace(/\D/g, '')) || 9100 }))}
                      keyboardType="number-pad"
                      placeholder="9100"
                      placeholderTextColor={colors.textMuted}
                      style={{
                        borderWidth: 1,
                        borderColor: colors.divider,
                        backgroundColor: 'transparent',
                        color: colors.text,
                        borderRadius: 10,
                        paddingHorizontal: 12,
                        paddingVertical: 8,
                        fontSize: 13,
                      }}
                    />
                  </View>
                )}

                {config.cash_drawer_enabled && (
                  <View style={{ gap: 6 }}>
                    <Text style={{ color: colors.textSecondary, fontSize: 12, fontWeight: '600' }}>
                      Broche du tiroir (RJ11)
                    </Text>
                    <View style={{ flexDirection: 'row', gap: 6 }}>
                      {([
                        { pin: 0 as const, label: 'Broche 2 (standard)' },
                        { pin: 1 as const, label: 'Broche 5' },
                      ]).map((item) => {
                        const active = config.cash_drawer_pin === item.pin;
                        return (
                          <TouchableOpacity
                            key={item.pin}
                            onPress={() => setConfig((prev) => ({ ...prev, cash_drawer_pin: item.pin }))}
                            style={{
                              flex: 1,
                              paddingHorizontal: 10,
                              paddingVertical: 7,
                              borderRadius: 8,
                              borderWidth: 1,
                              borderColor: active ? '#f59e0b' : colors.divider,
                              backgroundColor: active ? '#f59e0b22' : 'transparent',
                              alignItems: 'center',
                            }}
                          >
                            <Text style={{ color: active ? '#f59e0b' : colors.textSecondary, fontSize: 11, fontWeight: '700' }}>
                              {item.label}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                    <Text style={{ color: colors.textMuted, fontSize: 11 }}>
                      Essayez la broche 5 si le tiroir ne s&apos;ouvre pas.
                    </Text>
                  </View>
                )}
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
                backgroundColor: 'transparent',
              }}
            >
              {testing === 'print' ? <ActivityIndicator size="small" color={colors.text} /> : <Ionicons name="print-outline" size={16} color={colors.text} />}
              <Text style={{ color: colors.text, fontSize: 11, fontWeight: '700' }}>{i18n.t('thermal_printer_settings.imprimer_un_ticket_test', { defaultValue: "Imprimer un ticket test" }) }</Text>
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
                <Text style={{ color: '#f59e0b', fontSize: 11, fontWeight: '700' }}>{i18n.t('thermal_printer_settings.tester_le_tiroir', { defaultValue: "Tester le tiroir" }) }</Text>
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
        </>
      )}
    </View>
  );
}
