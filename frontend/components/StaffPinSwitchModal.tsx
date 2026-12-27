import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Modal, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../contexts/ThemeContext';
import { useAuth } from '../contexts/AuthContext';
import { PinOperator, staffPin } from '../services/api';
import { BorderRadius, FontSize, Spacing } from '../constants/theme';
import { STAFF_ROLE_PRESETS } from '../../shared/restaurant';
import i18n from '../services/i18n';

type Props = {
  visible: boolean;
  onClose: () => void;
  onSwitched?: (operatorName: string) => void;
};

const ROLE_LABELS: Record<string, string> = Object.fromEntries(
  STAFF_ROLE_PRESETS.map((p) => [p.key, p.label]),
);

export default function StaffPinSwitchModal({ visible, onClose, onSwitched }: Props) {
  const { colors } = useTheme();
  const { user, switchOperatorByPin } = useAuth();
  const [operators, setOperators] = useState<PinOperator[]>([]);
  const [selectedUserId, setSelectedUserId] = useState<string | undefined>(undefined);
  const [pin, setPin] = useState('');
  const [mode, setMode] = useState<'switch' | 'set_my_pin'>('switch');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    setPin('');
    setError(null);
    setMode('switch');
    setSelectedUserId(undefined);
    staffPin
      .operators()
      .then((list) => setOperators(Array.isArray(list) ? list : []))
      .catch(() => setOperators([]));
  }, [visible]);

  const appendDigit = (digit: string) => {
    setError(null);
    setPin((prev) => (prev.length >= 6 ? prev : prev + digit));
  };

  const backspace = () => {
    setError(null);
    setPin((prev) => prev.slice(0, -1));
  };

  const handleSubmit = async () => {
    if (pin.length < 4) {
      setError('Saisissez entre 4 et 6 chiffres.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      if (mode === 'set_my_pin') {
        await staffPin.setMyPin(pin);
        Alert.alert(i18n.t('staff_pin.pin_enregistre', { defaultValue: "PIN enregistré" }), i18n.t('staff_pin.votre_code_pin_rapide_est_maintenant_actif_pour_la_caiss', { defaultValue: "Votre code PIN rapide est maintenant actif pour la caisse." }));
        const updated = await staffPin.operators().catch(() => operators);
        setOperators(Array.isArray(updated) ? updated : operators);
        setPin('');
        setMode('switch');
      } else {
        const switched = await switchOperatorByPin(pin, selectedUserId);
        onSwitched?.(switched.name);
        onClose();
      }
    } catch (e: any) {
      setError(e?.message || 'Code PIN incorrect.');
      setPin('');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <View style={[styles.sheet, { backgroundColor: colors.bgMid, borderColor: colors.glassBorder }]}>
          <View style={styles.header}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.title, { color: colors.text }]}>
                {mode === 'set_my_pin' ? i18n.t('staff_pin.definir_mon_code_pin_rapide', { defaultValue: "Définir mon code PIN rapide" }) : i18n.t('staff_pin.changement_rapide_doperateur', { defaultValue: "Changement rapide d’opérateur" })}
              </Text>
              <Text style={{ color: colors.textMuted, fontSize: FontSize.xs }}>
                Actif : {user?.name || i18n.t('staff_pin.operateur', { defaultValue: "Opérateur" })}
                {user?.staff_role_preset && ROLE_LABELS[user.staff_role_preset]
                  ? ` · ${ROLE_LABELS[user.staff_role_preset]}`
                  : ''}
              </Text>
            </View>
            <TouchableOpacity onPress={onClose}>
              <Ionicons name="close" size={22} color={colors.text} />
            </TouchableOpacity>
          </View>

          {mode === 'switch' && operators.length > 0 && (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.operatorsRow}>
              <TouchableOpacity
                onPress={() => setSelectedUserId(undefined)}
                style={[
                  styles.opChip,
                  {
                    borderColor: !selectedUserId ? colors.primary : colors.divider,
                    backgroundColor: !selectedUserId ? colors.primary + '22' : colors.glass,
                  },
                ]}
              >
                <Text style={{ color: !selectedUserId ? colors.primary : colors.textSecondary, fontSize: 12, fontWeight: '700' }}>
                  Auto (par PIN)
                </Text>
              </TouchableOpacity>
              {operators.map((op) => {
                const active = selectedUserId === op.user_id;
                const roleLabel = op.staff_role_preset ? ROLE_LABELS[op.staff_role_preset] : op.role === 'shopkeeper' ? i18n.t('staff_pin.gerant', { defaultValue: "Gérant" }) : i18n.t('users.staff_label', { defaultValue: "Équipe" });
                return (
                  <TouchableOpacity
                    key={op.user_id}
                    onPress={() => setSelectedUserId(op.user_id)}
                    style={[
                      styles.opChip,
                      {
                        borderColor: active ? colors.primary : colors.divider,
                        backgroundColor: active ? colors.primary + '22' : colors.glass,
                      },
                    ]}
                  >
                    <Text style={{ color: active ? colors.primary : colors.text, fontSize: 12, fontWeight: '700' }}>
                      {op.name}
                    </Text>
                    <Text style={{ color: colors.textMuted, fontSize: 10 }}>{roleLabel}</Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          )}

          <View style={styles.dotsRow}>
            {[0, 1, 2, 3, 4, 5].map((idx) => (
              <View
                key={idx}
                style={[
                  styles.dot,
                  {
                    borderColor: idx < pin.length ? colors.primary : colors.divider,
                    backgroundColor: idx < pin.length ? colors.primary : 'transparent',
                  },
                ]}
              />
            ))}
          </View>

          {error && <Text style={[styles.errorText, { color: colors.danger }]}>{error}</Text>}

          <View style={styles.keypad}>
            {['1', '2', '3', '4', '5', '6', '7', '8', '9', 'C', '0', '⌫'].map((key) => (
              <TouchableOpacity
                key={key}
                onPress={() => {
                  if (key === 'C') setPin('');
                  else if (key === '⌫') backspace();
                  else appendDigit(key);
                }}
                style={[styles.keyBtn, { backgroundColor: colors.glass, borderColor: colors.glassBorder }]}
              >
                <Text style={[styles.keyText, { color: colors.text }]}>{key}</Text>
              </TouchableOpacity>
            ))}
          </View>

          <TouchableOpacity
            onPress={() => void handleSubmit()}
            disabled={loading || pin.length < 4}
            style={[
              styles.submitBtn,
              { backgroundColor: pin.length >= 4 ? colors.primary : colors.divider },
            ]}
          >
            {loading ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <Text style={styles.submitText}>
                {mode === 'set_my_pin' ? i18n.t('staff_pin.enregistrer_mon_pin', { defaultValue: "Enregistrer mon PIN" }) : i18n.t('staff_pin.basculer_doperateur', { defaultValue: "Basculer d’opérateur" })}
              </Text>
            )}
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => {
              setMode((m) => (m === 'switch' ? 'set_my_pin' : 'switch'));
              setPin('');
              setError(null);
            }}
            style={styles.toggleModeBtn}
          >
            <Text style={{ color: colors.primary, fontSize: FontSize.xs, fontWeight: '700' }}>
              {mode === 'switch' ? i18n.t('staff_pin.definir_ou_modifier_mon_propre_code_pin', { defaultValue: "Définir ou modifier mon propre code PIN" }) : i18n.t('staff_pin.retour_au_changement_doperateur', { defaultValue: "Retour au changement d’opérateur" })}
            </Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.65)', justifyContent: 'flex-end' },
  sheet: { borderTopLeftRadius: 22, borderTopRightRadius: 22, borderWidth: 1, padding: Spacing.lg, gap: Spacing.md },
  header: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  title: { fontSize: FontSize.md, fontWeight: '800' },
  operatorsRow: { gap: 8, paddingVertical: 4 },
  opChip: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: BorderRadius.md, borderWidth: 1, alignItems: 'center' },
  dotsRow: { flexDirection: 'row', justifyContent: 'center', gap: 12, paddingVertical: 8 },
  dot: { width: 14, height: 14, borderRadius: 7, borderWidth: 2 },
  errorText: { textAlign: 'center', fontSize: FontSize.xs, fontWeight: '600' },
  keypad: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 10 },
  keyBtn: { width: '30%', paddingVertical: 14, borderRadius: BorderRadius.md, borderWidth: 1, alignItems: 'center' },
  keyText: { fontSize: 20, fontWeight: '700' },
  submitBtn: { borderRadius: BorderRadius.md, paddingVertical: 14, alignItems: 'center' },
  submitText: { color: '#fff', fontSize: FontSize.sm, fontWeight: '800' },
  toggleModeBtn: { alignItems: 'center', paddingVertical: 4 },
});
