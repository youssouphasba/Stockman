import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Linking, Share, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useTheme } from '../contexts/ThemeContext';
import { BorderRadius, FontSize, Spacing } from '../constants/theme';
import { ecommerce } from '../services/api';
import i18n from '../services/i18n';

type Props = {
  canEdit: boolean;
  onFeedback: (message: string, tone?: 'success' | 'error') => void;
};

// Campagnes publicitaires guidées : brouillon préparé dans Stockman (produit,
// objectif, budget saisi par le commerçant, durée, zone), puis exporté ou
// ouvert dans la plateforme où il paie directement. Aucun budget proposé,
// aucune création par API tant que les permissions ne sont pas accordées.
export default function AdsCampaignsCard({ canEdit, onFeedback }: Props) {
  const { colors } = useTheme();
  const [data, setData] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({
    provider: 'facebook', objective: 'whatsapp_messages', product_id: '',
    budget_amount: '', budget_type: 'daily', duration_days: '',
    target_countries: '', target_city: '',
  });

  const load = useCallback(async () => {
    try {
      const result = await ecommerce.getAdsCampaigns();
      setData(result);
      setForm((current) => ({
        ...current,
        product_id: current.product_id || result.products?.[0]?.product_id || '',
        target_countries: current.target_countries || result.options?.country_code || '',
      }));
    } catch (error: any) {
      onFeedback(error?.message || i18n.t('ads_campaigns.campagnes_guidees_indisponibles', { defaultValue: "Campagnes guidées indisponibles." }), 'error');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => { void load(); }, [load]);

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

  if (!data) {
    return (
      <View style={{ padding: Spacing.md, alignItems: 'center' }}>
        <ActivityIndicator color={colors.primary} />
        <Text style={[muted, { marginTop: Spacing.sm }]}>{i18n.t('ads_campaigns.chargement_des_campagnes_guidees', { defaultValue: "Chargement des campagnes guidées…" }) }</Text>
      </View>
    );
  }

  const providers = data.options?.providers || [];
  const provider = providers.find((item: any) => item.provider === form.provider) || providers[0];
  const patch = (values: Partial<typeof form>) => setForm((current) => ({ ...current, ...values }));

  const choice = (selected: boolean, text: string, onPress: () => void, disabled = false, hint?: string) => (
    <TouchableOpacity key={text} accessibilityRole="button" accessibilityState={{ selected, disabled }}
      disabled={disabled || !canEdit} onPress={onPress}
      style={[button, selected && { backgroundColor: colors.primary, borderColor: colors.primary },
        { opacity: disabled ? 0.5 : 1, alignItems: 'flex-start' as const, paddingVertical: Spacing.sm }]}>
      <Text style={{ color: selected ? '#fff' : colors.text, fontWeight: '700' }}>{text}</Text>
      {hint ? <Text style={{ color: selected ? '#fff' : colors.textMuted, fontSize: FontSize.sm, marginTop: 2 }}>{hint}</Text> : null}
    </TouchableOpacity>
  );
  const isWhatsApp = form.provider === 'whatsapp';
  const budgetValue = Number(form.budget_amount.replace(',', '.')) || 0;
  const durationValue = Number(form.duration_days) || 0;
  const totalBudget = form.budget_type === 'daily' ? budgetValue * durationValue : budgetValue;

  const create = async () => {
    if (!isWhatsApp && !form.budget_amount.trim()) {
      onFeedback(i18n.t('ads_campaigns.saisissez_votre_budget_stockman_ne_propose_aucun_montant', { defaultValue: "Saisissez votre budget : Stockman ne propose aucun montant à votre place." }), 'error');
      return;
    }
    if (!isWhatsApp && !form.duration_days.trim()) {
      onFeedback(i18n.t('ads_campaigns.saisissez_la_duree_de_la_campagne_en_jours', { defaultValue: "Saisissez la durée de la campagne, en jours." }), 'error');
      return;
    }
    setBusy(true);
    try {
      await ecommerce.createAdsCampaignDraft({
        provider: form.provider, objective: form.objective, product_id: form.product_id,
        budget_amount: Number(form.budget_amount.replace(',', '.')),
        budget_type: form.budget_type, duration_days: Number(form.duration_days),
        target_countries: form.target_countries.split(/[,\s]+/).filter(Boolean),
        target_city: form.target_city.trim() || null,
      });
      onFeedback(i18n.t('ads_campaigns.brouillon_enregistre_rien_nest_depense_ouvrez_la_platefo', { defaultValue: "Brouillon enregistré. Rien n’est dépensé : ouvrez la plateforme pour créer la campagne avec votre compte." }));
      await load();
    } catch (error: any) {
      onFeedback(error?.message || i18n.t('ads_campaigns.brouillon_impossible_a_enregistrer', { defaultValue: "Brouillon impossible à enregistrer." }), 'error');
    } finally { setBusy(false); }
  };

  return (
    <View style={{ gap: Spacing.md }}>
      <Text style={[label, { fontSize: FontSize.md }]}>{i18n.t('ads_campaigns.preparer_une_campagne', { defaultValue: "Préparer une campagne" }) }</Text>
      <Text style={muted}>{data.options?.note_fr}</Text>

      <Text style={muted}>{i18n.t('ads_campaigns.1_ou_vos_clients_vous_voient', { defaultValue: "1. Où vos clients vous voient ?" }) }</Text>
      <View style={{ gap: Spacing.xs }}>
        {providers.map((item: any) => choice(
          form.provider === item.provider,
          item.availability?.status === 'unavailable' ? i18n.t('ads_campaigns.plateforme_indisponible_ici', { platform: item.label_fr, defaultValue: "{{platform}} (indisponible ici)" }) : item.label_fr,
          () => patch({ provider: item.provider, objective: item.objectives?.[0]?.id || '' }),
          item.availability?.status === 'unavailable', item.consequence_fr,
        ))}
      </View>
      <Text style={muted}>{i18n.t('ads_campaigns.2_que_voulez_vous', { defaultValue: "2. Que voulez-vous ?" }) }</Text>
      <View style={{ gap: Spacing.xs }}>
        {(provider?.objectives || []).map((item: any) => choice(
          form.objective === item.id, item.fr, () => patch({ objective: item.id })))}
      </View>
      <Text style={muted}>{i18n.t('ads_campaigns.3_quel_produit', { defaultValue: "3. Quel produit ?" }) }</Text>
      <View style={{ gap: Spacing.xs }}>
        {(data.products || []).slice(0, 20).map((item: any) => choice(
          form.product_id === item.product_id,
          `${item.name}${item.available ? '' : ' (rupture)'}`,
          () => patch({ product_id: item.product_id })))}
      </View>

      {!isWhatsApp ? (<>
      <Text style={muted}>4. Votre budget, payé directement à {provider?.label_fr} *</Text>
      <TextInput value={form.budget_amount} editable={canEdit} keyboardType="decimal-pad"
        placeholder={i18n.t('ads_campaigns.montant_saisi_par_vous', { defaultValue: "Montant saisi par vous" })} placeholderTextColor={colors.textMuted}
        onChangeText={(value) => patch({ budget_amount: value })} style={input} />
      <View style={{ flexDirection: 'row', gap: Spacing.sm }}>
        {choice(form.budget_type === 'daily', i18n.t('ads_campaigns.par_jour', { defaultValue: "Par jour" }), () => patch({ budget_type: 'daily' }))}
        {choice(form.budget_type === 'total', i18n.t('ads_campaigns.total_campagne', { defaultValue: "Total campagne" }), () => patch({ budget_type: 'total' }))}
      </View>
      <Text style={muted}>{i18n.t('ads_campaigns.pendant_combien_de_temps', { defaultValue: "Pendant combien de temps ?" }) }</Text>
      <View style={{ flexDirection: 'row', gap: Spacing.sm, flexWrap: 'wrap' }}>
        {[3, 7, 14, 30].map((days) => choice(form.duration_days === String(days),
          i18n.t('ads_campaigns.jours', { count: days, defaultValue: "{{count}} jours" }), () => patch({ duration_days: String(days) })))}
      </View>
      {totalBudget > 0 && durationValue > 0 ? (
        <Text style={label}>Au total : {totalBudget} pour {durationValue} jour(s), payé à {provider?.label_fr}.</Text>
      ) : null}
      </>) : (
        <Text style={muted}>{i18n.t('ads_campaigns.aucun_budget_vous_partagez_le_produit_le_client_vous_ecr', { defaultValue: "Aucun budget : vous partagez le produit, le client vous écrit sur WhatsApp." }) }</Text>
      )}
      <Text style={muted}>{isWhatsApp ? '4' : '5'}. Où sont vos clients ?</Text>
      <View style={{ flexDirection: 'row', gap: Spacing.sm, flexWrap: 'wrap' }}>
        {[{ code: 'SN', label: i18n.t('ads_campaigns.senegal', { defaultValue: "Sénégal" }) }, { code: 'FR', label: 'France' }].map((country) => {
          const selected = form.target_countries.split(/[,\s]+/).includes(country.code);
          return choice(selected, country.label, () => patch({
            target_countries: selected
              ? form.target_countries.split(/[,\s]+/).filter((code) => code && code !== country.code).join(',')
              : [form.target_countries, country.code].filter(Boolean).join(','),
          }));
        })}
      </View>
      <Text style={muted}>{i18n.t('ads_campaigns.ville_facultative', { defaultValue: "Ville (facultative)" }) }</Text>
      <TextInput value={form.target_city} editable={canEdit}
        onChangeText={(value) => patch({ target_city: value })} style={input} />

      {provider?.availability?.note_fr ? <Text style={muted}>{provider.availability.note_fr}</Text> : null}
      {provider?.api_creation && !provider.api_creation.can_create_api ? (
        <View style={{ gap: Spacing.xs, borderWidth: 1, borderColor: colors.border, borderRadius: BorderRadius.md, padding: Spacing.md }}>
          <Text style={label}>À la fin : brouillon prêt à ouvrir dans {provider?.label_fr}. Vous créez et payez là-bas, rien n’est dépensé ici.</Text>
          {(provider.api_creation.reasons_fr || []).map((reason: string) => (
            <Text key={reason} style={muted}>{reason}</Text>
          ))}
        </View>
      ) : null}

      <TouchableOpacity accessibilityRole="button" disabled={!canEdit || busy || !form.product_id}
        style={[button, { backgroundColor: colors.primary, borderColor: colors.primary }]}
        onPress={() => void create()}>
        <Text style={{ color: '#fff', fontWeight: '800' }}>Préparer mon brouillon {provider?.label_fr}</Text>
      </TouchableOpacity>

      {(data.drafts || []).map((draft: any) => (
        <View key={draft.draft_id} style={{ gap: Spacing.xs, borderWidth: 1, borderColor: colors.border, borderRadius: BorderRadius.md, padding: Spacing.md }}>
          <Text style={label}>{draft.name}</Text>
          <Text style={muted}>
            {draft.provider_label_fr} · {draft.product_name} · budget {draft.budget_amount} {draft.currency}
            {draft.budget_type === 'daily' ? i18n.t('ads_campaigns.par_jour_2', { defaultValue: "par jour" }) : i18n.t('enterprise_screen.au_total', { defaultValue: "au total" })} · {draft.duration_days} jour(s)
            du {draft.start_date} au {draft.end_date} · zone {(draft.target_countries || []).join(', ')}
          </Text>
          <Text style={muted}>Lien du produit : {draft.destination_url}</Text>
          <TouchableOpacity accessibilityRole="button" style={button}
            onPress={() => void Share.share({ message: `${draft.name}\n${draft.destination_url}` })}>
            <Text style={{ color: colors.text, fontWeight: '700' }}>{i18n.t('ads_campaigns.partager_le_brouillon', { defaultValue: "Partager le brouillon" }) }</Text>
          </TouchableOpacity>
          {draft.open_url ? (
            <TouchableOpacity accessibilityRole="button"
              style={[button, { backgroundColor: colors.primary, borderColor: colors.primary }]}
              onPress={() => void Linking.openURL(draft.open_url)}>
              <Text style={{ color: '#fff', fontWeight: '800' }}>Ouvrir {draft.provider_label_fr}</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      ))}
    </View>
  );
}
