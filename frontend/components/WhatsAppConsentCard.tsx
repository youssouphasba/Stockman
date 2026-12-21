import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Switch, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { useTheme } from '../contexts/ThemeContext';
import { FontSize, Spacing } from '../constants/theme';
import { whatsappConsent } from '../services/api';

// Consentement WhatsApp du commerçant, hors inscription : désactivé par
// défaut, activé seulement par ce geste explicite dans Réglages → Support.
// Aucun message d'activation ne part sans ce consentement.
export default function WhatsAppConsentCard() {
  const { colors } = useTheme();
  const { t } = useTranslation();
  const [accepted, setAccepted] = useState(false);
  const [phone, setPhone] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await whatsappConsent.get();
      setAccepted(Boolean(data.consent?.accepted && !data.consent?.opted_out_at));
      setPhone(data.consent?.phone || data.phone || null);
    } catch (err: any) {
      setError(err?.message || t('settings.whatsapp_consent_load_error', 'État WhatsApp indisponible pour le moment.'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => { void load(); }, [load]);

  const toggle = async (next: boolean) => {
    setSaving(true);
    setError('');
    try {
      const data = await whatsappConsent.update(next, 'mobile_settings_support');
      setAccepted(Boolean(data.consent?.accepted && !data.consent?.opted_out_at));
      setPhone(data.consent?.phone || phone);
    } catch (err: any) {
      setError(err?.message || t('settings.whatsapp_consent_save_error', 'Modification impossible pour le moment.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 }}>
      <View style={{ width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: '#25D366' }}>
        <Ionicons name="logo-whatsapp" size={20} color="#fff" />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={{ color: colors.text, fontSize: FontSize.sm, fontWeight: '700' }}>
          {t('settings.whatsapp_consent_title', 'Messages WhatsApp Stockman')}
        </Text>
        <Text style={{ color: colors.textMuted, fontSize: FontSize.sm, lineHeight: 20, marginTop: 2 }}>
          {t('settings.whatsapp_consent_desc', "Recevoir sur WhatsApp les messages de Stockman Pro liés à mon compte et à l'aide au démarrage. Je peux répondre STOP à tout moment.")}
        </Text>
        {phone ? (
          <Text style={{ color: colors.textMuted, fontSize: FontSize.sm, marginTop: 2 }}>{phone}</Text>
        ) : null}
        {error ? (
          <TouchableOpacity accessibilityRole="button" onPress={() => void load()} style={{ marginTop: Spacing.xs }}>
            <Text style={{ color: colors.danger, fontSize: FontSize.sm }}>{error} {t('common.retry', 'Réessayer')}</Text>
          </TouchableOpacity>
        ) : null}
      </View>
      {loading ? (
        <ActivityIndicator color={colors.primary} />
      ) : (
        <Switch
          value={accepted}
          onValueChange={(next) => void toggle(next)}
          disabled={saving}
          accessibilityLabel={t('settings.whatsapp_consent_title', 'Messages WhatsApp Stockman')}
        />
      )}
    </View>
  );
}
