import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Linking, Share, Switch, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useTheme } from '../contexts/ThemeContext';
import { BorderRadius, FontSize, Spacing } from '../constants/theme';
import * as WebBrowser from 'expo-web-browser';
import { useRouter } from 'expo-router';
import { ecommerce } from '../services/api';
import AdsCampaignsCard from './AdsCampaignsCard';

type Props = {
  canEdit: boolean;
  onFeedback: (message: string, tone?: 'success' | 'error') => void;
};

// Une phrase d'usage par canal, rien de plus sur la carte fermée.
const CHANNEL_USE: Record<string, string> = {
  meta: 'Publicités Facebook et Instagram vers votre boutique.',
  google: 'Publicités Google et mesure de vos visites.',
  tiktok: 'Publicités TikTok vers votre boutique.',
  snap: 'Publicités Snapchat vers votre boutique.',
  whatsapp: 'Vendre et relancer depuis votre numéro WhatsApp.',
};
// Même validation que le serveur : un pseudo n'est jamais un pixel.
export const validPixelId = (channel: string, value: any) => {
  const text = String(value || '').trim();
  if (!text) return false;
  if (channel === 'google') return /^G-[A-Z0-9]{4,20}$/i.test(text) || /^AW-\d{6,15}$/i.test(text);
  if (channel === 'meta') return /^\d{5,25}$/.test(text);
  if (channel === 'tiktok') return /^[A-Za-z0-9]{10,40}$/.test(text);
  if (channel === 'snap') return /^[A-Za-z0-9][A-Za-z0-9-]{7,63}$/.test(text);
  return false;
};
const TARGET_COUNTRIES = [{ code: 'SN', label: 'Sénégal' }, { code: 'FR', label: 'France' }];
const ASSET_LABELS: Record<string, string> = {
  ad_account: 'Compte publicitaire', pixel: 'Pixel', catalog: 'Catalogue',
  business: 'Portefeuille business', ga4_property: 'Propriété GA4',
  ga4_account: 'Compte GA4', google_ads_account: 'Compte Google Ads',
  merchant_account: 'Compte Merchant Center',
};

