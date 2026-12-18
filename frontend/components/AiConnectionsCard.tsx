import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Share, Text, TouchableOpacity, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { useTranslation } from 'react-i18next';
import { useTheme } from '../contexts/ThemeContext';
import { BorderRadius, FontSize, Spacing } from '../constants/theme';
import { aiConnections } from '../services/api';

type Props = {
  canEdit: boolean;
  onFeedback: (message: string, tone?: 'success' | 'error') => void;
};

const formatDate = (value?: string | null) => {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
};

// Connexions IA du commerçant : adresse MCP, droits accordés, journal et
// révocation immédiate. Aucun jeton n'est affiché sur le téléphone.
export default function AiConnectionsCard({ canEdit, onFeedback }: Props) {
  const { colors } = useTheme();
  const { t, i18n } = useTranslation();
  const [status, setStatus] = useState<any>(null);
  const [connections, setConnections] = useState<any[]>([]);
  const [activity, setActivity] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [revoking, setRevoking] = useState<string | null>(null);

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

  const revoke = (connection: any) => {
    Alert.alert(
      t('ai_connections.revoke_title', 'Révoquer cette connexion IA ?'),
      t('ai_connections.revoke_message', '{{client}} ne pourra plus accéder à {{store}}. La révocation est immédiate.', {
        client: connection.client_name,
        store: connection.store_name || t('ai_connections.this_store', 'cette boutique'),
      }),
      [
        { text: t('common.cancel', 'Annuler'), style: 'cancel' },
        {
          text: t('ai_connections.revoke', 'Révoquer'),
          style: 'destructive',
          onPress: () => {
            setRevoking(connection.connection_id);
            aiConnections.revoke(connection.connection_id)
              .then(async () => {
                onFeedback(t('ai_connections.revoked', 'Connexion IA révoquée.'));
                await load();
              })
              .catch((error: any) => onFeedback(error?.message || t('ai_connections.revoke_error', 'Révocation impossible.'), 'error'))
              .finally(() => setRevoking(null));
          },
        },
      ],
    );
  };

  return (
    <View style={{ gap: Spacing.md }}>
      <Text style={label}>
        {status.enabled
          ? t('ai_connections.open', 'Connecteur ouvert par Stockman')
          : t('ai_connections.closed', 'Connecteur pas encore ouvert par Stockman')}
      </Text>
      <Text style={muted}>
        {t('ai_connections.intro', 'Donnez cette adresse à votre client IA, par exemple Claude. Il vous demandera de choisir une boutique et les droits accordés. Aucun mot de passe ni clé de paiement ne lui est transmis.')}
      </Text>
      <Text selectable style={{ color: colors.primary, fontSize: FontSize.sm, fontWeight: '700' }}>{status.mcp_url}</Text>
      <View style={{ flexDirection: 'row', gap: Spacing.sm }}>
        <TouchableOpacity
          accessibilityRole="button"
          disabled={!status.enabled}
          style={[button, { flex: 1, backgroundColor: colors.primary, borderColor: colors.primary, opacity: status.enabled ? 1 : 0.5 }]}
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
          disabled={!status.enabled}
          style={[button, { flex: 1, opacity: status.enabled ? 1 : 0.5 }]}
          onPress={() => void Share.share({ message: status.mcp_url })}
        >
          <Text style={label}>{t('ai_connections.share', 'Partager')}</Text>
        </TouchableOpacity>
      </View>
      {!status.enabled ? (
        <Text style={{ color: colors.warning, fontSize: FontSize.sm, lineHeight: 20 }}>
          {t('ai_connections.closed_note', 'L’adresse est prête, mais aucun client IA ne peut encore se connecter. Stockman l’ouvrira après vérification en production.')}
        </Text>
      ) : null}

      <Text style={[label, { fontSize: FontSize.md }]}>{t('ai_connections.connections', 'Connexions accordées')}</Text>
      {connections.length === 0 ? (
        <Text style={muted}>{t('ai_connections.none', 'Aucun client IA n’est connecté à votre boutique.')}</Text>
      ) : connections.map((connection) => (
        <View key={connection.connection_id} style={{ gap: Spacing.xs, borderWidth: 1, borderColor: colors.border, borderRadius: BorderRadius.md, padding: Spacing.md }}>
          <Text style={label}>{connection.client_name}</Text>
          <Text style={muted}>
            {connection.store_name || '—'} · {connection.status === 'active'
              ? t('ai_connections.active', 'active')
              : t('ai_connections.revoked_status', 'révoquée')}
            {' · '}{t('ai_connections.last_used', 'dernier appel : {{date}}', { date: formatDate(connection.last_used_at) })}
          </Text>
          <Text style={muted}>{(connection.scopes || []).map(scopeLabel).join(' · ')}</Text>
          {connection.status === 'active' ? (
            <TouchableOpacity
              accessibilityRole="button"
              disabled={!canEdit || revoking === connection.connection_id}
              style={[button, { borderColor: colors.danger, opacity: !canEdit || revoking === connection.connection_id ? 0.5 : 1 }]}
              onPress={() => revoke(connection)}
            >
              <Text style={{ color: colors.danger, fontWeight: '800' }}>{t('ai_connections.revoke', 'Révoquer')}</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      ))}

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
