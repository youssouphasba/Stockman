import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Linking, Share, Switch, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useTheme } from '../contexts/ThemeContext';
import { BorderRadius, FontSize, Spacing } from '../constants/theme';
import * as WebBrowser from 'expo-web-browser';
import { ecommerce } from '../services/api';
import AdsCampaignsCard from './AdsCampaignsCard';

type Props = {
  canEdit: boolean;
  onFeedback: (message: string, tone?: 'success' | 'error') => void;
};

function show(value: any, suffix = '') {
  return value === null || value === undefined ? 'Inconnu' : `${value}${suffix}`;
}

// Marketing & suivi du commerçant : ses pixels, son flux, ses paniers et sa
// conversion. Aucun pixel Stockman, aucune publicité facturée par Stockman.
export default function MarketingSettingsCard({ canEdit, onFeedback }: Props) {
  const { colors } = useTheme();
  const [report, setReport] = useState<any>(null);
  const [draft, setDraft] = useState<any>(null);
  const [days, setDays] = useState(30);
  const [busy, setBusy] = useState(false);
  const [assetDraft, setAssetDraft] = useState<Record<string, Record<string, string>>>({});
  const [showDetails, setShowDetails] = useState(false);

  const load = useCallback(async () => {
    try {
      const data = await ecommerce.getMarketingAnalytics(days);
      setReport(data);
      setDraft(JSON.parse(JSON.stringify(data.settings)));
    } catch (error: any) {
      onFeedback(error?.message || 'Marketing & suivi indisponible.', 'error');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [days]);

  useEffect(() => { void load(); }, [load]);

  if (!report || !draft) {
    return (
      <View style={{ padding: Spacing.md, alignItems: 'center' }}>
        <ActivityIndicator color={colors.primary} />
        <Text style={{ color: colors.textMuted, marginTop: Spacing.sm }}>Chargement du marketing et du suivi…</Text>
      </View>
    );
  }

  const patchChannel = (channel: string, patch: any) => setDraft((current: any) => ({
    ...current,
    channels: current.channels.map((item: any) => item.channel === channel ? { ...item, ...patch } : item),
  }));

  const act = async (run: () => Promise<any>, message: string) => {
    setBusy(true);
    try { await run(); onFeedback(message); await load(); }
    catch (error: any) { onFeedback(error?.message || 'Action impossible.', 'error'); }
    finally { setBusy(false); }
  };

  const save = () => act(async () => {
    const channels: Record<string, any> = {};
    draft.channels.forEach((item: any) => {
      if (item.channel === 'whatsapp') return;
      channels[item.channel] = {
        enabled: Boolean(item.enabled), id: item.id || null,
        target_countries: String(item.target_countries_text ?? (item.target_countries || []).join(','))
          .split(',').map((code: string) => code.trim().toUpperCase()).filter(Boolean),
      };
    });
    await ecommerce.updateMarketing({ channels, abandoned: draft.abandoned });
  }, 'Réglages marketing enregistrés.');

  const label = { color: colors.text, fontSize: FontSize.sm, fontWeight: '600' as const };
  const muted = { color: colors.textMuted, fontSize: FontSize.sm, lineHeight: 20 };
  const input = {
    borderWidth: 1, borderColor: colors.border, borderRadius: BorderRadius.md,
    padding: Spacing.sm, color: colors.text, backgroundColor: colors.card, marginTop: Spacing.xs,
  };
  const button = {
    minHeight: 44, borderRadius: BorderRadius.md, borderWidth: 1, borderColor: colors.border,
    alignItems: 'center' as const, justifyContent: 'center' as const, paddingHorizontal: Spacing.md,
  };

  return (
    <View style={{ gap: Spacing.md }}>
      <TouchableOpacity accessibilityRole="button" accessibilityState={{ expanded: showDetails }} onPress={() => setShowDetails(!showDetails)}>
        <Text style={{ color: colors.primary, fontWeight: '700' }}>{showDetails ? 'Masquer les détails' : 'En savoir plus'}</Text>
      </TouchableOpacity>
      {showDetails ? <>
        <Text style={muted}>{report.settings.priority_fr}</Text>
        <Text style={muted}>{report.settings.cost_fr}</Text>
        <Text style={muted}>Pixels chargés seulement après consentement du visiteur. Aucun script libre : seuls les identifiants de vos comptes.</Text>
      </> : null}

      <Text style={[label, { fontSize: FontSize.md }]}>Suivi de la boutique</Text>
      <View style={{ flexDirection: 'row', gap: Spacing.sm }}>
        {[7, 30, 90].map((value) => (
          <TouchableOpacity key={value} accessibilityRole="button" onPress={() => setDays(value)}
            style={[button, days === value && { backgroundColor: colors.primary, borderColor: colors.primary }]}>
            <Text style={{ color: days === value ? '#fff' : colors.text, fontWeight: '700' }}>{value} jours</Text>
          </TouchableOpacity>
        ))}
      </View>
      {report.data_quality?.note_fr ? <Text style={muted}>{report.data_quality.note_fr}</Text> : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm }}>
        {([
          ['Visites', show(report.funnel?.visits)],
          ['Fiches vues', show(report.funnel?.product_views)],
          ['Paniers', show(report.funnel?.add_to_cart)],
          ['Commandes reçues', show(report.funnel?.purchases)],
          ['Chiffre des commandes', show(report.sales?.revenue, ` ${report.currency || ''}`)],
          ['Panier moyen', show(report.sales?.average_order, ` ${report.currency || ''}`)],
          ['Conversion', show(report.sales?.conversion_rate, ' %')],
          ['Paniers abandonnés', `${report.abandoned?.open ?? 0} en attente`],
        ] as const).map(([title, value]) => (
          <View key={title} style={{ flexGrow: 1, flexBasis: '45%', borderWidth: 1, borderColor: colors.border, borderRadius: BorderRadius.md, padding: Spacing.md, gap: 2 }}>
            <Text style={{ color: colors.text, fontSize: FontSize.lg, fontWeight: '800' }}>{value}</Text>
            <Text style={muted}>{title}</Text>
          </View>
        ))}
      </View>
      {(report.top_products || []).length ? <Text style={label}>Produits les plus commandés</Text> : null}
      {(report.top_products || []).map((item: any) => (
        <Text key={item.product_id || item.name} style={muted}>{item.name} · {item.quantity} · {item.revenue} {report.currency || ''}</Text>
      ))}
      {(report.sources || []).map((item: any) => (
        <Text key={item.source} style={muted}>Provenance {item.source} · {item.orders} commande(s)</Text>
      ))}
      <Text style={muted}>Clients nouveaux : {show(report.customers?.new)} · récurrents : {show(report.customers?.recurring)} · paniers récupérés : {report.abandoned?.recovered ?? 0}</Text>

      <Text style={[label, { fontSize: FontSize.md }]}>Connecter vos comptes publicitaires</Text>
      <Text style={muted}>Votre compte, votre budget. Saisie manuelle possible plus bas.</Text>
      {(report.settings.connections || []).map((connection: any) => {
        const types = Array.from(new Set((connection.candidates || []).map((item: any) => item.type))) as string[];
        const chosen = assetDraft[connection.provider] || connection.selected || {};
        return (
          <View key={connection.provider} style={{ gap: Spacing.xs, borderWidth: 1, borderColor: colors.border, borderRadius: BorderRadius.md, padding: Spacing.md }}>
            <Text style={label}>{connection.label_fr}</Text>
            <Text style={muted}>
              {connection.status === 'connected' ? 'Connecté'
                : connection.status === 'needs_selection' ? 'Choix du compte à terminer'
                : connection.status === 'needs_reconnect' ? 'À reconnecter' : 'Non connecté'}
              {' · '}{connection.availability?.note_fr}
            </Text>
            {connection.blocked_reason_fr && connection.status === 'not_connected' ? (
              <Text style={muted}>{connection.blocked_reason_fr}</Text>
            ) : null}
            <TouchableOpacity accessibilityRole="button" disabled={!canEdit || busy || !connection.can_connect}
              style={[button, { backgroundColor: colors.primary, borderColor: colors.primary, opacity: !canEdit || busy || !connection.can_connect ? 0.5 : 1 }]}
              onPress={() => void act(async () => {
                const result = await ecommerce.startAdsConnection(connection.provider, 'mobile');
                await WebBrowser.openAuthSessionAsync(result.authorization_url, 'stockman://ads-connection');
              }, 'Connexion publicitaire terminée, choisissez vos comptes.')}>
              <Text style={{ color: '#fff', fontWeight: '800' }}>
                {connection.status === 'not_connected' ? 'Connecter en un clic' : 'Reconnecter'}
              </Text>
            </TouchableOpacity>
            {types.map((type) => (
              <View key={type} style={{ gap: Spacing.xs }}>
                <Text style={muted}>
                  {type === 'ad_account' ? 'Compte publicitaire'
                    : type === 'pixel' ? 'Pixel / dataset'
                    : type === 'catalog' ? 'Catalogue'
                    : type === 'business' ? 'Portefeuille business'
                    : type === 'ga4_property' ? 'Propriété GA4'
                    : type === 'ga4_account' ? 'Compte GA4'
                    : type === 'google_ads_account' ? 'Compte Google Ads'
                    : type === 'merchant_account' ? 'Compte Merchant Center' : type}
                </Text>
                {(connection.candidates || []).filter((item: any) => item.type === type).map((item: any) => (
                  <TouchableOpacity key={`${item.type}-${item.id}`} accessibilityRole="button" disabled={!canEdit}
                    style={[button, chosen[type] === item.id && { backgroundColor: colors.primary, borderColor: colors.primary }]}
                    onPress={() => setAssetDraft((current) => ({
                      ...current, [connection.provider]: { ...chosen, [type]: item.id },
                    }))}>
                    <Text style={{ color: chosen[type] === item.id ? '#fff' : colors.text, fontWeight: '700' }}>
                      {item.name} ({item.id})
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            ))}
            {types.length > 0 ? (
              <TouchableOpacity accessibilityRole="button" disabled={!canEdit || busy} style={button}
                onPress={() => void act(
                  () => ecommerce.selectAdsConnectionAssets(connection.provider, chosen),
                  'Compte publicitaire choisi pour votre boutique.')}>
                <Text style={{ color: colors.text, fontWeight: '800' }}>Utiliser ces comptes</Text>
              </TouchableOpacity>
            ) : null}
            {connection.status !== 'not_connected' ? (
              <TouchableOpacity accessibilityRole="button" disabled={!canEdit || busy} style={button}
                onPress={() => void act(
                  () => ecommerce.disconnectAdsConnection(connection.provider),
                  'Compte publicitaire déconnecté.')}>
                <Text style={{ color: colors.text, fontWeight: '700' }}>Déconnecter</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        );
      })}

      <AdsCampaignsCard canEdit={canEdit} onFeedback={onFeedback} />

      <Text style={[label, { fontSize: FontSize.md }]}>Vos pixels et canaux</Text>
      {draft.channels.map((item: any) => {
        const unavailable = item.availability?.status === 'unavailable' || !item.platform_enabled;
        return (
          <View key={item.channel} style={{ gap: Spacing.xs, borderWidth: 1, borderColor: colors.border, borderRadius: BorderRadius.md, padding: Spacing.md }}>
            <Text style={label}>{item.label_fr}</Text>
            <Text style={muted}>
              {!item.platform_enabled ? 'Coupé par Stockman. ' : ''}{item.availability?.note_fr}
            </Text>
            {item.channel !== 'whatsapp' && !unavailable && (
              <>
                <Text style={muted}>Identifiant de votre pixel</Text>
                <TextInput value={item.id || ''} editable={canEdit} autoCapitalize="none"
                  onChangeText={(value) => patchChannel(item.channel, { id: value })}
                  placeholder={item.channel === 'google' ? 'G-… ou AW-…' : 'Identifiant du compte'}
                  placeholderTextColor={colors.textMuted} style={input} />
                <Text style={muted}>Pays ciblés (codes, ex. SN, FR)</Text>
                <TextInput value={item.target_countries_text ?? (item.target_countries || []).join(', ')}
                  editable={canEdit} autoCapitalize="characters"
                  onChangeText={(value) => patchChannel(item.channel, { target_countries_text: value })}
                  placeholderTextColor={colors.textMuted} style={input} />
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                  <Text style={[muted, { flex: 1 }]}>Activer sur ma boutique (après consentement)</Text>
                  <Switch value={Boolean(item.enabled)} disabled={!canEdit}
                    onValueChange={(value) => patchChannel(item.channel, { enabled: value })} />
                </View>
              </>
            )}
            {item.feed_url ? (
              <TouchableOpacity accessibilityRole="button" style={button}
                onPress={() => { void Share.share({ message: item.feed_url }); }}>
                <Text style={{ color: colors.text, fontWeight: '700' }}>Partager le lien du flux catalogue</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        );
      })}
      <Text style={muted}>
        État du flux : {report.settings.feed?.status === 'ok' ? 'à jour'
          : report.settings.feed?.status === 'degraded' ? 'à corriger'
          : report.settings.feed?.status === 'error' ? 'en erreur' : 'jamais généré'}
      </Text>
      {(report.settings.feed?.issues || []).map((issue: string) => (
        <Text key={issue} style={muted}>{issue}</Text>
      ))}
      <TouchableOpacity accessibilityRole="button" disabled={!canEdit || busy} style={button}
        onPress={() => void act(() => ecommerce.regenerateMarketingFeed(), 'Flux régénéré : collez le nouveau lien dans le canal.')}>
        <Text style={{ color: colors.text, fontWeight: '700' }}>Régénérer le flux catalogue</Text>
      </TouchableOpacity>

      <Text style={[label, { fontSize: FontSize.md }]}>Relances de paniers abandonnés</Text>
      <Text style={muted}>Clients consentants seulement. Arrêt dès la commande, STOP respecté.</Text>
      {([
        ['enabled', 'Activer les relances consenties'],
        ['email', 'Par e-mail'],
        ['whatsapp', 'Par WhatsApp (depuis mon numéro)'],
      ] as const).map(([key, text]) => (
        <View key={key} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Text style={[muted, { flex: 1 }]}>{text}</Text>
          <Switch value={Boolean(draft.abandoned[key])} disabled={!canEdit}
            onValueChange={(value) => setDraft({ ...draft, abandoned: { ...draft.abandoned, [key]: value } })} />
        </View>
      ))}
      <Text style={muted}>Délai avant relance (heures)</Text>
      <TextInput value={String(draft.abandoned.delay_hours)} editable={canEdit} keyboardType="numeric"
        onChangeText={(value) => setDraft({ ...draft, abandoned: { ...draft.abandoned, delay_hours: Number(value) || 4 } })}
        style={input} />
      <Text style={muted}>Relances maximum par panier (1 à 3)</Text>
      <TextInput value={String(draft.abandoned.max_reminders)} editable={canEdit} keyboardType="numeric"
        onChangeText={(value) => setDraft({ ...draft, abandoned: { ...draft.abandoned, max_reminders: Number(value) || 2 } })}
        style={input} />
      <TouchableOpacity accessibilityRole="button" disabled={!canEdit || busy} style={button}
        onPress={() => void act(() => ecommerce.dispatchAbandonedCarts(), 'Relances dues traitées.')}>
        <Text style={{ color: colors.text, fontWeight: '700' }}>Envoyer les relances dues maintenant</Text>
      </TouchableOpacity>
      {(report.abandoned_carts || []).filter((cart: any) => cart.status === 'open').map((cart: any) => (
        <View key={cart.cart_id} style={{ gap: Spacing.xs, borderWidth: 1, borderColor: colors.border, borderRadius: BorderRadius.md, padding: Spacing.md }}>
          <Text style={label}>{cart.customer_name || 'Client'} · {cart.total_amount} {cart.currency}</Text>
          <Text style={muted}>{(cart.items || []).map((item: any) => `${item.product_name} x${item.quantity}`).join(', ')}</Text>
          <Text style={muted}>Relances envoyées : {cart.reminders_sent}</Text>
          {cart.whatsapp_link ? (
            <>
              <TouchableOpacity accessibilityRole="button" style={button}
                onPress={() => { void Linking.openURL(cart.whatsapp_link); }}>
                <Text style={{ color: colors.text, fontWeight: '700' }}>Relancer sur WhatsApp</Text>
              </TouchableOpacity>
              <TouchableOpacity accessibilityRole="button" disabled={!canEdit || busy} style={button}
                onPress={() => void act(() => ecommerce.markAbandonedWhatsappSent(cart.cart_id), 'Relance WhatsApp notée.')}>
                <Text style={{ color: colors.text, fontWeight: '700' }}>Marquer comme envoyée</Text>
              </TouchableOpacity>
            </>
          ) : null}
        </View>
      ))}

      {JSON.stringify(draft) !== JSON.stringify(report.settings) ? (
        <TouchableOpacity accessibilityRole="button" disabled={!canEdit || busy}
          style={[button, { backgroundColor: colors.primary, borderColor: colors.primary }]}
          onPress={() => void save()}>
          <Text style={{ color: '#fff', fontWeight: '800' }}>Enregistrer les modifications</Text>
        </TouchableOpacity>
      ) : <Text style={muted}>Aucune modification à enregistrer.</Text>}
    </View>
  );
}