// Marketing : un choix de canaux, comme les connecteurs. Chaque carte dit
// l'état et propose un seul geste ; la technique vit dans « Réglages avancés ».
// Aucun pixel Stockman, aucune publicité facturée par Stockman.
export default function MarketingSettingsCard({ canEdit, onFeedback }: Props) {
  const { colors } = useTheme();
  const router = useRouter();
  const [report, setReport] = useState<any>(null);
  const [draft, setDraft] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [assetDraft, setAssetDraft] = useState<Record<string, Record<string, string>>>({});
  const [openChannel, setOpenChannel] = useState<string | null>(null);
  const [advanced, setAdvanced] = useState<string | null>(null);
  const [openSection, setOpenSection] = useState<string | null>(null);
  const [loadError, setLoadError] = useState(false);
  const savedDraftRef = useRef('');

  const load = useCallback(async () => {
    try {
      const data = await ecommerce.getMarketingAnalytics(30);
      setReport(data);
      setLoadError(false);
      // Ne jamais écraser une saisie non enregistrée lors d'un rechargement.
      setDraft((current: any) => {
        if (!current || JSON.stringify(current) === savedDraftRef.current) {
          savedDraftRef.current = JSON.stringify(data.settings);
          return JSON.parse(JSON.stringify(data.settings));
        }
        return current;
      });
    } catch (error: any) {
      setLoadError(true);
      onFeedback(error?.message || 'Marketing indisponible.', 'error');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => { void load(); }, [load]);

  const label = { color: colors.text, fontSize: FontSize.md, fontWeight: '700' as const };
  const muted = { color: colors.textMuted, fontSize: FontSize.sm, lineHeight: 20 };
  const input = {
    borderWidth: 1, borderColor: colors.border, borderRadius: BorderRadius.md,
    padding: Spacing.sm, color: colors.text, backgroundColor: colors.card, marginTop: Spacing.xs,
  };
  const button = {
    minHeight: 48, borderRadius: BorderRadius.md, borderWidth: 1, borderColor: colors.border,
    alignItems: 'center' as const, justifyContent: 'center' as const, paddingHorizontal: Spacing.md,
  };
  const primary = [button, { backgroundColor: colors.primary, borderColor: colors.primary }];

  if (!report || !draft) {
    return (
      <View style={{ padding: Spacing.md, alignItems: 'center', gap: Spacing.sm }}>
        {loadError ? <>
          <Text style={muted}>Marketing indisponible.</Text>
          <TouchableOpacity accessibilityRole="button" onPress={() => void load()} style={{ minHeight: 48, justifyContent: 'center' }}>
            <Text style={{ color: colors.primary, fontWeight: '800' }}>Réessayer</Text>
          </TouchableOpacity>
        </> : <>
          <ActivityIndicator color={colors.primary} />
          <Text style={muted}>Chargement…</Text>
        </>}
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

  const save = () => {
    const invalid = draft.channels.find((item: any) => item.channel !== 'whatsapp' && item.id && !validPixelId(item.channel, item.id));
    if (invalid) { onFeedback(`Code ${invalid.label_fr} invalide : ${invalid.manual_guide?.format_fr || 'vérifiez le code, ce n’est pas un pseudo.'}`, 'error'); return; }
    void act(async () => {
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
  };

  const connections = report.settings.connections || [];
  const openCarts = (report.abandoned_carts || []).filter((cart: any) => cart.status === 'open');

  const channelState = (item: any, connection: any) => {
    if (!item.platform_enabled) return { text: 'Indisponible', tone: colors.textMuted };
    if (item.availability?.status === 'unavailable') return { text: 'Indisponible dans votre pays', tone: colors.textMuted };
    if (connection?.status === 'connected' || (item.enabled && validPixelId(item.channel, item.id))) return { text: 'Connecté', tone: colors.success || colors.primary };
    if (connection?.status === 'needs_selection') return { text: 'Choix du compte à terminer', tone: colors.warning };
    if (connection?.status === 'needs_reconnect') return { text: 'À reconnecter', tone: colors.warning };
    if (item.availability?.status === 'limited') return { text: 'Non connecté', tone: colors.textMuted };
    return { text: 'Non connecté', tone: colors.textMuted };
  };

  return (
    <View style={{ gap: Spacing.md }}>
      {draft.channels.map((item: any) => {
        const connection = connections.find((entry: any) => entry.provider === item.channel);
        const state = channelState(item, connection);
        const unavailable = item.availability?.status === 'unavailable' || !item.platform_enabled;
        const open = openChannel === item.channel;
        const types = connection
          ? Array.from(new Set((connection.candidates || []).map((entry: any) => entry.type))) as string[]
          : [];
        const chosen = (() => {
          if (!connection) return {};
          const base = { ...(connection.selected || {}), ...(assetDraft[connection.provider] || {}) };
          // Défaut intelligent : un seul compte de ce type = déjà choisi.
          types.forEach((type) => {
            const candidates = (connection.candidates || []).filter((entry: any) => entry.type === type);
            if (!base[type] && candidates.length === 1) base[type] = candidates[0].id;
          });
          return base;
        })();
        return (
          <View key={item.channel} style={{ borderWidth: 1, borderColor: colors.border, borderRadius: BorderRadius.lg || BorderRadius.md, padding: Spacing.md, gap: Spacing.sm }}>
            <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.sm }}>
              <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                <Text style={label}>{item.label_fr}</Text>
                <Text style={muted}>{CHANNEL_USE[item.channel] || ''}</Text>
              </View>
              <Text style={{ color: state.tone, fontSize: FontSize.sm, fontWeight: '800' }}>{state.text}</Text>
            </View>
            {!unavailable ? (
              <TouchableOpacity accessibilityRole="button" accessibilityState={{ expanded: open }}
                accessibilityLabel={`${open ? 'Fermer' : state.text === 'Connecté' ? 'Gérer' : 'Connecter'} ${item.label_fr}`}
                style={open ? button : primary}
                onPress={() => setOpenChannel(open ? null : item.channel)}>
                <Text style={{ color: open ? colors.text : '#fff', fontWeight: '800' }}>
                  {open ? 'Fermer' : state.text === 'Connecté' ? 'Gérer' : 'Connecter'}
                </Text>
              </TouchableOpacity>
            ) : null}
            {open ? (
              <View style={{ gap: Spacing.sm }}>
                {(item.journey_fr || []).map((step: string) => <Text key={step} style={muted}>{step}</Text>)}
                <Text style={muted}>{item.availability?.note_fr}</Text>
                {connection ? <>
                  <Text style={muted}>Vous payez la plateforme directement. Stockman ne facture pas la publicité.</Text>
                  {connection.blocked_reason_fr && connection.status === 'not_connected' ? (
                    <Text style={muted}>{connection.blocked_reason_fr}</Text>
                  ) : null}
                  {connection.can_connect ? <TouchableOpacity accessibilityRole="button"
                    disabled={!canEdit || busy}
                    style={[primary, { opacity: !canEdit || busy ? 0.5 : 1 }]}
                    onPress={() => void act(async () => {
                      const result = await ecommerce.startAdsConnection(connection.provider, 'mobile');
                      await WebBrowser.openAuthSessionAsync(result.authorization_url, 'stockman://ads-connection');
                    }, 'Connexion terminée, choisissez vos comptes.')}>
                    <Text style={{ color: '#fff', fontWeight: '800' }}>
                      {connection.status === 'not_connected' ? `Connecter mon compte ${item.label_fr.split(' ')[0]}` : 'Reconnecter'}
                    </Text>
                  </TouchableOpacity> : (
                    <Text style={muted}>Connexion en un clic pas encore ouverte par Stockman pour cette plateforme. En attendant, vous pouvez saisir le code de mesure vous-même, guidé ci-dessous, ou vendre par WhatsApp et le partage.</Text>
                  )}
                  {connection.status === 'connected' ? <>
                    <Text style={muted}>Compte connecté : la mesure de vos visites, paniers et achats est branchée automatiquement, après consentement du visiteur.</Text>
                    <TouchableOpacity accessibilityRole="button" style={primary} onPress={() => setOpenSection('campaigns')}>
                      <Text style={{ color: '#fff', fontWeight: '800' }}>Préparer une publicité</Text>
                    </TouchableOpacity>
                  </> : null}
                  {types.map((type) => (
                    <View key={type} style={{ gap: Spacing.xs }}>
                      <Text style={muted}>{ASSET_LABELS[type] || type}</Text>
                      {(connection.candidates || []).filter((entry: any) => entry.type === type).map((entry: any) => (
                        <TouchableOpacity key={`${entry.type}-${entry.id}`} accessibilityRole="button"
                          accessibilityState={{ selected: chosen[type] === entry.id }} disabled={!canEdit}
                          style={[button, chosen[type] === entry.id && { backgroundColor: colors.primary, borderColor: colors.primary }]}
                          onPress={() => setAssetDraft((current) => ({
                            ...current, [connection.provider]: { ...chosen, [type]: entry.id },
                          }))}>
                          <Text style={{ color: chosen[type] === entry.id ? '#fff' : colors.text, fontWeight: '700' }}>{entry.name}</Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                  ))}
                  {types.length > 0 ? (
                    <TouchableOpacity accessibilityRole="button" disabled={!canEdit || busy} style={button}
                      onPress={() => void act(
                        () => ecommerce.selectAdsConnectionAssets(connection.provider, chosen),
                        'Compte choisi pour votre boutique.')}>
                      <Text style={{ color: colors.text, fontWeight: '800' }}>Utiliser ces comptes</Text>
                    </TouchableOpacity>
                  ) : null}
                  {connection.status !== 'not_connected' ? (
                    <TouchableOpacity accessibilityRole="button" disabled={!canEdit || busy}
                      style={{ minHeight: 48, alignItems: 'center', justifyContent: 'center' }}
                      onPress={() => void act(
                        () => ecommerce.disconnectAdsConnection(connection.provider),
                        'Compte déconnecté.')}>
                      <Text style={{ color: colors.textMuted, fontWeight: '700' }}>Déconnecter</Text>
                    </TouchableOpacity>
                  ) : null}
                </> : null}
                {item.channel === 'whatsapp' ? (
                  <Text style={muted}>Vos liens WhatsApp utilisent le numéro de vos coordonnées. Les relances se règlent plus bas.</Text>
                ) : (
                  <>
                    <TouchableOpacity accessibilityRole="button" accessibilityState={{ expanded: advanced === item.channel }}
                      style={{ minHeight: 48, justifyContent: 'center' }}
                      onPress={() => setAdvanced(advanced === item.channel ? null : item.channel)}>
                      <Text style={{ color: colors.primary, fontWeight: '800' }}>
                        {advanced === item.channel ? 'Masquer la saisie manuelle' : 'Je préfère saisir le code moi-même'}
                      </Text>
                    </TouchableOpacity>
                    {advanced === item.channel ? (
                      <View style={{ gap: Spacing.sm }}>
                        <Text style={muted}>Repli seulement : la connexion du compte installe la mesure toute seule. Ici, collez le code de mesure de votre compte. {item.manual_guide?.format_fr}</Text>
                        <Text style={muted}>Où le trouver : {item.manual_guide?.where_fr}</Text>
                        <Text style={muted}>Code de mesure (pixel)</Text>
                        <TextInput value={item.id || ''} editable={canEdit} autoCapitalize="none"
                          accessibilityLabel={`Identifiant du pixel ${item.label_fr}`}
                          onChangeText={(value) => patchChannel(item.channel, { id: value })}
                          placeholder={item.channel === 'google' ? 'G-… ou AW-…' : 'Identifiant du compte'}
                          placeholderTextColor={colors.textMuted} style={input} />
{item.id && !validPixelId(item.channel, item.id) ? (
                          <Text style={{ color: colors.danger || '#c0392b', fontSize: FontSize.sm, fontWeight: '700' }}>
                            Ce code n’est pas valide. {item.manual_guide?.format_fr}
                          </Text>
                        ) : null}
                        <Text style={muted}>Pays où montrer vos publicités</Text>
                        <View style={{ flexDirection: 'row', gap: Spacing.sm, flexWrap: 'wrap' }}>
                          {TARGET_COUNTRIES.map((country) => {
                            const selected = (item.target_countries?.length ? item.target_countries : [item.availability?.shop_country]).includes(country.code);
                            return (
                              <TouchableOpacity key={country.code} accessibilityRole="button" accessibilityState={{ selected }}
                                disabled={!canEdit} style={[button, selected && { backgroundColor: colors.primary, borderColor: colors.primary }]}
                                onPress={() => patchChannel(item.channel, {
                                  target_countries: selected
                                    ? (item.target_countries?.length ? item.target_countries : [item.availability?.shop_country]).filter((code: string) => code !== country.code)
                                    : [...(item.target_countries?.length ? item.target_countries : [item.availability?.shop_country].filter(Boolean)), country.code],
                                  target_countries_text: undefined,
                                })}>
                                <Text style={{ color: selected ? '#fff' : colors.text, fontWeight: '700' }}>{country.label}</Text>
                              </TouchableOpacity>
                            );
                          })}
                        </View>
                        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                          <Text style={[muted, { flex: 1 }]}>
                            {validPixelId(item.channel, item.id) ? 'Activer la mesure sur ma boutique' : 'Collez un code valide pour activer'}
                          </Text>
                          <Switch value={Boolean(item.enabled) && validPixelId(item.channel, item.id)} disabled={!canEdit || !validPixelId(item.channel, item.id)}
                            accessibilityLabel={`Activer ${item.label_fr} sur ma boutique`}
                            onValueChange={(value) => patchChannel(item.channel, { enabled: value })} />
                        </View>
                        {item.feed_url ? <>
                          <TouchableOpacity accessibilityRole="button" style={button}
                            onPress={() => { void Share.share({ message: item.feed_url }); }}>
                            <Text style={{ color: colors.text, fontWeight: '700' }}>Partager le lien du catalogue</Text>
                          </TouchableOpacity>
                          <TouchableOpacity accessibilityRole="button" disabled={!canEdit || busy}
                            style={{ minHeight: 48, alignItems: 'center', justifyContent: 'center' }}
                            onPress={() => void act(() => ecommerce.regenerateMarketingFeed(), 'Catalogue régénéré : partagez le nouveau lien.')}>
                            <Text style={{ color: colors.textMuted, fontWeight: '700' }}>Régénérer le catalogue</Text>
                          </TouchableOpacity>
                        </> : null}
                      </View>
                    ) : null}
                  </>
                )}
              </View>
            ) : null}
          </View>
        );
      })}

      <View style={{ borderWidth: 1, borderColor: colors.border, borderRadius: BorderRadius.lg || BorderRadius.md, padding: Spacing.md, gap: Spacing.sm }}>
        <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.sm }}>
          <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
            <Text style={label}>Paniers abandonnés</Text>
            <Text style={muted}>Relancer les clients qui n’ont pas terminé leur commande.</Text>
          </View>
          <Text style={{ color: colors.textMuted, fontSize: FontSize.sm, fontWeight: '800' }}>
            {draft.abandoned.enabled ? `Activées${openCarts.length ? ` · ${openCarts.length} en attente` : ''}` : 'Désactivées'}
          </Text>
        </View>
        <TouchableOpacity accessibilityRole="button" accessibilityState={{ expanded: openSection === 'abandoned' }}
          style={openSection === 'abandoned' ? button : primary}
          onPress={() => setOpenSection(openSection === 'abandoned' ? null : 'abandoned')}>
          <Text style={{ color: openSection === 'abandoned' ? colors.text : '#fff', fontWeight: '800' }}>
            {openSection === 'abandoned' ? 'Fermer' : 'Configurer'}
          </Text>
        </TouchableOpacity>
        {openSection === 'abandoned' ? (
          <View style={{ gap: Spacing.sm }}>
            <Text style={muted}>Clients consentants seulement. Arrêt dès la commande, STOP respecté.</Text>
            {([
              ['enabled', 'Activer les relances'],
              ['email', 'Par e-mail'],
              ['whatsapp', 'Par WhatsApp (depuis mon numéro)'],
            ] as const).map(([key, text]) => (
              <View key={key} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', opacity: key !== 'enabled' && !draft.abandoned.enabled ? 0.5 : 1 }}>
                <Text style={[muted, { flex: 1 }]}>{text}</Text>
                <Switch value={Boolean(draft.abandoned[key]) && (key === 'enabled' || Boolean(draft.abandoned.enabled))}
                  disabled={!canEdit || (key !== 'enabled' && !draft.abandoned.enabled)}
                  accessibilityLabel={text}
                  onValueChange={(value) => setDraft({ ...draft, abandoned: { ...draft.abandoned, [key]: value } })} />
              </View>
            ))}
            <Text style={muted}>Délai avant relance (heures)</Text>
            <TextInput value={String(draft.abandoned.delay_hours)} editable={canEdit && draft.abandoned.enabled}
              keyboardType="numeric" accessibilityLabel="Délai avant relance en heures"
              onChangeText={(value) => setDraft({ ...draft, abandoned: { ...draft.abandoned, delay_hours: Math.min(168, Math.max(1, Number(value) || 1)) } })}
              style={input} />
            <Text style={muted}>Relances maximum par panier (1 à 3)</Text>
            <TextInput value={String(draft.abandoned.max_reminders)} editable={canEdit && draft.abandoned.enabled}
              keyboardType="numeric" accessibilityLabel="Relances maximum par panier"
              onChangeText={(value) => setDraft({ ...draft, abandoned: { ...draft.abandoned, max_reminders: Math.min(3, Math.max(1, Number(value) || 1)) } })}
              style={input} />
            <TouchableOpacity accessibilityRole="button" disabled={!canEdit || busy || !draft.abandoned.enabled}
              style={[button, { opacity: !canEdit || busy || !draft.abandoned.enabled ? 0.5 : 1 }]}
              onPress={() => void act(() => ecommerce.dispatchAbandonedCarts(), 'Relances dues traitées.')}>
              <Text style={{ color: colors.text, fontWeight: '700' }}>Envoyer les relances dues maintenant</Text>
            </TouchableOpacity>
            {openCarts.map((cart: any) => (
              <View key={cart.cart_id} style={{ gap: Spacing.xs, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: Spacing.sm }}>
                <Text style={{ color: colors.text, fontWeight: '700' }}>{cart.customer_name || 'Client'} · {cart.total_amount} {cart.currency}</Text>
                <Text style={muted}>{(cart.items || []).map((entry: any) => `${entry.product_name} x${entry.quantity}`).join(', ')}</Text>
                <Text style={muted}>Relances envoyées : {cart.reminders_sent}</Text>
                {cart.whatsapp_link ? <>
                  <TouchableOpacity accessibilityRole="button" style={button}
                    onPress={() => { void Linking.openURL(cart.whatsapp_link); }}>
                    <Text style={{ color: colors.text, fontWeight: '700' }}>Relancer sur WhatsApp</Text>
                  </TouchableOpacity>
                  <TouchableOpacity accessibilityRole="button" disabled={!canEdit || busy}
                    style={{ minHeight: 48, alignItems: 'center', justifyContent: 'center' }}
                    onPress={() => void act(() => ecommerce.markAbandonedWhatsappSent(cart.cart_id), 'Relance WhatsApp notée.')}>
                    <Text style={{ color: colors.textMuted, fontWeight: '700' }}>Marquer comme envoyée</Text>
                  </TouchableOpacity>
                </> : null}
              </View>
            ))}
          </View>
        ) : null}
      </View>

      <View style={{ borderWidth: 1, borderColor: colors.border, borderRadius: BorderRadius.lg || BorderRadius.md, padding: Spacing.md, gap: Spacing.sm }}>
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <Text style={label}>Campagnes guidées</Text>
          <Text style={muted}>Préparer une publicité, puis la lancer sur la plateforme.</Text>
        </View>
        <TouchableOpacity accessibilityRole="button" accessibilityState={{ expanded: openSection === 'campaigns' }}
          style={openSection === 'campaigns' ? button : primary}
          onPress={() => setOpenSection(openSection === 'campaigns' ? null : 'campaigns')}>
          <Text style={{ color: openSection === 'campaigns' ? colors.text : '#fff', fontWeight: '800' }}>
            {openSection === 'campaigns' ? 'Fermer' : 'Préparer une campagne'}
          </Text>
        </TouchableOpacity>
        {openSection === 'campaigns' ? <AdsCampaignsCard canEdit={canEdit} onFeedback={onFeedback} /> : null}
      </View>

      <TouchableOpacity accessibilityRole="button"
        style={{ minHeight: 48, alignItems: 'center', justifyContent: 'center' }}
        onPress={() => router.push({ pathname: '/(tabs)/orders', params: { view: 'stats' } })}>
        <Text style={{ color: colors.primary, fontWeight: '800' }}>Voir mes statistiques</Text>
      </TouchableOpacity>

      {JSON.stringify(draft) !== JSON.stringify(report.settings) ? (
        <TouchableOpacity accessibilityRole="button" disabled={!canEdit || busy} style={primary}
          onPress={() => void save()}>
          <Text style={{ color: '#fff', fontWeight: '800' }}>Enregistrer les modifications</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}
