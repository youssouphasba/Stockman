import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../contexts/ThemeContext';
import { BorderRadius, FontSize, Spacing } from '../constants/theme';
import { isWaveConnected, wave as waveApi, type WaveStatus } from '../services/api';
import i18n from '../services/i18n';

type Props = {
  canEdit: boolean;
  styles: Record<string, any>;
  /** Prévient la carte paiement : Wave est proposé dès que la connexion est active. */
  onStatusChange?: (connected: boolean) => void;
};

// Connexion Wave Business du commerçant (QR dynamique en caisse et en boutique).
// La clé API et le secret webhook sont saisis une fois, envoyés au serveur, puis
// effacés de l'écran : ils ne sont jamais réaffichés, seul l'état « configuré »
// est visible. L'argent va directement sur le compte Wave du commerçant.
export default function WaveConnectionCard({ canEdit, styles, onStatusChange }: Props) {
  const { colors } = useTheme();
  const [status, setStatus] = useState<WaveStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [busy, setBusy] = useState<'connect' | 'disconnect' | null>(null);
  const [apiKey, setApiKey] = useState('');
  const [webhookSecret, setWebhookSecret] = useState('');
  const [expanded, setExpanded] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: 'success' | 'error'; message: string } | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  const applyStatus = useCallback((next: WaveStatus | null) => {
    if (!mountedRef.current) return;
    setStatus(next);
    onStatusChange?.(isWaveConnected(next));
  }, [onStatusChange]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const next = await waveApi.status();
      if (!mountedRef.current) return;
      setLoadError(false);
      applyStatus(next);
    } catch {
      if (!mountedRef.current) return;
      setLoadError(true);
      applyStatus(null);
    } finally {
      if (mountedRef.current) setLoading(false);
    }
  }, [applyStatus]);

  useEffect(() => { void load(); }, [load]);

  const connected = isWaveConnected(status);
  useEffect(() => {
    if (connected) setExpanded(true);
  }, [connected]);
  const canSubmit = canEdit && !busy && apiKey.trim().length > 0 && webhookSecret.trim().length > 0;

  async function connect() {
    if (!canSubmit) return;
    setBusy('connect');
    setFeedback(null);
    try {
      const next = await waveApi.updateConnection({
        api_key: apiKey.trim(),
        webhook_secret: webhookSecret.trim(),
      });
      // Les secrets ne restent jamais dans l'écran après l'enregistrement.
      setApiKey('');
      setWebhookSecret('');
      applyStatus(next);
      setFeedback({
        tone: 'success',
        message: i18n.t('wave_connection.wave_est_connecte_vos_clients_paient_par_qr_code_ou_lien', { defaultValue: "Wave est connecté : vos clients paient par QR code ou lien, montant déjà rempli, en caisse et sur votre boutique." }),
      });
    } catch (error: any) {
      setFeedback({ tone: 'error', message: error?.message || i18n.t('wave_connection.connexion_wave_impossible_verifiez_la_cle_api_et_le_secr', { defaultValue: "Connexion Wave impossible. Vérifiez la clé API et le secret webhook, puis réessayez." }) });
    } finally {
      if (mountedRef.current) setBusy(null);
    }
  }

  function confirmDisconnect() {
    Alert.alert(
      i18n.t('wave_connection.deconnecter_wave', { defaultValue: "Déconnecter Wave ?" }),
      i18n.t('wave_connection.le_qr_code_dynamique_wave_ne_sera_plus_propose_en_caisse', { defaultValue: "Le QR code dynamique Wave ne sera plus proposé en caisse ni sur votre boutique. Votre numéro Wave reste affiché si vous l’avez renseigné." }),
      [
        { text: i18n.t('common.cancel', { defaultValue: "Annuler" }), style: 'cancel' },
        {
          text: i18n.t('ai_connections.disconnect', { defaultValue: "Déconnecter" }),
          style: 'destructive',
          onPress: async () => {
            setBusy('disconnect');
            setFeedback(null);
            try {
              const next = await waveApi.disconnect();
              setApiKey('');
              setWebhookSecret('');
              applyStatus(next);
              setFeedback({ tone: 'success', message: i18n.t('wave_connection.wave_est_deconnecte', { defaultValue: "Wave est déconnecté." }) });
            } catch (error: any) {
              setFeedback({ tone: 'error', message: error?.message || i18n.t('wave_connection.deconnexion_wave_impossible_pour_le_moment', { defaultValue: "Déconnexion Wave impossible pour le moment." }) });
            } finally {
              if (mountedRef.current) setBusy(null);
            }
          },
        },
      ],
    );
  }

  const hint = (text: string) => (
    <Text style={{ color: colors.textMuted, fontSize: FontSize.xs, lineHeight: 18 }}>{text}</Text>
  );
  const step = (number: string, title: string, description: string) => (
    <View style={{ flexDirection: 'row', gap: Spacing.sm }}>
      <View style={{ width: 22, height: 22, borderRadius: 11, backgroundColor: '#1DC3FF', alignItems: 'center', justifyContent: 'center' }}>
        <Text style={{ color: '#06202E', fontSize: FontSize.xs, fontWeight: '800' }}>{number}</Text>
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={[styles.settingLabel, { fontWeight: '700' }]}>{title}</Text>
        {hint(description)}
      </View>
    </View>
  );
  const secretField = (
    label: string,
    value: string,
    onChange: (value: string) => void,
    placeholder: string,
    configured: boolean | undefined,
  ) => (
    <View style={{ gap: 4 }}>
      <Text style={[styles.settingLabel, { fontWeight: '600' }]}>{label}</Text>
      <TextInput
        style={styles.input}
        value={value}
        onChangeText={onChange}
        placeholder={configured ? i18n.t('wave_connection.deja_enregistre_collez_en_un_nouveau_pour_le_remplacer', { defaultValue: "Déjà enregistré — collez-en un nouveau pour le remplacer" }) : placeholder}
        placeholderTextColor={colors.textMuted}
        secureTextEntry
        autoCapitalize="none"
        autoCorrect={false}
        editable={canEdit && !busy}
        accessibilityLabel={label}
      />
    </View>
  );

  return (
    <View style={{ borderTopWidth: 1, borderTopColor: colors.divider, paddingTop: Spacing.md, gap: Spacing.sm }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: Spacing.sm }}>
        <Text style={[styles.settingLabel, { fontWeight: '700', flex: 1 }]}>
          {i18n.t('wave_connection.qr_dynamique_wave_caisse_et_boutique', { defaultValue: "QR dynamique Wave Business (optionnel — automatique)" })}
        </Text>
        {loading ? (
          <ActivityIndicator size="small" color={colors.primary} />
        ) : (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            <Ionicons name={connected ? 'checkmark-circle' : 'ellipse-outline'} size={16} color={connected ? colors.success : colors.textMuted} />
            <Text style={{ color: connected ? colors.success : colors.textMuted, fontSize: FontSize.xs, fontWeight: '600' }}>
              {connected ? i18n.t('ai_connections.connected', { defaultValue: "Connecté" }) : "Option avancée"}
            </Text>
          </View>
        )}
      </View>
      {hint(connected
        ? "Vos clients paient par QR code ou lien avec montant déjà rempli et validation automatique."
        : "Votre numéro Wave ci-dessus suffit pour encaisser. Ouvrez cette option uniquement si vous avez un compte Wave Business API.")}

      <TouchableOpacity
        onPress={() => setExpanded((prev) => !prev)}
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        style={{
          minHeight: 40,
          borderRadius: BorderRadius.md,
          borderWidth: 1,
          borderColor: colors.divider,
          paddingHorizontal: Spacing.md,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 6,
          alignSelf: 'flex-start',
        }}
      >
        <Ionicons name={expanded ? 'chevron-up' : 'chevron-down'} size={16} color={colors.text} />
        <Text style={{ color: colors.text, fontWeight: '700', fontSize: FontSize.xs }}>
          {expanded ? 'Masquer' : 'Configurer avec Wave Business API'}
        </Text>
      </TouchableOpacity>

      {expanded ? (
        loadError && !loading ? (
          <View style={{ gap: Spacing.sm }}>
            {hint(i18n.t('wave_connection.letat_de_la_connexion_wave_na_pas_pu_etre_charge_reessay', { defaultValue: "L’état de la connexion Wave n’a pas pu être chargé. Réessayez dans un instant." }))}
            <TouchableOpacity
              onPress={() => void load()}
              accessibilityRole="button"
              style={{ minHeight: 44, borderRadius: BorderRadius.md, borderWidth: 1, borderColor: colors.divider, alignItems: 'center', justifyContent: 'center' }}
            >
              <Text style={{ color: colors.primary, fontWeight: '700', fontSize: FontSize.sm }}>{i18n.t('common.retry', { defaultValue: "Réessayer" }) }</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <>
            {hint(i18n.t('wave_connection.connectez_votre_compte_wave_business_le_client_scanne_un', { defaultValue: "Connectez votre compte Wave Business : le client scanne un QR code ou ouvre un lien avec le montant déjà rempli, et la vente se valide toute seule dès le paiement confirmé. L’argent arrive directement sur votre compte Wave." }))}
            {step('1', i18n.t('wave_connection.recuperez_votre_cle_api_wave_business', { defaultValue: "Récupérez votre clé API Wave Business" }), i18n.t('wave_connection.dans_votre_espace_wave_business_section_api_developpeur', { defaultValue: "Dans votre espace Wave Business, section API / développeur, créez ou copiez la clé API de votre compte marchand." }))}
            {step('2', i18n.t('wave_connection.creez_le_webhook_de_paiement', { defaultValue: "Créez le webhook de paiement" }), status?.webhook_url
              ? i18n.t('wave_connection.toujours_dans_wave_business_creez_un_webhook_de_notifica', { defaultValue: "Toujours dans Wave Business, créez un webhook de notification de paiement avec l’adresse ci-dessous, puis copiez son secret de signature." })
              : i18n.t('wave_connection.toujours_dans_wave_business_creez_un_webhook_de_notifica_2', { defaultValue: "Toujours dans Wave Business, créez un webhook de notification de paiement, puis copiez son secret de signature : il permet à Stockman de confirmer chaque paiement automatiquement." }))}
            {status?.webhook_url ? (
              <Text selectable style={{ color: colors.text, fontSize: FontSize.xs, fontWeight: '600', lineHeight: 18 }}>
                {status.webhook_url}
              </Text>
            ) : null}
            {step('3', i18n.t('wave_connection.collez_les_deux_secrets_ici', { defaultValue: "Collez les deux secrets ici" }), i18n.t('wave_connection.ils_sont_enregistres_cote_serveur_et_ne_seront_plus_jama', { defaultValue: "Ils sont enregistrés côté serveur et ne seront plus jamais affichés. Pour les changer, collez simplement les nouveaux." }))}

            {secretField(i18n.t('wave_connection.cle_api_wave_business', { defaultValue: "Clé API Wave Business" }), apiKey, setApiKey, i18n.t('wave_connection.collez_votre_cle_api_wave', { defaultValue: "Collez votre clé API Wave" }), status?.api_key_configured)}
            {secretField(i18n.t('wave_connection.secret_webhook_wave', { defaultValue: "Secret webhook Wave" }), webhookSecret, setWebhookSecret, i18n.t('wave_connection.collez_le_secret_de_signature_du_webhook', { defaultValue: "Collez le secret de signature du webhook" }), status?.webhook_secret_configured)}

            {feedback ? (
              <Text style={{ color: feedback.tone === 'success' ? colors.success : colors.danger, fontSize: FontSize.xs, lineHeight: 18, fontWeight: '600' }}>
                {feedback.message}
              </Text>
            ) : null}

            <TouchableOpacity
              onPress={() => void connect()}
              disabled={!canSubmit}
              accessibilityRole="button"
              style={{
                minHeight: 48,
                borderRadius: BorderRadius.md,
                backgroundColor: '#1DC3FF',
                alignItems: 'center',
                justifyContent: 'center',
                flexDirection: 'row',
                gap: Spacing.sm,
                opacity: canSubmit ? 1 : 0.5,
              }}
            >
              {busy === 'connect' ? <ActivityIndicator size="small" color="#06202E" /> : <Ionicons name="qr-code-outline" size={18} color="#06202E" />}
              <Text style={{ color: '#06202E', fontWeight: '800', fontSize: FontSize.sm }}>
                {connected ? i18n.t('wave_connection.remplacer_la_connexion_wave', { defaultValue: "Remplacer la connexion Wave" }) : i18n.t('wave_connection.connecter_wave', { defaultValue: "Connecter Wave" })}
              </Text>
            </TouchableOpacity>

            {connected ? (
              <TouchableOpacity
                onPress={confirmDisconnect}
                disabled={!canEdit || Boolean(busy)}
                accessibilityRole="button"
                style={{ minHeight: 44, alignItems: 'center', justifyContent: 'center', opacity: canEdit && !busy ? 1 : 0.5 }}
              >
                <Text style={{ color: colors.danger, fontWeight: '700', fontSize: FontSize.sm }}>
                  {busy === 'disconnect' ? i18n.t('wave_connection.deconnexion', { defaultValue: "Déconnexion…" }) : i18n.t('wave_connection.deconnecter_wave_2', { defaultValue: "Déconnecter Wave" })}
                </Text>
              </TouchableOpacity>
            ) : null}
          </>
        )
      ) : null}
    </View>
  );
}
