import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Linking, Share, Switch, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useTheme } from '../contexts/ThemeContext';
import { BorderRadius, FontSize, Spacing } from '../constants/theme';
import * as WebBrowser from 'expo-web-browser';
import { useRouter } from 'expo-router';
import { ecommerce } from '../services/api';
import AdsCampaignsCard from './AdsCampaignsCard';
import i18n from '../services/i18n';

type Props = {
  canEdit: boolean;
  onFeedback: (message: string, tone?: 'success' | 'error') => void;
};

const CHANNEL_USE: Record<string, string> = {
  meta: 'Publicités Facebook et Instagram vers votre boutique ou WhatsApp.',
  google: 'Publicités Google et mesure de vos visites.',
  tiktok: 'Publicités TikTok vers votre boutique.',
  snap: 'Publicités Snapchat vers votre boutique.',
  whatsapp: 'Vendre et relancer depuis votre numéro WhatsApp.',
};

export const validPixelId = (channel: string, value: any) => {
  const text = String(value || '').trim();
  if (!text) return false;
  if (channel === 'google') return /^G-[A-Z0-9]{4,20}$/i.test(text) || /^AW-\d{6,15}$/i.test(text);
  if (channel === 'meta') return /^\d{5,25}$/.test(text);
  if (channel === 'tiktok') return /^[A-Za-z0-9]{10,40}$/.test(text);
  if (channel === 'snap') return /^[A-Za-z0-9][A-Za-z0-9-]{7,63}$/.test(text);
  return false;
};

const TARGET_COUNTRIES = [
  { code: 'SN', label: 'Sénégal' },
  { code: 'FR', label: 'France' },
];

const ASSET_LABELS: Record<string, string> = {
  ad_account: 'Compte publicitaire',
  page: 'Page Facebook (diffuseur)',
  instagram_account: 'Compte Instagram lié',
  pixel: 'Pixel de suivi',
  catalog: 'Catalogue produits',
  business: 'Portefeuille Business',
  ga4_property: 'Propriété GA4',
  ga4_account: 'Compte GA4',
  google_ads_account: 'Compte Google Ads',
  merchant_account: 'Compte Merchant Center',
};

