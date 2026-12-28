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

// Une phrase d'usage par canal, rien de plus sur la carte fermée.
const CHANNEL_USE: Record<string, string> = {
  get meta() { return i18n.t('marketing_settings.publicites_facebook_et_instagram_vers_votre_boutique', { defaultValue: "Publicités Facebook et Instagram vers votre boutique." }); },
  get google() { return i18n.t('marketing_settings.publicites_google_et_mesure_de_vos_visites', { defaultValue: "Publicités Google et mesure de vos visites." }); },
  get tiktok() { return i18n.t('marketing_settings.publicites_tiktok_vers_votre_boutique', { defaultValue: "Publicités TikTok vers votre boutique." }); },
  get snap() { return i18n.t('marketing_settings.publicites_snapchat_vers_votre_boutique', { defaultValue: "Publicités Snapchat vers votre boutique." }); },
  get whatsapp() { return i18n.t('marketing_settings.vendre_et_relancer_depuis_votre_numero_whatsapp', { defaultValue: "Vendre et relancer depuis votre numéro WhatsApp." }); },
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
const TARGET_COUNTRIES = [{ code: 'SN', get label() { return i18n.t('marketing_settings.senegal', { defaultValue: "Sénégal" }); } }, { code: 'FR', get label() { return i18n.t('marketing_settings.france', { defaultValue: "France" }); } }];
const ASSET_LABELS: Record<string, string> = {
  get ad_account() { return i18n.t('marketing_settings.compte_publicitaire', { defaultValue: "Compte publicitaire" }); },
  pixel: 'Pixel',
  get catalog() { return i18n.t('products.catalog', { defaultValue: "Catalogue" }); },
  get business() { return i18n.t('marketing_settings.portefeuille_business', { defaultValue: "Portefeuille business" }); },
  get ga4_property() { return i18n.t('marketing_settings.propriete_ga4', { defaultValue: "Propriété GA4" }); },
  get ga4_account() { return i18n.t('marketing_settings.compte_ga4', { defaultValue: "Compte GA4" }); },
  get google_ads_account() { return i18n.t('marketing_settings.compte_google_ads', { defaultValue: "Compte Google Ads" }); },
  get merchant_account() { return i18n.t('marketing_settings.compte_merchant_center', { defaultValue: "Compte Merchant Center" }); },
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
      onFeedback(error?.message || i18n.t('marketing_settings.marketing_indisponible', { defaultValue: "Marketing indisponible." }), 'error');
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
          <Text style={muted}>{i18n.t('marketing_settings.marketing_indisponible', { defaultValue: "Marketing indisponible." }) }</Text>
          <TouchableOpacity accessibilityRole="button" onPress={() => void load()} style={{ minHeight: 48, justifyContent: 'center' }}>
            <Text style={{ color: colors.primary, fontWeight: '800' }}>{i18n.t('common.retry', { defaultValue: "Réessayer" }) }</Text>
          </TouchableOpacity>
        </> : <>
          <ActivityIndicator color={colors.primary} />
          <Text style={muted}>{i18n.t('shipping_promos.loading', { defaultValue: "Chargement…" }) }</Text>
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
    catch (error: any) { onFeedback(error?.message || i18n.t('marketing_settings.action_impossible', { defaultValue: "Action impossible." }), 'error'); }
    finally { setBusy(false); }
  };

  const save = () => {
    const invalid = draft.channels.find((item: any) => item.channel !== 'whatsapp' && item.id && !validPixelId(item.channel, item.id));
    if (invalid) { onFeedback(i18n.t('marketing_settings.code_invalide', { code: invalid.label_fr, format: invalid.manual_guide?.format_fr || i18n.t('marketing_settings.verifiez_le_code_ce_nest_pas_un_pseudo', { defaultValue: "vérifiez le code, ce n’est pas un pseudo." }), defaultValue: "Code {{code}} invalide : {{format}}" }), 'error'); return; }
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
    }, i18n.t('marketing_settings.reglages_marketing_enregistres', { defaultValue: "Réglages marketing enregistrés." }));
  };

  const connections = report.settings.connections || [];
  const openCarts = (report.abandoned_carts || []).filter((cart: any) => cart.status === 'open');

  const channelState = (item: any, connection: any) => {
    if (!item.platform_enabled) return { text: i18n.t('supplier.unavailable', { defaultValue: "Indisponible" }), tone: colors.textMuted };
    if (item.availability?.status === 'unavailable') return { text: i18n.t('marketing_settings.indisponible_dans_votre_pays', { defaultValue: "Indisponible dans votre pays" }), tone: colors.textMuted };
    if (connection?.status === 'connected' || (item.enabled && validPixelId(item.channel, item.id))) return { text: i18n.t('ai_connections.connected', { defaultValue: "Connecté" }), tone: colors.success || colors.primary, connected: true };
    if (connection?.status === 'needs_selection') return { text: i18n.t('marketing_settings.choix_du_compte_a_terminer', { defaultValue: "Choix du compte à terminer" }), tone: colors.warning };
    if (connection?.status === 'needs_reconnect') return { text: i18n.t('marketing_settings.a_reconnecter', { defaultValue: "À reconnecter" }), tone: colors.warning };
    if (item.availability?.status === 'limited') return { text: i18n.t('ai_connections.not_connected', { defaultValue: "Non connecté" }), tone: colors.textMuted };
    return { text: i18n.t('ai_connections.not_connected', { defaultValue: "Non connecté" }), tone: colors.textMuted };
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
                accessibilityLabel={`${open ? i18n.t('common.close', { defaultValue: "Fermer" }) : state.connected ? i18n.t('products.manage_supply_cta', { defaultValue: "Gérer" }) : i18n.t('marketing_settings.connecter', { defaultValue: "Connecter" })} ${item.label_fr}`}
                style={open ? button : primary}
                onPress={() => setOpenChannel(open ? null : item.channel)}>
                <Text style={{ color: open ? colors.text : '#fff', fontWeight: '800' }}>
                  {open ? i18n.t('common.close', { defaultValue: "Fermer" }) : state.connected ? i18n.t('products.manage_supply_cta', { defaultValue: "Gérer" }) : i18n.t('marketing_settings.connecter', { defaultValue: "Connecter" })}
                </Text>
              </TouchableOpacity>
            ) : null}
            {open ? (
              <View style={{ gap: Spacing.sm }}>
                {(item.journey_fr || []).map((step: string) => <Text key={step} style={muted}>{step}</Text>)}
                <Text style={muted}>{item.availability?.note_fr}</Text>
                {connection ? <>
                  <Text style={muted}>{i18n.t('marketing_settings.vous_payez_la_plateforme_directement_stockman_ne_facture', { defaultValue: "Vous payez la plateforme directement. Stockman ne facture pas la publicité." }) }</Text>
                  {connection.blocked_reason_fr && connection.status === 'not_connected' ? (
                    <Text style={muted}>{connection.blocked_reason_fr}</Text>
                  ) : null}
                  {connection.can_connect ? <TouchableOpacity accessibilityRole="button"
                    disabled={!canEdit || busy}
                    style={[primary, { opacity: !canEdit || busy ? 0.5 : 1 }]}
                    onPress={() => void act(async () => {
                      const result = await ecommerce.startAdsConnection(connection.provider, 'mobile');
                      await WebBrowser.openAuthSessionAsync(result.authorization_url, 'stockman://ads-connection');
                    }, i18n.t('marketing_settings.connexion_terminee_choisissez_vos_comptes', { defaultValue: "Connexion terminée, choisissez vos comptes." }))}>
                    <Text style={{ color: '#fff', fontWeight: '800' }}>
                      {connection.status === 'not_connected' ? i18n.t('marketing_settings.connecter_mon_compte', { platform: item.label_fr.split(' ')[0], defaultValue: "Connecter mon compte {{platform}}" }) : i18n.t('marketing_settings.reconnecter', { defaultValue: "Reconnecter" })}
                    </Text>
                  </TouchableOpacity> : (
                    <Text style={muted}>{i18n.t('marketing_settings.connexion_en_un_clic_pas_encore_ouverte_par_stockman_pou', { defaultValue: "Connexion en un clic pas encore ouverte par Stockman pour cette plateforme. En attendant, vous pouvez saisir le code de mesure vous-même, guidé ci-dessous, ou vendre par WhatsApp et le partage." }) }</Text>
                  )}
                  {connection.status === 'connected' ? <>
                    <Text style={muted}>{i18n.t('marketing_settings.compte_connecte_la_mesure_de_vos_visites_paniers_et_acha', { defaultValue: "Compte connecté : la mesure de vos visites, paniers et achats est branchée automatiquement, après consentement du visiteur." }) }</Text>
                    <TouchableOpacity accessibilityRole="button" style={primary} onPress={() => setOpenSection('campaigns')}>
                      <Text style={{ color: '#fff', fontWeight: '800' }}>{i18n.t('marketing_settings.preparer_une_publicite', { defaultValue: "Préparer une publicité" }) }</Text>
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
                        i18n.t('marketing_settings.compte_choisi_pour_votre_boutique', { defaultValue: "Compte choisi pour votre boutique." }))}>
                      <Text style={{ color: colors.text, fontWeight: '800' }}>{i18n.t('marketing_settings.utiliser_ces_comptes', { defaultValue: "Utiliser ces comptes" }) }</Text>
                    </TouchableOpacity>
                  ) : null}
                  {connection.status !== 'not_connected' ? (
                    <TouchableOpacity accessibilityRole="button" disabled={!canEdit || busy}
                      style={{ minHeight: 48, alignItems: 'center', justifyContent: 'center' }}
                      onPress={() => void act(
                        () => ecommerce.disconnectAdsConnection(connection.provider),
                        i18n.t('marketing_settings.compte_deconnecte', { defaultValue: "Compte déconnecté." }))}>
                      <Text style={{ color: colors.textMuted, fontWeight: '700' }}>{i18n.t('ai_connections.disconnect', { defaultValue: "Déconnecter" }) }</Text>
                    </TouchableOpacity>
                  ) : null}
                </> : null}
                {item.channel === 'whatsapp' ? (
                  <Text style={muted}>{i18n.t('marketing_settings.vos_liens_whatsapp_utilisent_le_numero_de_vos_coordonnee', { defaultValue: "Vos liens WhatsApp utilisent le numéro de vos coordonnées. Les relances se règlent plus bas." }) }</Text>
                ) : (
                  <>
                    <TouchableOpacity accessibilityRole="button" accessibilityState={{ expanded: advanced === item.channel }}
                      style={{ minHeight: 48, justifyContent: 'center' }}
                      onPress={() => setAdvanced(advanced === item.channel ? null : item.channel)}>
                      <Text style={{ color: colors.primary, fontWeight: '800' }}>
                        {advanced === item.channel ? i18n.t('marketing_settings.masquer_la_saisie_manuelle', { defaultValue: "Masquer la saisie manuelle" }) : i18n.t('marketing_settings.je_prefere_saisir_le_code_moi_meme', { defaultValue: "Je préfère saisir le code moi-même" })}
                      </Text>
                    </TouchableOpacity>
                    {advanced === item.channel ? (
                      <View style={{ gap: Spacing.sm }}>
                        <Text style={muted}>Repli seulement : la connexion du compte installe la mesure toute seule. Ici, collez le code de mesure de votre compte. {item.manual_guide?.format_fr}</Text>
                        <Text style={muted}>Où le trouver : {item.manual_guide?.where_fr}</Text>
                        <Text style={muted}>{i18n.t('marketing_settings.code_de_mesure_pixel', { defaultValue: "Code de mesure (pixel)" }) }</Text>
                        <TextInput value={item.id || ''} editable={canEdit} autoCapitalize="none"
                          accessibilityLabel={i18n.t('marketing_settings.identifiant_du_pixel', { platform: item.label_fr, defaultValue: "Identifiant du pixel {{platform}}" })}
                          onChangeText={(value) => patchChannel(item.channel, { id: value })}
                          placeholder={item.channel === 'google' ? 'G-… ou AW-…' : i18n.t('marketing_settings.identifiant_du_compte', { defaultValue: "Identifiant du compte" })}
                          placeholderTextColor={colors.textMuted} style={input} />
{item.id && !validPixelId(item.channel, item.id) ? (
                          <Text style={{ color: colors.danger || '#c0392b', fontSize: FontSize.sm, fontWeight: '700' }}>
                            Ce code n’est pas valide. {item.manual_guide?.format_fr}
                          </Text>
                        ) : null}
                        <Text style={muted}>{i18n.t('marketing_settings.pays_ou_montrer_vos_publicites', { defaultValue: "Pays où montrer vos publicités" }) }</Text>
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
                            {validPixelId(item.channel, item.id) ? i18n.t('marketing_settings.activer_la_mesure_sur_ma_boutique', { defaultValue: "Activer la mesure sur ma boutique" }) : i18n.t('marketing_settings.collez_un_code_valide_pour_activer', { defaultValue: "Collez un code valide pour activer" })}
                          </Text>
                          <Switch value={Boolean(item.enabled) && validPixelId(item.channel, item.id)} disabled={!canEdit || !validPixelId(item.channel, item.id)}
                            accessibilityLabel={i18n.t('marketing_settings.activer_sur_ma_boutique', { platform: item.label_fr, defaultValue: "Activer {{platform}} sur ma boutique" })}
                            onValueChange={(value) => patchChannel(item.channel, { enabled: value })} />
                        </View>
                        {item.feed_url ? <>
                          <TouchableOpacity accessibilityRole="button" style={button}
                            onPress={() => { void Share.share({ message: item.feed_url }); }}>
                            <Text style={{ color: colors.text, fontWeight: '700' }}>{i18n.t('marketing_settings.partager_le_lien_du_catalogue', { defaultValue: "Partager le lien du catalogue" }) }</Text>
                          </TouchableOpacity>
                          <TouchableOpacity accessibilityRole="button" disabled={!canEdit || busy}
                            style={{ minHeight: 48, alignItems: 'center', justifyContent: 'center' }}
                            onPress={() => void act(() => ecommerce.regenerateMarketingFeed(), i18n.t('marketing_settings.catalogue_regenere_partagez_le_nouveau_lien', { defaultValue: "Catalogue régénéré : partagez le nouveau lien." }))}>
                            <Text style={{ color: colors.textMuted, fontWeight: '700' }}>{i18n.t('marketing_settings.regenerer_le_catalogue', { defaultValue: "Régénérer le catalogue" }) }</Text>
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
            <Text style={label}>{i18n.t('marketing_settings.paniers_abandonnes', { defaultValue: "Paniers abandonnés" }) }</Text>
            <Text style={muted}>{i18n.t('marketing_settings.relancer_les_clients_qui_nont_pas_termine_leur_commande', { defaultValue: "Relancer les clients qui n’ont pas terminé leur commande." }) }</Text>
          </View>
          <Text style={{ color: colors.textMuted, fontSize: FontSize.sm, fontWeight: '800' }}>
            {draft.abandoned.enabled ? openCarts.length ? i18n.t('marketing_settings.activees_en_attente', { count: openCarts.length, defaultValue: "Activées · {{count}} en attente" }) : i18n.t('marketing_settings.activees', { defaultValue: "Activées" }) : i18n.t('marketing_settings.desactivees', { defaultValue: "Désactivées" })}
          </Text>
        </View>
        <TouchableOpacity accessibilityRole="button" accessibilityState={{ expanded: openSection === 'abandoned' }}
          style={openSection === 'abandoned' ? button : primary}
          onPress={() => setOpenSection(openSection === 'abandoned' ? null : 'abandoned')}>
          <Text style={{ color: openSection === 'abandoned' ? colors.text : '#fff', fontWeight: '800' }}>
            {openSection === 'abandoned' ? i18n.t('common.close', { defaultValue: "Fermer" }) : 'Configurer'}
          </Text>
        </TouchableOpacity>
        {openSection === 'abandoned' ? (
          <View style={{ gap: Spacing.sm }}>
            <Text style={muted}>{i18n.t('marketing_settings.clients_consentants_seulement_arret_des_la_commande_stop', { defaultValue: "Clients consentants seulement. Arrêt dès la commande, STOP respecté." }) }</Text>
            {([
              ['enabled', i18n.t('marketing_settings.activer_les_relances', { defaultValue: "Activer les relances" })],
              ['email', i18n.t('marketing_settings.par_e_mail', { defaultValue: "Par e-mail" })],
              ['whatsapp', i18n.t('marketing_settings.par_whatsapp_depuis_mon_numero', { defaultValue: "Par WhatsApp (depuis mon numéro)" })],
            ] as const).map(([key, text]) => (
              <View key={key} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', opacity: key !== 'enabled' && !draft.abandoned.enabled ? 0.5 : 1 }}>
                <Text style={[muted, { flex: 1 }]}>{text}</Text>
                <Switch value={Boolean(draft.abandoned[key]) && (key === 'enabled' || Boolean(draft.abandoned.enabled))}
                  disabled={!canEdit || (key !== 'enabled' && !draft.abandoned.enabled)}
                  accessibilityLabel={text}
                  onValueChange={(value) => setDraft({ ...draft, abandoned: { ...draft.abandoned, [key]: value } })} />
              </View>
            ))}
            <Text style={muted}>{i18n.t('marketing_settings.delai_avant_relance_heures', { defaultValue: "Délai avant relance (heures)" }) }</Text>
            <TextInput value={String(draft.abandoned.delay_hours)} editable={canEdit && draft.abandoned.enabled}
              keyboardType="numeric" accessibilityLabel={i18n.t('marketing_settings.delai_avant_relance_en_heures', { defaultValue: "Délai avant relance en heures" })}
              onChangeText={(value) => setDraft({ ...draft, abandoned: { ...draft.abandoned, delay_hours: Math.min(168, Math.max(1, Number(value) || 1)) } })}
              style={input} />
            <Text style={muted}>{i18n.t('marketing_settings.relances_maximum_par_panier_1_a_3', { defaultValue: "Relances maximum par panier (1 à 3)" }) }</Text>
            <TextInput value={String(draft.abandoned.max_reminders)} editable={canEdit && draft.abandoned.enabled}
              keyboardType="numeric" accessibilityLabel={i18n.t('marketing_settings.relances_maximum_par_panier', { defaultValue: "Relances maximum par panier" })}
              onChangeText={(value) => setDraft({ ...draft, abandoned: { ...draft.abandoned, max_reminders: Math.min(3, Math.max(1, Number(value) || 1)) } })}
              style={input} />
            <TouchableOpacity accessibilityRole="button" disabled={!canEdit || busy || !draft.abandoned.enabled}
              style={[button, { opacity: !canEdit || busy || !draft.abandoned.enabled ? 0.5 : 1 }]}
              onPress={() => void act(() => ecommerce.dispatchAbandonedCarts(), i18n.t('marketing_settings.relances_dues_traitees', { defaultValue: "Relances dues traitées." }))}>
              <Text style={{ color: colors.text, fontWeight: '700' }}>{i18n.t('marketing_settings.envoyer_les_relances_dues_maintenant', { defaultValue: "Envoyer les relances dues maintenant" }) }</Text>
            </TouchableOpacity>
            {openCarts.map((cart: any) => (
              <View key={cart.cart_id} style={{ gap: Spacing.xs, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: Spacing.sm }}>
                <Text style={{ color: colors.text, fontWeight: '700' }}>{cart.customer_name || i18n.t('common.customer', { defaultValue: "Client" })} · {cart.total_amount} {cart.currency}</Text>
                <Text style={muted}>{(cart.items || []).map((entry: any) => `${entry.product_name} x${entry.quantity}`).join(', ')}</Text>
                <Text style={muted}>Relances envoyées : {cart.reminders_sent}</Text>
                {cart.whatsapp_link ? <>
                  <TouchableOpacity accessibilityRole="button" style={button}
                    onPress={() => { void Linking.openURL(cart.whatsapp_link); }}>
                    <Text style={{ color: colors.text, fontWeight: '700' }}>{i18n.t('marketing_settings.relancer_sur_whatsapp', { defaultValue: "Relancer sur WhatsApp" }) }</Text>
                  </TouchableOpacity>
                  <TouchableOpacity accessibilityRole="button" disabled={!canEdit || busy}
                    style={{ minHeight: 48, alignItems: 'center', justifyContent: 'center' }}
                    onPress={() => void act(() => ecommerce.markAbandonedWhatsappSent(cart.cart_id), i18n.t('marketing_settings.relance_whatsapp_notee', { defaultValue: "Relance WhatsApp notée." }))}>
                    <Text style={{ color: colors.textMuted, fontWeight: '700' }}>{i18n.t('marketing_settings.marquer_comme_envoyee', { defaultValue: "Marquer comme envoyée" }) }</Text>
                  </TouchableOpacity>
                </> : null}
              </View>
            ))}
          </View>
        ) : null}
      </View>

      <View style={{ borderWidth: 1, borderColor: colors.border, borderRadius: BorderRadius.lg || BorderRadius.md, padding: Spacing.md, gap: Spacing.sm }}>
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <Text style={label}>{i18n.t('marketing_settings.campagnes_guidees', { defaultValue: "Campagnes guidées" }) }</Text>
          <Text style={muted}>{i18n.t('marketing_settings.preparer_une_publicite_puis_la_lancer_sur_la_plateforme', { defaultValue: "Préparer une publicité, puis la lancer sur la plateforme." }) }</Text>
        </View>
        <TouchableOpacity accessibilityRole="button" accessibilityState={{ expanded: openSection === 'campaigns' }}
          style={openSection === 'campaigns' ? button : primary}
          onPress={() => setOpenSection(openSection === 'campaigns' ? null : 'campaigns')}>
          <Text style={{ color: openSection === 'campaigns' ? colors.text : '#fff', fontWeight: '800' }}>
            {openSection === 'campaigns' ? i18n.t('common.close', { defaultValue: "Fermer" }) : i18n.t('marketing_settings.preparer_une_campagne', { defaultValue: "Préparer une campagne" })}
          </Text>
        </TouchableOpacity>
        {openSection === 'campaigns' ? <AdsCampaignsCard canEdit={canEdit} onFeedback={onFeedback} /> : null}
      </View>

      <TouchableOpacity accessibilityRole="button"
        style={{ minHeight: 48, alignItems: 'center', justifyContent: 'center' }}
        onPress={() => router.push({ pathname: '/(tabs)/orders', params: { view: 'stats' } })}>
        <Text style={{ color: colors.primary, fontWeight: '800' }}>{i18n.t('marketing_settings.voir_mes_statistiques', { defaultValue: "Voir mes statistiques" }) }</Text>
      </TouchableOpacity>

      {JSON.stringify(draft) !== JSON.stringify(report.settings) ? (
        <TouchableOpacity accessibilityRole="button" disabled={!canEdit || busy} style={primary}
          onPress={() => void save()}>
          <Text style={{ color: '#fff', fontWeight: '800' }}>{i18n.t('marketing_settings.enregistrer_les_modifications', { defaultValue: "Enregistrer les modifications" }) }</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}
