import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Linking, Share, Text, TouchableOpacity, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { useTranslation } from 'react-i18next';
import { useTheme } from '../contexts/ThemeContext';
import { BorderRadius, FontSize, Spacing } from '../constants/theme';
import { aiConnections } from '../services/api';

type Props = {
  canEdit: boolean;
  onFeedback: (message: string, tone?: 'success' | 'error') => void;
};

type ProviderId = 'claude' | 'chatgpt' | 'other';

const PROVIDER_URLS: Record<Exclude<ProviderId, 'other'>, string> = {
  claude: 'https://claude.ai/customize/connectors',
  chatgpt: 'https://chatgpt.com/plugins',
};

// Le client IA s'enregistre lui-même : on reconnaît Claude et ChatGPT à leur
// nom, tout le reste tombe dans « Autre IA ». Aucune adresse technique n'est
// montrée sur les cartes Claude et ChatGPT.
const providerOf = (connection: any): ProviderId => {
  const name = String(connection?.client_name || '').toLowerCase();
  if (/claude|anthropic/.test(name)) return 'claude';
  if (/chatgpt|openai/.test(name)) return 'chatgpt';
  return 'other';
};

const formatDate = (value?: string | null) => {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
};

// Connexions IA du commerçant : cartes simples Claude, ChatGPT et Autre IA,
// parcours guidé en 3 étapes, droits accordés, journal et déconnexion
// immédiate. L'adresse du connecteur n'apparaît que dans « Autre IA ».
// Aucun jeton n'est affiché sur le téléphone.
export default function AiConnectionsCard({ canEdit, onFeedback }: Props) {
  const { colors } = useTheme();
  const { t, i18n } = useTranslation();
  const [status, setStatus] = useState<any>(null);
  const [connections, setConnections] = useState<any[]>([]);
  const [activity, setActivity] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [revoking, setRevoking] = useState<string | null>(null);
  const [guide, setGuide] = useState<ProviderId | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [nextStatus, nextConnections, nextActivity] = await Promise.all([
        aiConnections.getStatus(),
        aiConnections.list(),
        aiConnections.activity(20),
      ]);
      setStatus(nextStatus);
      setConnections(nextConnections.connections || []);
      setActivity(nextActivity.activity || []);
    } catch (error: any) {
      onFeedback(error?.message || t('ai_connections.load_error', 'Connexions IA indisponibles pour le moment.'), 'error');
    } finally {
      setLoading(false);
    }
  }, [onFeedback, t]);

  useEffect(() => { void load(); }, [load]);

  const label = { color: colors.text, fontSize: FontSize.sm, fontWeight: '700' as const };
  const muted = { color: colors.textMuted, fontSize: FontSize.sm, lineHeight: 20 };
  const button = {
    minHeight: 44,
    borderRadius: BorderRadius.md,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    paddingHorizontal: Spacing.md,
  };

  if (loading && !status) {
    return (
      <View style={{ padding: Spacing.md, alignItems: 'center' }}>
        <ActivityIndicator color={colors.primary} />
        <Text style={{ color: colors.textMuted, marginTop: Spacing.sm }}>
          {t('ai_connections.loading', 'Chargement des connexions IA…')}
        </Text>
      </View>
    );
  }
  if (!status) {
    return (
      <TouchableOpacity accessibilityRole="button" style={button} onPress={() => void load()}>
        <Text style={label}>{t('ai_connections.retry', 'Réessayer')}</Text>
      </TouchableOpacity>
    );
  }

  const scopeLabel = (scope: string) => {
    const found = (status.scopes || []).find((item: any) => item.scope === scope);
    if (!found) return scope;
    return i18n.language?.startsWith('en') ? found.label_en : found.label_fr;
  };

  const disconnect = (connection: any) => {
    Alert.alert(
      t('ai_connections.disconnect_title', 'Déconnecter {{client}} ?', { client: connection.client_name }),
      t('ai_connections.revoke_message', '{{client}} ne pourra plus accéder à {{store}}. La révocation est immédiate.', {
        client: connection.client_name,
        store: connection.store_name || t('ai_connections.this_store', 'cette boutique'),
      }),
      [
        { text: t('common.cancel', 'Annuler'), style: 'cancel' },
        {
          text: t('ai_connections.disconnect', 'Déconnecter'),
          style: 'destructive',
          onPress: () => {
            setRevoking(connection.connection_id);
            aiConnections.revoke(connection.connection_id)
              .then(async () => {
                onFeedback(t('ai_connections.disconnected', 'Connexion IA déconnectée.'));
                await load();
              })
              .catch((error: any) => onFeedback(error?.message || t('ai_connections.revoke_error', 'Révocation impossible.'), 'error'))
              .finally(() => setRevoking(null));
          },
        },
      ],
    );
  };

  // Copie automatique de l'adresse Stockman, puis ouverture de la page du
  // fournisseur : le commerçant n'a plus qu'à coller. Ni Claude ni ChatGPT
  // ne permettent une installation en un clic depuis Stockman.
  const copyAndOpen = (provider: Exclude<ProviderId, 'other'>) => {
    Clipboard.setStringAsync(status.mcp_url)
      .then(() => {
        onFeedback(t('ai_connections.copied_open', 'Adresse Stockman copiée : collez-la dans la page qui s’ouvre.'));
        return Linking.openURL(PROVIDER_URLS[provider]);
      })
      .catch(() => onFeedback(t('ai_connections.copy_error', 'Copie impossible : sélectionnez l’adresse manuellement.'), 'error'));
  };

  const providers: { id: ProviderId; name: string; use: string }[] = [
    {
      id: 'claude',
      name: 'Claude',
      use: t('ai_connections.claude_use', 'Demandez à Claude de regarder vos produits, votre stock et vos ventes, et de préparer vos modifications.'),
    },
    {
      id: 'chatgpt',
      name: 'ChatGPT',
      use: t('ai_connections.chatgpt_use', 'Demandez à ChatGPT de regarder vos produits, votre stock et vos ventes, et de préparer vos modifications.'),
    },
    {
      id: 'other',
      name: t('ai_connections.other_name', 'Autre IA'),
      use: t('ai_connections.other_use', 'Pour un autre assistant IA, ou si la personne qui vous aide demande l’adresse technique.'),
    },
  ];

  const stepsFor = (provider: ProviderId): string[] => {
    if (provider === 'claude') {
      return [
        t('ai_connections.claude_step1', 'Utilisez le bouton ci-dessous : nous copions l’adresse Stockman et nous ouvrons Claude. Dans Claude, choisissez Ajouter, puis Connecteur personnalisé.'),
        t('ai_connections.claude_step2', 'Collez l’adresse, nommez le connecteur « Stockman », laissez les réglages détectés par Claude (si Claude demande comment il s’identifie, choisissez « Register automatically »), puis Ajouter et Connecter.'),
        t('ai_connections.claude_step3', 'Stockman s’ouvre : choisissez votre boutique et les droits accordés, puis autorisez. Revenez ensuite ici, la carte Claude passera à « Connecté ».'),
      ];
    }
    if (provider === 'chatgpt') {
      return [
        t('ai_connections.chatgpt_step1', 'Utilisez le bouton ci-dessous : nous copions l’adresse Stockman et nous ouvrons ChatGPT sur le web. Ouvrez Plugins, choisissez +, puis « Add custom MCP server ».'),
        t('ai_connections.chatgpt_step2', 'Nommez-le « Stockman », collez l’adresse dans « Server URL », laissez la connexion par compte Stockman (OAuth), acceptez l’avertissement de ChatGPT, puis « Create as a plugin ».'),
        t('ai_connections.chatgpt_step3', 'Stockman s’ouvre : choisissez votre boutique et les droits accordés, puis autorisez. Revenez ensuite ici, la carte ChatGPT passera à « Connecté ».'),
      ];
    }
    return [
      t('ai_connections.other_step', 'Donnez l’adresse ci-dessous à votre assistant IA. Il vous enverra sur Stockman pour choisir une boutique et les droits accordés.'),
    ];
  };

  const renderConnection = (connection: any) => (
    <View key={connection.connection_id} style={{ gap: Spacing.xs, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: Spacing.sm }}>
      <Text style={muted}>
        {connection.store_name || '—'}
        {' · '}{t('ai_connections.last_used', 'dernier appel : {{date}}', { date: formatDate(connection.last_used_at) })}
      </Text>
      <Text style={muted}>
        {t('ai_connections.permissions', 'Autorisations : {{list}}', {
          list: (connection.scopes || []).map(scopeLabel).join(' · ') || '—',
        })}
      </Text>
      <TouchableOpacity
        accessibilityRole="button"
        disabled={!canEdit || revoking === connection.connection_id}
        style={[button, { borderColor: colors.danger, opacity: !canEdit || revoking === connection.connection_id ? 0.5 : 1 }]}
        onPress={() => disconnect(connection)}
      >
        <Text style={{ color: colors.danger, fontWeight: '800' }}>{t('ai_connections.disconnect', 'Déconnecter')}</Text>
      </TouchableOpacity>
    </View>
  );

  const revoked = connections.filter((connection) => connection.status !== 'active');

  return (
    <View style={{ gap: Spacing.md }}>
      <Text style={muted}>
        {t('ai_connections.intro_cards', 'Connectez l’assistant IA que vous utilisez déjà. Il travaillera sur une seule boutique, avec les droits que vous choisissez. Aucun mot de passe ni clé de paiement ne lui est transmis, et vous pouvez le déconnecter à tout moment.')}
      </Text>
      {!status.enabled ? (
        <Text style={{ color: colors.warning, fontSize: FontSize.sm, lineHeight: 20 }}>
          {t('ai_connections.closed_note_cards', 'Les connexions IA ne sont pas encore ouvertes par Stockman : les boutons Connecter s’activeront après vérification en production.')}
        </Text>
      ) : null}

      {providers.map((provider) => {
        const active = connections.filter(
          (connection) => connection.status === 'active' && providerOf(connection) === provider.id,
        );
        const connected = active.length > 0;
        const open = guide === provider.id;
        return (
          <View
            key={provider.id}
            style={{ gap: Spacing.sm, borderWidth: 1, borderColor: colors.border, borderRadius: BorderRadius.md, padding: Spacing.md }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: Spacing.sm }}>
              <Text style={[label, { fontSize: FontSize.md }]}>{provider.name}</Text>
              <Text style={{ color: connected ? colors.success : colors.textMuted, fontSize: FontSize.sm, fontWeight: '800' }}>
                {connected
                  ? t('ai_connections.connected', 'Connecté')
                  : t('ai_connections.not_connected', 'Non connecté')}
              </Text>
            </View>
            <Text style={muted}>{provider.use}</Text>
            {active.map(renderConnection)}

            <TouchableOpacity
              accessibilityRole="button"
              disabled={!status.enabled || !canEdit}
              style={[button, {
                backgroundColor: connected ? 'transparent' : colors.primary,
                borderColor: connected ? colors.border : colors.primary,
                opacity: !status.enabled || !canEdit ? 0.5 : 1,
              }]}
              onPress={() => setGuide(open ? null : provider.id)}
            >
              <Text style={{ color: connected ? colors.text : '#fff', fontWeight: '800' }}>
                {connected
                  ? t('ai_connections.connect_another', 'Connecter une autre boutique')
                  : t('ai_connections.connect', 'Connecter')}
              </Text>
            </TouchableOpacity>

            {open ? (
              <View style={{ gap: Spacing.sm }}>
                {stepsFor(provider.id).map((step, index) => (
                  <Text key={index} style={muted}>{index + 1}. {step}</Text>
                ))}
                {provider.id === 'claude' ? (
                  <Text style={muted}>
                    {t('ai_connections.claude_note', 'Compte Claude gratuit : un seul connecteur personnalisé. Compte Team ou Enterprise : un responsable de l’organisation doit d’abord ajouter Stockman, vous pourrez ensuite vous connecter.')}
                  </Text>
                ) : null}
                {provider.id === 'chatgpt' ? (
                  <Text style={muted}>
                    {t('ai_connections.chatgpt_note', 'ChatGPT n’accepte cette connexion que sur le web, pas dans son application mobile. Selon votre compte ChatGPT, elle peut être limitée à la lecture (Pro) ou réservée aux administrateurs (Business, Enterprise) ; si « Add custom MCP server » n’apparaît pas, votre compte ne la permet pas.')}
                  </Text>
                ) : null}
                {provider.id !== 'other' ? (
                  <TouchableOpacity
                    accessibilityRole="button"
                    style={[button, { backgroundColor: colors.primary, borderColor: colors.primary }]}
                    onPress={() => copyAndOpen(provider.id as Exclude<ProviderId, 'other'>)}
                  >
                    <Text style={{ color: '#fff', fontWeight: '800' }}>
                      {provider.id === 'claude'
                        ? t('ai_connections.guide_open_claude', 'Copier l’adresse et ouvrir Claude')
                        : t('ai_connections.guide_open_chatgpt', 'Copier l’adresse et ouvrir ChatGPT')}
                    </Text>
                  </TouchableOpacity>
                ) : (
                  <View style={{ gap: Spacing.sm }}>
                    <Text style={label}>{t('ai_connections.advanced_address', 'Adresse du connecteur (utilisateurs avancés)')}</Text>
                    <Text selectable style={{ color: colors.primary, fontSize: FontSize.sm, fontWeight: '700' }}>{status.mcp_url}</Text>
                    <Text style={muted}>
                      {t('ai_connections.api_note', 'API équivalente pour les assistants qui ne parlent pas MCP : GET /api/ai-connector/tools et POST /api/ai-connector/tools/{outil}, avec le même compte Stockman autorisé.')}
                    </Text>
                    <View style={{ flexDirection: 'row', gap: Spacing.sm }}>
                      <TouchableOpacity
                        accessibilityRole="button"
                        style={[button, { flex: 1, backgroundColor: colors.primary, borderColor: colors.primary }]}
                        onPress={() => {
                          Clipboard.setStringAsync(status.mcp_url)
                            .then(() => onFeedback(t('ai_connections.copied', 'Adresse du connecteur copiée.')))
                            .catch(() => onFeedback(t('ai_connections.copy_error', 'Copie impossible : sélectionnez l’adresse manuellement.'), 'error'));
                        }}
                      >
                        <Text style={{ color: '#fff', fontWeight: '800' }}>{t('ai_connections.copy', 'Copier')}</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        accessibilityRole="button"
                        style={[button, { flex: 1 }]}
                        onPress={() => void Share.share({ message: status.mcp_url })}
                      >
                        <Text style={label}>{t('ai_connections.share', 'Partager')}</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                )}
                <TouchableOpacity accessibilityRole="button" style={button} onPress={() => void load()}>
                  <Text style={label}>{t('ai_connections.refresh_after', 'J’ai terminé, vérifier la connexion')}</Text>
                </TouchableOpacity>
              </View>
            ) : null}
          </View>
        );
      })}

      {revoked.length > 0 ? (
        <View style={{ gap: Spacing.xs }}>
          <Text style={[label, { fontSize: FontSize.md }]}>{t('ai_connections.revoked_list', 'Connexions déconnectées')}</Text>
          {revoked.map((connection) => (
            <Text key={connection.connection_id} style={muted}>
              {connection.client_name} · {connection.store_name || '—'} · {t('ai_connections.revoked_status', 'révoquée')}
            </Text>
          ))}
        </View>
      ) : null}

      <Text style={[label, { fontSize: FontSize.md }]}>{t('ai_connections.activity', 'Derniers appels')}</Text>
      {activity.length === 0 ? (
        <Text style={muted}>{t('ai_connections.no_activity', 'Aucun appel pour le moment.')}</Text>
      ) : activity.map((item) => (
        <Text key={item.call_id} style={muted}>
          {item.client_name} · {item.tool} · {item.status === 'success'
            ? t('ai_connections.success', 'réussi')
            : item.status === 'denied'
              ? t('ai_connections.denied', 'refusé')
              : t('ai_connections.failed', 'échoué')}
          {' · '}{formatDate(item.created_at)}
        </Text>
      ))}
    </View>
  );
}