export default function MarketingSettingsCard({ canEdit, onFeedback }: Props) {
  const { colors } = useTheme();
  const router = useRouter();
  const [report, setReport] = useState<any>(null);
  const [draft, setDraft] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [activeTab, setActiveTab] = useState<'campaigns' | 'connections' | 'abandoned'>('campaigns');
  const [assetDraft, setAssetDraft] = useState<Record<string, Record<string, string>>>({});
  const [openChannel, setOpenChannel] = useState<string | null>(null);
  const [advanced, setAdvanced] = useState<string | null>(null);
  const [loadError, setLoadError] = useState(false);
  const savedDraftRef = useRef('');

  const load = useCallback(async () => {
    try {
      const data = await ecommerce.getMarketingAnalytics(30);
      setReport(data);
      setLoadError(false);
      setDraft((current: any) => {
        if (!current || JSON.stringify(current) === savedDraftRef.current) {
          savedDraftRef.current = JSON.stringify(data.settings);
          return JSON.parse(JSON.stringify(data.settings));
        }
        return current;
      });
    } catch (error: any) {
      setLoadError(true);
      onFeedback(error?.message || i18n.t('marketing_settings.marketing_indisponible', { defaultValue: 'Marketing indisponible.' }), 'error');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => { void load(); }, [load]);

  const label = { color: colors.text, fontSize: FontSize.sm, fontWeight: '700' as const };
  const muted = { color: colors.textMuted, fontSize: FontSize.xs, lineHeight: 18 };
  const input = {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: BorderRadius.md,
    padding: Spacing.sm,
    color: colors.text,
    backgroundColor: colors.card,
    marginTop: Spacing.xs,
  };
  const button = {
    minHeight: 44,
    borderRadius: BorderRadius.md,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    paddingHorizontal: Spacing.md,
  };
  const primary = [button, { backgroundColor: colors.primary, borderColor: colors.primary }];

  if (!report || !draft) {
    return (
      <View style={{ padding: Spacing.md, alignItems: 'center', gap: Spacing.sm }}>
        {loadError ? (
          <>
            <Text style={muted}>Marketing indisponible.</Text>
            <TouchableOpacity accessibilityRole="button" onPress={() => void load()} style={{ minHeight: 44, justifyContent: 'center' }}>
              <Text style={{ color: colors.primary, fontWeight: '800' }}>Réessayer</Text>
            </TouchableOpacity>
          </>
        ) : (
          <>
            <ActivityIndicator color={colors.primary} />
            <Text style={muted}>Chargement…</Text>
          </>
        )}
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
    if (invalid) {
      onFeedback(`Code ${invalid.label_fr} invalide : ${invalid.manual_guide?.format_fr || 'vérifiez le code, ce n’est pas un pseudo.'}`, 'error');
      return;
    }
    void act(async () => {
      const channels: Record<string, any> = {};
      draft.channels.forEach((item: any) => {
        if (item.channel === 'whatsapp') return;
        channels[item.channel] = {
          enabled: Boolean(item.enabled),
          id: item.id || null,
          target_countries: String(item.target_countries_text ?? (item.target_countries || []).join(','))
            .split(',').map((code: string) => code.trim().toUpperCase()).filter(Boolean),
        };
      });
      await ecommerce.updateMarketing({ channels, abandoned: draft.abandoned });
    }, 'Réglages marketing enregistrés.');
  };

  const connections = report.settings.connections || [];
  const openCarts = (report.abandoned_carts || []).filter((cart: any) => cart.status === 'open');
  const connectedCount = draft.channels.filter((item: any) => {
    const conn = connections.find((entry: any) => entry.provider === item.channel);
    return conn?.status === 'connected' || (item.enabled && validPixelId(item.channel, item.id));
  }).length;

  const channelState = (item: any, connection: any) => {
    if (!item.platform_enabled) return { text: 'Indisponible', tone: colors.textMuted };
    if (item.availability?.status === 'unavailable') return { text: 'Indisponible dans votre pays', tone: colors.textMuted };
    if (connection?.status === 'connected' || (item.enabled && validPixelId(item.channel, item.id))) return { text: 'Connecté', tone: colors.success || colors.primary, connected: true };
    if (connection?.status === 'needs_selection') return { text: 'Choix du compte à terminer', tone: colors.warning };
    if (connection?.status === 'needs_reconnect') return { text: 'À reconnecter', tone: colors.warning };
    return { text: 'Non connecté', tone: colors.textMuted };
  };

  return (
    <View style={{ gap: Spacing.md }}>
      {/* Onglets compacts */}
      <View
        accessibilityRole="tablist"
        style={{
          flexDirection: 'row',
          gap: 6,
          padding: 4,
          borderRadius: BorderRadius.md,
          borderWidth: 1,
          borderColor: colors.border,
          backgroundColor: colors.card,
        }}
      >
        {([
          { id: 'campaigns', title: 'Publicités' },
          { id: 'connections', title: `Comptes${connectedCount ? ` (${connectedCount})` : ''}` },
          { id: 'abandoned', title: `Relances${openCarts.length ? ` (${openCarts.length})` : ''}` },
        ] as const).map((tab) => {
          const selected = activeTab === tab.id;
          return (
            <TouchableOpacity
              key={tab.id}
              accessibilityRole="tab"
              accessibilityState={{ selected }}
              onPress={() => setActiveTab(tab.id)}
              style={{
                flex: 1,
                minHeight: 38,
                borderRadius: BorderRadius.sm,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: selected ? colors.primary : 'transparent',
              }}
            >
              <Text numberOfLines={1} style={{ fontSize: FontSize.xs, fontWeight: '800', color: selected ? '#fff' : colors.text }}>
                {tab.title}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {/* ONGLET 1 : PUBLICITÉS */}
      {activeTab === 'campaigns' ? (
        <AdsCampaignsCard
          canEdit={canEdit}
          onFeedback={onFeedback}
          onOpenConnections={(providerKey) => {
            setActiveTab('connections');
            setOpenChannel(providerKey || 'meta');
          }}
        />
      ) : null}

      {/* ONGLET 2 : COMPTES & PIXELS */}
      {activeTab === 'connections' ? (
        <View style={{ gap: Spacing.sm }}>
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
                  <Text style={{ color: state.tone, fontSize: FontSize.xs, fontWeight: '800' }}>{state.text}</Text>
                </View>

                {!unavailable ? (
                  <TouchableOpacity
                    accessibilityRole="button"
                    accessibilityState={{ expanded: open }}
                    style={open ? button : primary}
                    onPress={() => setOpenChannel(open ? null : item.channel)}
                  >
                    <Text style={{ color: open ? colors.text : '#fff', fontWeight: '800', fontSize: FontSize.xs }}>
                      {open ? 'Fermer' : state.connected ? 'Gérer' : 'Connecter'}
                    </Text>
                  </TouchableOpacity>
                ) : null}

                {open ? (
                  <View style={{ gap: Spacing.sm, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: Spacing.sm }}>
                    {(item.journey_fr || []).length > 0 ? (
                      <Text style={muted}>{(item.journey_fr || []).join(' · ')}</Text>
                    ) : null}
                    {item.availability?.note_fr ? <Text style={muted}>{item.availability.note_fr}</Text> : null}

                    {connection ? (
                      <>
                        {connection.can_connect ? (
                          <TouchableOpacity
                            accessibilityRole="button"
                            disabled={!canEdit || busy}
                            style={[primary, { opacity: !canEdit || busy ? 0.5 : 1 }]}
                            onPress={() => void act(async () => {
                              const result = await ecommerce.startAdsConnection(connection.provider, 'mobile');
                              await WebBrowser.openAuthSessionAsync(result.authorization_url, 'stockman://ads-connection');
                            }, 'Connexion terminée, vérifiez vos comptes.')}
                          >
                            <Text style={{ color: '#fff', fontWeight: '800' }}>
                              {connection.status === 'not_connected'
                                ? `Connecter mon compte ${item.label_fr.split(' ')[0]}`
                                : 'Reconnecter mon compte'}
                            </Text>
                          </TouchableOpacity>
                        ) : (
                          <View style={{ padding: Spacing.sm, borderRadius: BorderRadius.md, borderWidth: 1, borderColor: colors.info + '44', backgroundColor: colors.info + '12' }}>
                            <Text style={muted}>
                              {connection.blocked_reason_fr || 'Connectez votre Pixel et votre flux catalogue ci-dessous en 1 minute.'}
                            </Text>
                          </View>
                        )}

                        {connection.status === 'connected' ? (
                          <TouchableOpacity accessibilityRole="button" style={primary} onPress={() => setActiveTab('campaigns')}>
                            <Text style={{ color: '#fff', fontWeight: '800' }}>Préparer une publicité</Text>
                          </TouchableOpacity>
                        ) : null}

                        {connection.provider === 'meta' && connection.status === 'connected' && Boolean(chosen.catalog) ? (
                          <TouchableOpacity
                            accessibilityRole="button"
                            disabled={!canEdit || busy}
                            style={button}
                            onPress={() => void act(
                              () => ecommerce.syncMetaCatalog(),
                              'Catalogue synchronisé avec Meta (mise à jour horaire automatique).',
                            )}
                          >
                            <Text style={{ color: colors.text, fontWeight: '800', fontSize: FontSize.xs }}>Synchroniser mon catalogue sur Meta</Text>
                          </TouchableOpacity>
                        ) : null}

                        {types.map((type) => (
                          <View key={type} style={{ gap: 6 }}>
                            <Text style={muted}>{ASSET_LABELS[type] || type}</Text>
                            {(connection.candidates || []).filter((entry: any) => entry.type === type).map((entry: any) => (
                              <TouchableOpacity
                                key={`${entry.type}-${entry.id}`}
                                accessibilityRole="button"
                                accessibilityState={{ selected: chosen[type] === entry.id }}
                                disabled={!canEdit}
                                style={[button, chosen[type] === entry.id && { backgroundColor: colors.primary, borderColor: colors.primary }]}
                                onPress={() => setAssetDraft((current) => ({
                                  ...current,
                                  [connection.provider]: { ...chosen, [type]: entry.id },
                                }))}
                              >
                                <Text style={{ color: chosen[type] === entry.id ? '#fff' : colors.text, fontWeight: '700', fontSize: FontSize.xs }}>
                                  {entry.name}
                                </Text>
                              </TouchableOpacity>
                            ))}
                          </View>
                        ))}

                        {types.length > 0 ? (
                          <TouchableOpacity
                            accessibilityRole="button"
                            disabled={!canEdit || busy}
                            style={button}
                            onPress={() => void act(
                              () => ecommerce.selectAdsConnectionAssets(connection.provider, chosen),
                              'Comptes enregistrés pour vos publicités.',
                            )}
                          >
                            <Text style={{ color: colors.text, fontWeight: '800', fontSize: FontSize.xs }}>Enregistrer ces comptes</Text>
                          </TouchableOpacity>
                        ) : null}

                        {connection.status !== 'not_connected' ? (
                          <TouchableOpacity
                            accessibilityRole="button"
                            disabled={!canEdit || busy}
                            style={{ minHeight: 40, alignItems: 'center', justifyContent: 'center' }}
                            onPress={() => void act(
                              () => ecommerce.disconnectAdsConnection(connection.provider),
                              'Compte déconnecté.',
                            )}
                          >
                            <Text style={{ color: colors.textMuted, fontWeight: '700', fontSize: FontSize.xs }}>Déconnecter</Text>
                          </TouchableOpacity>
                        ) : null}
                      </>
                    ) : null}

                    {item.channel === 'whatsapp' ? (
                      <Text style={muted}>Vos liens publicitaires WhatsApp utilisent le numéro configuré dans vos Coordonnées.</Text>
                    ) : (
                      <>
                        <TouchableOpacity
                          accessibilityRole="button"
                          accessibilityState={{ expanded: advanced === item.channel }}
                          style={{ minHeight: 40, justifyContent: 'center' }}
                          onPress={() => setAdvanced(advanced === item.channel ? null : item.channel)}
                        >
                          <Text style={{ color: colors.primary, fontWeight: '800', fontSize: FontSize.xs }}>
                            {advanced === item.channel ? 'Masquer la saisie manuelle' : 'Je préfère saisir le code moi-même'}
                          </Text>
                        </TouchableOpacity>

                        {advanced === item.channel ? (
                          <View style={{ gap: Spacing.sm }}>
                            <Text style={muted}>
                              {item.manual_guide?.format_fr} {item.manual_guide?.where_fr ? `(${item.manual_guide.where_fr})` : ''}
                            </Text>
                            <Text style={muted}>Code de mesure (Pixel)</Text>
                            <TextInput
                              value={item.id || ''}
                              editable={canEdit}
                              autoCapitalize="none"
                              onChangeText={(value) => patchChannel(item.channel, { id: value })}
                              placeholder={item.channel === 'google' ? 'G-… ou AW-…' : 'Identifiant du pixel'}
                              placeholderTextColor={colors.textMuted}
                              style={input}
                            />
                            {item.id && !validPixelId(item.channel, item.id) ? (
                              <Text style={{ color: colors.danger || '#c0392b', fontSize: FontSize.xs, fontWeight: '700' }}>
                                Ce code n’est pas valide. {item.manual_guide?.format_fr}
                              </Text>
                            ) : null}

                            <Text style={muted}>Pays où montrer vos publicités</Text>
                            <View style={{ flexDirection: 'row', gap: Spacing.sm, flexWrap: 'wrap' }}>
                              {TARGET_COUNTRIES.map((country) => {
                                const selected = (item.target_countries?.length ? item.target_countries : [item.availability?.shop_country]).includes(country.code);
                                return (
                                  <TouchableOpacity
                                    key={country.code}
                                    accessibilityRole="button"
                                    accessibilityState={{ selected }}
                                    disabled={!canEdit}
                                    style={[button, selected && { backgroundColor: colors.primary, borderColor: colors.primary }]}
                                    onPress={() => patchChannel(item.channel, {
                                      target_countries: selected
                                        ? (item.target_countries?.length ? item.target_countries : [item.availability?.shop_country]).filter((code: string) => code !== country.code)
                                        : [...(item.target_countries?.length ? item.target_countries : [item.availability?.shop_country].filter(Boolean)), country.code],
                                      target_countries_text: undefined,
                                    })}
                                  >
                                    <Text style={{ color: selected ? '#fff' : colors.text, fontWeight: '700', fontSize: FontSize.xs }}>{country.label}</Text>
                                  </TouchableOpacity>
                                );
                              })}
                            </View>

                            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                              <Text style={[muted, { flex: 1 }]}>
                                {validPixelId(item.channel, item.id) ? 'Activer le suivi sur ma boutique' : 'Collez un code valide pour activer'}
                              </Text>
                              <Switch
                                value={Boolean(item.enabled) && validPixelId(item.channel, item.id)}
                                disabled={!canEdit || !validPixelId(item.channel, item.id)}
                                onValueChange={(value) => patchChannel(item.channel, { enabled: value })}
                              />
                            </View>

                            {item.feed_url ? (
                              <>
                                <TouchableOpacity accessibilityRole="button" style={button} onPress={() => { void Share.share({ message: item.feed_url }); }}>
                                  <Text style={{ color: colors.text, fontWeight: '700', fontSize: FontSize.xs }}>Partager le flux catalogue</Text>
                                </TouchableOpacity>
                                <TouchableOpacity
                                  accessibilityRole="button"
                                  disabled={!canEdit || busy}
                                  style={{ minHeight: 40, alignItems: 'center', justifyContent: 'center' }}
                                  onPress={() => void act(() => ecommerce.regenerateMarketingFeed(), 'Catalogue régénéré.')}
                                >
                                  <Text style={{ color: colors.textMuted, fontWeight: '700', fontSize: FontSize.xs }}>Régénérer le catalogue</Text>
                                </TouchableOpacity>
                              </>
                            ) : null}
                          </View>
                        ) : null}
                      </>
                    )}
                  </View>
                ) : null}
              </View>
            );
          })}
        </View>
      ) : null}

      {/* ONGLET 3 : RELANCES & STATISTIQUES */}
      {activeTab === 'abandoned' ? (
        <View style={{ borderWidth: 1, borderColor: colors.border, borderRadius: BorderRadius.lg || BorderRadius.md, padding: Spacing.md, gap: Spacing.sm }}>
          <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.sm }}>
            <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
              <Text style={label}>Relances paniers abandonnés</Text>
              <Text style={muted}>Relancez par WhatsApp ou e-mail les clients qui n’ont pas terminé leur commande.</Text>
            </View>
            <Text style={{ color: colors.textMuted, fontSize: FontSize.xs, fontWeight: '800' }}>
              {draft.abandoned.enabled ? `Activées${openCarts.length ? ` · ${openCarts.length}` : ''}` : 'Désactivées'}
            </Text>
          </View>

          {([
            ['enabled', 'Activer les relances'],
            ['email', 'Par e-mail'],
            ['whatsapp', 'Par WhatsApp (depuis mon numéro)'],
          ] as const).map(([key, text]) => (
            <View key={key} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', opacity: key !== 'enabled' && !draft.abandoned.enabled ? 0.5 : 1 }}>
              <Text style={[muted, { flex: 1 }]}>{text}</Text>
              <Switch
                value={Boolean(draft.abandoned[key]) && (key === 'enabled' || Boolean(draft.abandoned.enabled))}
                disabled={!canEdit || (key !== 'enabled' && !draft.abandoned.enabled)}
                onValueChange={(value) => setDraft({ ...draft, abandoned: { ...draft.abandoned, [key]: value } })}
              />
            </View>
          ))}

          <Text style={muted}>Délai avant relance (heures)</Text>
          <TextInput
            value={String(draft.abandoned.delay_hours)}
            editable={canEdit && draft.abandoned.enabled}
            keyboardType="numeric"
            onChangeText={(value) => setDraft({ ...draft, abandoned: { ...draft.abandoned, delay_hours: Math.min(168, Math.max(1, Number(value) || 1)) } })}
            style={input}
          />

          <Text style={muted}>Relances maximum par panier (1 à 3)</Text>
          <TextInput
            value={String(draft.abandoned.max_reminders)}
            editable={canEdit && draft.abandoned.enabled}
            keyboardType="numeric"
            onChangeText={(value) => setDraft({ ...draft, abandoned: { ...draft.abandoned, max_reminders: Math.min(3, Math.max(1, Number(value) || 1)) } })}
            style={input}
          />

          <TouchableOpacity
            accessibilityRole="button"
            disabled={!canEdit || busy || !draft.abandoned.enabled}
            style={[button, { opacity: !canEdit || busy || !draft.abandoned.enabled ? 0.5 : 1 }]}
            onPress={() => void act(() => ecommerce.dispatchAbandonedCarts(), 'Relances dues traitées.')}
          >
            <Text style={{ color: colors.text, fontWeight: '700', fontSize: FontSize.xs }}>Envoyer les relances dues maintenant</Text>
          </TouchableOpacity>

          {openCarts.map((cart: any) => (
            <View key={cart.cart_id} style={{ gap: 4, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: Spacing.sm }}>
              <Text style={{ color: colors.text, fontWeight: '700', fontSize: FontSize.xs }}>
                {cart.customer_name || 'Client'} · {cart.total_amount} {cart.currency}
              </Text>
              <Text style={muted}>{(cart.items || []).map((entry: any) => `${entry.product_name} x${entry.quantity}`).join(', ')}</Text>
              {cart.whatsapp_link ? (
                <View style={{ flexDirection: 'row', gap: 8, marginTop: 4 }}>
                  <TouchableOpacity accessibilityRole="button" style={[button, { flex: 1 }]} onPress={() => { void Linking.openURL(cart.whatsapp_link); }}>
                    <Text style={{ color: colors.text, fontWeight: '700', fontSize: FontSize.xs }}>Relancer sur WhatsApp</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    accessibilityRole="button"
                    disabled={!canEdit || busy}
                    style={{ minHeight: 40, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 }}
                    onPress={() => void act(() => ecommerce.markAbandonedWhatsappSent(cart.cart_id), 'Relance WhatsApp notée.')}
                  >
                    <Text style={{ color: colors.textMuted, fontWeight: '700', fontSize: FontSize.xs }}>Marquer envoyée</Text>
                  </TouchableOpacity>
                </View>
              ) : null}
            </View>
          ))}

          <TouchableOpacity
            accessibilityRole="button"
            style={{ minHeight: 40, alignItems: 'center', justifyContent: 'center', marginTop: 4 }}
            onPress={() => router.push({ pathname: '/(tabs)/orders', params: { view: 'stats' } })}
          >
            <Text style={{ color: colors.primary, fontWeight: '800', fontSize: FontSize.xs }}>Voir mes ventes attribuées par canal →</Text>
          </TouchableOpacity>
        </View>
      ) : null}

      {JSON.stringify(draft) !== JSON.stringify(report.settings) ? (
        <TouchableOpacity accessibilityRole="button" disabled={!canEdit || busy} style={primary} onPress={() => void save()}>
          <Text style={{ color: '#fff', fontWeight: '800' }}>Enregistrer les modifications</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}
