import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, Image, Linking, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../contexts/ThemeContext';
import { BorderRadius, FontSize, Spacing } from '../constants/theme';
import { ecommerce } from '../services/api';

type Props = {
  canEdit: boolean;
  onFeedback: (message: string, tone?: 'success' | 'error') => void;
  onOpenConnections?: (provider?: string) => void;
};

export default function AdsCampaignsCard({ canEdit, onFeedback, onOpenConnections }: Props) {
  const { colors } = useTheme();
  const [data, setData] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [syncBusy, setSyncBusy] = useState(false);
  const [actionId, setActionId] = useState<string | null>(null);
  const [showComposer, setShowComposer] = useState(true);
  const [showMoreCountries, setShowMoreCountries] = useState(false);
  const [form, setForm] = useState({
    provider: 'facebook',
    objective: 'whatsapp_messages',
    product_id: '',
    headline: '',
    primary_text: '',
    budget_amount: '',
    budget_type: 'daily',
    duration_days: '7',
    target_countries: '',
    target_city: '',
  });

  const load = useCallback(async () => {
    try {
      const result = await ecommerce.getAdsCampaigns();
      setData(result);
      setForm((current) => {
        const firstProd = result.products?.[0];
        const nextProdId = current.product_id || firstProd?.product_id || '';
        const matchedProd = (result.products || []).find((p: any) => p.product_id === nextProdId) || firstProd;
        return {
          ...current,
          product_id: nextProdId,
          headline: current.headline || (matchedProd?.name ? String(matchedProd.name).slice(0, 80) : ''),
          target_countries: current.target_countries || result.options?.country_code || 'FR',
        };
      });
    } catch (error: any) {
      onFeedback(error?.message || 'Publicités indisponibles.', 'error');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => { void load(); }, [load]);

  const providers = useMemo(() => data?.options?.providers || [], [data]);
  const provider = useMemo(
    () => providers.find((item: any) => item.provider === form.provider) || providers[0],
    [providers, form.provider],
  );
  const selectedProduct = useMemo(
    () => (data?.products || []).find((item: any) => item.product_id === form.product_id) || data?.products?.[0] || null,
    [data, form.product_id],
  );

  const label = { color: colors.text, fontSize: FontSize.sm, fontWeight: '700' as const };
  const muted = { color: colors.textMuted, fontSize: FontSize.xs, lineHeight: 18 };
  const input = {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: BorderRadius.md,
    paddingHorizontal: Spacing.sm,
    paddingVertical: 10,
    color: colors.text,
    backgroundColor: colors.card,
    marginTop: 4,
    fontSize: FontSize.sm,
  };
  const button = {
    minHeight: 42,
    borderRadius: BorderRadius.md,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    paddingHorizontal: Spacing.md,
    flexDirection: 'row' as const,
    gap: 6,
  };

  if (!data) {
    return (
      <View style={{ padding: Spacing.md, alignItems: 'center', gap: Spacing.xs }}>
        <ActivityIndicator color={colors.primary} />
        <Text style={muted}>Chargement de votre espace publicitaire…</Text>
      </View>
    );
  }

  const isWhatsApp = form.provider === 'whatsapp';
  const isApiChannel = !isWhatsApp;
  const canPublishDirect = Boolean(isApiChannel && provider?.api_creation?.can_create_api);
  const providerName = provider?.label_fr || 'la plateforme';
  const budgetValue = Number(form.budget_amount.replace(',', '.')) || 0;
  const durationValue = Number(form.duration_days) || 0;
  const totalBudget = form.budget_type === 'daily' ? budgetValue * durationValue : budgetValue;
  const hasPublishedExternal = (data.drafts || []).some(
    (d: any) => Boolean(d.external_campaign_id || d.meta_campaign_id || d.tiktok_campaign_id || d.google_campaign_id),
  );

  const patch = (values: Partial<typeof form>) => setForm((current) => ({ ...current, ...values }));

  const handleGenerateAiCopy = async () => {
    if (!form.product_id || aiBusy) return;
    setAiBusy(true);
    try {
      const res = await ecommerce.generateAdsCopy({
        product_id: form.product_id,
        provider: form.provider,
        objective: form.objective,
      });
      patch({
        headline: res.headline || form.headline,
        primary_text: res.primary_text || form.primary_text,
      });
      onFeedback('Texte publicitaire généré à partir de votre produit.');
    } catch (error: any) {
      onFeedback(error?.message || 'Impossible de générer le texte.', 'error');
    } finally {
      setAiBusy(false);
    }
  };

  const saveAndPublish = async (mode: 'draft' | 'publish_active' | 'publish_paused') => {
    if (!form.product_id) {
      onFeedback('Choisissez un produit publié de votre boutique.', 'error');
      return;
    }
    if (!isWhatsApp && !form.budget_amount.trim()) {
      onFeedback('Indiquez votre budget pour cette campagne.', 'error');
      return;
    }
    if (!isWhatsApp && !form.duration_days.trim()) {
      onFeedback('Choisissez la durée de diffusion.', 'error');
      return;
    }
    setBusy(true);
    try {
      const created = await ecommerce.createAdsCampaignDraft({
        provider: form.provider,
        objective: form.objective,
        product_id: form.product_id,
        headline: form.headline.trim() || null,
        primary_text: form.primary_text.trim() || null,
        budget_amount: isWhatsApp ? 0 : Number(form.budget_amount.replace(',', '.')),
        budget_type: isWhatsApp ? 'total' : form.budget_type,
        duration_days: isWhatsApp ? 1 : Number(form.duration_days),
        target_countries: form.target_countries.split(/[,\s]+/).filter(Boolean),
        target_city: form.target_city.trim() || null,
      });

      if (mode === 'publish_active' || mode === 'publish_paused') {
        const activateNow = mode === 'publish_active';
        await ecommerce.publishMetaCampaign(created.draft_id, activateNow);
        onFeedback(
          activateNow
            ? `Publicité lancée en direct sur ${providerName}.`
            : `Campagne créée en pause sur ${providerName}.`,
        );
      } else if (isWhatsApp && created.open_url) {
        void Linking.openURL(created.open_url);
        onFeedback('Annonce prête sur WhatsApp.');
      } else {
        onFeedback('Campagne enregistrée.');
      }
      await load();
    } catch (error: any) {
      onFeedback(error?.message || 'Impossible de créer la campagne.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const toggleCampaignStatus = async (draft: any) => {
    const isPublished = Boolean(draft.external_campaign_id || draft.meta_campaign_id || draft.tiktok_campaign_id || draft.google_campaign_id);
    if (!isPublished || actionId) return;
    const nextStatus = draft.status === 'active' ? 'PAUSED' : 'ACTIVE';
    setActionId(draft.draft_id);
    try {
      await ecommerce.setMetaCampaignStatus(draft.draft_id, nextStatus);
      onFeedback(
        nextStatus === 'ACTIVE'
          ? `Campagne relancée sur ${draft.provider_label_fr}.`
          : `Campagne mise en pause sur ${draft.provider_label_fr}.`,
      );
      await load();
    } catch (error: any) {
      onFeedback(error?.message || 'Impossible de modifier le statut.', 'error');
    } finally {
      setActionId(null);
    }
  };

  const removeCampaign = (draft: any) => {
    const isPublished = Boolean(draft.external_campaign_id || draft.meta_campaign_id || draft.tiktok_campaign_id || draft.google_campaign_id);
    Alert.alert(
      'Supprimer cette campagne ?',
      isPublished
        ? `« ${draft.name} » sera d’abord mise en pause sur ${draft.provider_label_fr} avant suppression.`
        : `Supprimer « ${draft.name} » ?`,
      [
        { text: 'Annuler', style: 'cancel' },
        {
          text: 'Supprimer',
          style: 'destructive',
          onPress: () => void (async () => {
            setActionId(draft.draft_id);
            try {
              await ecommerce.deleteAdsCampaignDraft(draft.draft_id);
              onFeedback('Campagne supprimée.');
              await load();
            } catch (error: any) {
              onFeedback(error?.message || 'Suppression impossible.', 'error');
            } finally {
              setActionId(null);
            }
          })(),
        },
      ],
    );
  };

  const syncInsights = async () => {
    if (syncBusy) return;
    setSyncBusy(true);
    try {
      const res = await ecommerce.syncMetaCampaignInsights();
      setData((prev: any) => (prev ? { ...prev, drafts: res.drafts } : prev));
      onFeedback(`Performances actualisées (${res.synced}).`);
    } catch (error: any) {
      onFeedback(error?.message || 'Actualisation impossible.', 'error');
    } finally {
      setSyncBusy(false);
    }
  };

  const shopCurrency = data.options?.currency || data.drafts?.[0]?.currency || '';
  const suggestedCountries: Array<{ code: string; label_fr: string }> =
    (data.options?.suggested_countries && data.options.suggested_countries.length > 0)
      ? data.options.suggested_countries
      : [{ code: data.options?.country_code || 'FR', label_fr: data.options?.country_code || 'France' }];
  const availableCountries: Array<{ code: string; label_fr: string }> =
    data.options?.available_countries || suggestedCountries;
  const selectedCountryCodes = form.target_countries.split(/[,\s]+/).filter(Boolean);
  const displayedCountries = [
    ...suggestedCountries,
    ...selectedCountryCodes
      .filter((code) => !suggestedCountries.some((c) => c.code === code))
      .map((code) => availableCountries.find((c) => c.code === code) || { code, label_fr: code }),
  ];
  const addableCountries = availableCountries.filter((c) => !selectedCountryCodes.includes(c.code));
  const exampleCity = data.options?.example_city || 'Paris';
  const budgetPlaceholder = data.options?.budget_placeholder || 'Ex. 15';

  const toggleCountry = (code: string) => {
    const exists = selectedCountryCodes.includes(code);
    patch({
      target_countries: exists
        ? selectedCountryCodes.filter((c) => c !== code).join(',')
        : [...selectedCountryCodes, code].join(','),
    });
  };

  return (
    <View style={{ gap: Spacing.md }}>
      {isApiChannel && (
        <View style={{
          padding: Spacing.md,
          borderRadius: BorderRadius.md,
          borderWidth: 1,
          borderColor: canPublishDirect ? (colors.success || '#10b981') + '55' : colors.info + '55',
          backgroundColor: canPublishDirect ? (colors.success || '#10b981') + '12' : colors.info + '12',
          gap: 6,
        }}>
          <Text style={label}>
            {canPublishDirect
              ? `${providerName} connecté · Lancement direct actif`
              : `Connectez ${providerName} pour publier et piloter en 1 clic`}
          </Text>
          <Text style={muted}>
            {canPublishDirect
              ? `Vos publicités ${providerName} sont créées directement sur votre compte publicitaire.`
              : (provider?.api_creation?.reasons_fr?.[0] || `Connectez votre compte ${providerName} dans Comptes & Pixels.`)}
          </Text>
          {!canPublishDirect && onOpenConnections ? (
            <TouchableOpacity
              accessibilityRole="button"
              onPress={() => onOpenConnections(provider?.connection_provider || 'meta')}
              style={[button, { backgroundColor: colors.primary, borderColor: colors.primary, alignSelf: 'flex-start', minHeight: 36, marginTop: 4 }]}
            >
              <Text style={{ color: '#fff', fontSize: FontSize.xs, fontWeight: '800' }}>Comptes & Pixels</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      )}

      {/* Créateur */}
      <View style={{ borderWidth: 1, borderColor: colors.border, borderRadius: BorderRadius.lg || BorderRadius.md, padding: Spacing.md, gap: Spacing.sm }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <Text style={[label, { fontSize: FontSize.md }]}>Nouvelle publicité</Text>
          {(data.drafts || []).length > 0 ? (
            <TouchableOpacity onPress={() => setShowComposer((v) => !v)}>
              <Text style={{ color: colors.primary, fontSize: FontSize.xs, fontWeight: '700' }}>
                {showComposer ? 'Réduire' : 'Déplier'}
              </Text>
            </TouchableOpacity>
          ) : null}
        </View>

        {showComposer ? (
          <View style={{ gap: Spacing.sm }}>
            <Text style={muted}>1. Canal de diffusion</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              {providers.map((item: any) => {
                const selected = form.provider === item.provider;
                const unavailable = item.availability?.status === 'unavailable';
                return (
                  <TouchableOpacity
                    key={item.provider}
                    disabled={!canEdit || unavailable}
                    onPress={() => patch({ provider: item.provider, objective: item.objectives?.[0]?.id || '' })}
                    style={{
                      paddingHorizontal: 12,
                      paddingVertical: 8,
                      borderRadius: BorderRadius.md,
                      borderWidth: 1,
                      borderColor: selected ? colors.primary : colors.border,
                      backgroundColor: selected ? colors.primary : colors.card,
                      opacity: unavailable ? 0.4 : 1,
                    }}
                  >
                    <Text style={{ color: selected ? '#fff' : colors.text, fontSize: FontSize.xs, fontWeight: '700' }}>
                      {item.label_fr}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <Text style={muted}>2. Objectif</Text>
            <View style={{ gap: 6 }}>
              {(provider?.objectives || []).map((item: any) => {
                const selected = form.objective === item.id;
                return (
                  <TouchableOpacity
                    key={item.id}
                    disabled={!canEdit}
                    onPress={() => patch({ objective: item.id })}
                    style={[button, { justifyContent: 'flex-start' }, selected && { backgroundColor: colors.primary + '18', borderColor: colors.primary }]}
                  >
                    <Ionicons name={selected ? 'radio-button-on' : 'radio-button-off'} size={16} color={selected ? colors.primary : colors.textMuted} />
                    <Text style={{ color: colors.text, fontSize: FontSize.xs, fontWeight: '700' }}>{item.fr}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <Text style={muted}>3. Produit à promouvoir</Text>
            <View style={{ gap: 6 }}>
              {(data.products || []).slice(0, 12).map((item: any) => {
                const selected = form.product_id === item.product_id;
                return (
                  <TouchableOpacity
                    key={item.product_id}
                    disabled={!canEdit}
                    onPress={() => patch({ product_id: item.product_id, headline: String(item.name || '').slice(0, 80) })}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 10,
                      padding: 8,
                      borderRadius: BorderRadius.md,
                      borderWidth: 1,
                      borderColor: selected ? colors.primary : colors.border,
                      backgroundColor: selected ? colors.primary + '14' : colors.card,
                    }}
                  >
                    {item.image ? (
                      <Image source={{ uri: item.image }} style={{ width: 38, height: 38, borderRadius: 8, backgroundColor: colors.border }} />
                    ) : (
                      <View style={{ width: 38, height: 38, borderRadius: 8, backgroundColor: colors.border, alignItems: 'center', justifyContent: 'center' }}>
                        <Ionicons name="pricetag-outline" size={16} color={colors.textMuted} />
                      </View>
                    )}
                    <View style={{ flex: 1 }}>
                      <Text numberOfLines={1} style={{ color: colors.text, fontSize: FontSize.xs, fontWeight: '700' }}>
                        {item.name}{item.available ? '' : ' (rupture)'}
                      </Text>
                      <Text style={muted}>{item.selling_price}</Text>
                    </View>
                  </TouchableOpacity>
                );
              })}
            </View>

            {/* Texte de l'annonce + IA */}
            <View style={{ padding: Spacing.sm, borderRadius: BorderRadius.md, borderWidth: 1, borderColor: colors.border, gap: 8 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Text style={label}>4. Texte de l’annonce</Text>
                <TouchableOpacity
                  disabled={!canEdit || !form.product_id || aiBusy}
                  onPress={() => void handleGenerateAiCopy()}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999, backgroundColor: colors.primary + '18' }}
                >
                  <Ionicons name="sparkles-outline" size={14} color={colors.primary} />
                  <Text style={{ color: colors.primary, fontSize: 11, fontWeight: '800' }}>
                    {aiBusy ? 'Rédaction…' : 'Rédiger avec l’IA'}
                  </Text>
                </TouchableOpacity>
              </View>
              <TextInput
                value={form.headline}
                editable={canEdit}
                maxLength={120}
                placeholder={selectedProduct?.name || 'Titre accrocheur'}
                placeholderTextColor={colors.textMuted}
                onChangeText={(v) => patch({ headline: v })}
                style={input}
              />
              <TextInput
                value={form.primary_text}
                editable={canEdit}
                multiline
                maxLength={1000}
                placeholder="Texte principal de votre publicité…"
                placeholderTextColor={colors.textMuted}
                onChangeText={(v) => patch({ primary_text: v })}
                style={[input, { minHeight: 72, textAlignVertical: 'top' }]}
              />
            </View>

            {!isWhatsApp ? (
              <>
                <Text style={muted}>5. Budget ({shopCurrency || provider?.label_fr}) *</Text>
                <TextInput
                  value={form.budget_amount}
                  editable={canEdit}
                  keyboardType="decimal-pad"
                  placeholder={budgetPlaceholder}
                  placeholderTextColor={colors.textMuted}
                  onChangeText={(value) => patch({ budget_amount: value })}
                  style={input}
                />
                <View style={{ flexDirection: 'row', gap: 6 }}>
                  {([
                    { id: 'daily', label: 'Par jour' },
                    { id: 'total', label: 'Total campagne' },
                  ] as const).map((b) => (
                    <TouchableOpacity
                      key={b.id}
                      onPress={() => patch({ budget_type: b.id })}
                      style={[button, { flex: 1 }, form.budget_type === b.id && { backgroundColor: colors.primary, borderColor: colors.primary }]}
                    >
                      <Text style={{ color: form.budget_type === b.id ? '#fff' : colors.text, fontSize: FontSize.xs, fontWeight: '700' }}>{b.label}</Text>
                    </TouchableOpacity>
                  ))}
                </View>

                <Text style={muted}>Durée de diffusion</Text>
                <View style={{ flexDirection: 'row', gap: 6 }}>
                  {[3, 7, 14, 30].map((days) => {
                    const active = form.duration_days === String(days);
                    return (
                      <TouchableOpacity
                        key={days}
                        onPress={() => patch({ duration_days: String(days) })}
                        style={[button, { flex: 1, paddingHorizontal: 0 }, active && { backgroundColor: colors.primary, borderColor: colors.primary }]}
                      >
                        <Text style={{ color: active ? '#fff' : colors.text, fontSize: FontSize.xs, fontWeight: '700' }}>{days} j</Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                {totalBudget > 0 && durationValue > 0 ? (
                  <Text style={muted}>
                    Total sur {durationValue} j : {totalBudget.toLocaleString()} {shopCurrency} (payé directement à {provider?.label_fr}).
                  </Text>
                ) : null}
              </>
            ) : null}

            <Text style={muted}>Pays ciblés</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              {displayedCountries.map((country) => {
                const selected = selectedCountryCodes.includes(country.code);
                return (
                  <TouchableOpacity
                    key={country.code}
                    disabled={!canEdit}
                    onPress={() => toggleCountry(country.code)}
                    style={{
                      paddingHorizontal: 12,
                      paddingVertical: 8,
                      borderRadius: BorderRadius.md,
                      borderWidth: 1,
                      borderColor: selected ? colors.primary : colors.border,
                      backgroundColor: selected ? colors.primary : colors.card,
                    }}
                  >
                    <Text style={{ color: selected ? '#fff' : colors.text, fontSize: FontSize.xs, fontWeight: '700' }}>
                      {country.label_fr}
                    </Text>
                  </TouchableOpacity>
                );
              })}
              {canEdit && addableCountries.length > 0 ? (
                <TouchableOpacity
                  onPress={() => setShowMoreCountries((v) => !v)}
                  style={{
                    paddingHorizontal: 12,
                    paddingVertical: 8,
                    borderRadius: BorderRadius.md,
                    borderWidth: 1,
                    borderColor: colors.border,
                    backgroundColor: colors.card,
                  }}
                >
                  <Text style={{ color: colors.primary, fontSize: FontSize.xs, fontWeight: '700' }}>
                    {showMoreCountries ? 'Fermer la liste' : '+ Autre pays'}
                  </Text>
                </TouchableOpacity>
              ) : null}
            </View>

            {showMoreCountries && addableCountries.length > 0 ? (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, padding: 8, borderRadius: BorderRadius.md, borderWidth: 1, borderColor: colors.border }}>
                {addableCountries.map((country) => (
                  <TouchableOpacity
                    key={country.code}
                    onPress={() => {
                      toggleCountry(country.code);
                      setShowMoreCountries(false);
                    }}
                    style={{
                      paddingHorizontal: 10,
                      paddingVertical: 6,
                      borderRadius: BorderRadius.md,
                      borderWidth: 1,
                      borderColor: colors.border,
                      backgroundColor: colors.card,
                    }}
                  >
                    <Text style={{ color: colors.text, fontSize: 11, fontWeight: '600' }}>
                      + {country.label_fr}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            ) : null}

            <TextInput
              value={form.target_city}
              editable={canEdit}
              placeholder={`Ville (facultatif, ex. ${exampleCity}…)`}
              placeholderTextColor={colors.textMuted}
              onChangeText={(value) => patch({ target_city: value })}
              style={input}
            />

            {canPublishDirect ? (
              <View style={{ gap: 8, marginTop: 4 }}>
                <TouchableOpacity
                  accessibilityRole="button"
                  disabled={!canEdit || busy || !form.product_id}
                  style={[button, { backgroundColor: colors.primary, borderColor: colors.primary, minHeight: 48 }]}
                  onPress={() => void saveAndPublish('publish_active')}
                >
                  <Ionicons name="rocket-outline" size={18} color="#fff" />
                  <Text style={{ color: '#fff', fontWeight: '800' }}>
                    {busy ? `Publication sur ${providerName}…` : `Lancer sur ${providerName}`}
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  accessibilityRole="button"
                  disabled={!canEdit || busy || !form.product_id}
                  style={button}
                  onPress={() => void saveAndPublish('publish_paused')}
                >
                  <Text style={{ color: colors.text, fontSize: FontSize.xs, fontWeight: '700' }}>Créer en pause sur {providerName}</Text>
                </TouchableOpacity>
              </View>
            ) : (
              <TouchableOpacity
                accessibilityRole="button"
                disabled={!canEdit || busy || !form.product_id}
                style={[button, { backgroundColor: colors.primary, borderColor: colors.primary, minHeight: 48, marginTop: 4 }]}
                onPress={() => void saveAndPublish('draft')}
              >
                <Ionicons name={isWhatsApp ? 'logo-whatsapp' : 'checkmark-circle-outline'} size={18} color="#fff" />
                <Text style={{ color: '#fff', fontWeight: '800' }}>
                  {busy
                    ? 'Enregistrement…'
                    : isWhatsApp
                      ? 'Partager sur WhatsApp'
                      : `Enregistrer la campagne ${provider?.label_fr}`}
                </Text>
              </TouchableOpacity>
            )}
          </View>
        ) : null}
      </View>

      {/* Liste des campagnes */}
      {(data.drafts || []).length > 0 ? (
        <View style={{ gap: Spacing.sm }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <Text style={label}>Mes campagnes ({data.drafts.length})</Text>
            {hasPublishedExternal ? (
              <TouchableOpacity disabled={syncBusy} onPress={() => void syncInsights()} style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                <Ionicons name="refresh-outline" size={15} color={colors.primary} />
                <Text style={{ color: colors.primary, fontSize: FontSize.xs, fontWeight: '700' }}>
                  {syncBusy ? 'Actualisation…' : 'Actualiser les stats'}
                </Text>
              </TouchableOpacity>
            ) : null}
          </View>

          {(data.drafts || []).map((draft: any) => {
            const isRowBusy = actionId === draft.draft_id;
            const isPublishedExternal = Boolean(
              draft.external_campaign_id || draft.meta_campaign_id || draft.tiktok_campaign_id || draft.google_campaign_id,
            );
            const canPublishDraftNow = !isPublishedExternal && draft.provider !== 'whatsapp' && draft.api_creation?.can_create_api;
            const insights = draft.platform_insights || draft.meta_insights;
            const statusColor = draft.status === 'active'
              ? (colors.success || '#10b981')
              : draft.status === 'paused'
                ? colors.warning
                : colors.textMuted;
            const statusLabel = draft.status === 'active' ? 'Active' : draft.status === 'paused' ? 'En pause' : 'Prête';

            return (
              <View key={draft.draft_id} style={{ borderWidth: 1, borderColor: colors.border, borderRadius: BorderRadius.md, padding: Spacing.md, gap: 8 }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                  <View style={{ flex: 1 }}>
                    <Text style={label} numberOfLines={1}>{draft.name}</Text>
                    <Text style={muted}>
                      {draft.provider_label_fr} · {draft.product_name}
                      {draft.provider !== 'whatsapp' ? ` · ${draft.budget_amount} ${draft.currency}${draft.budget_type === 'daily' ? '/j' : ''} · ${draft.duration_days} j` : ''}
                    </Text>
                  </View>
                  <View style={{ paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, backgroundColor: statusColor + '20' }}>
                    <Text style={{ color: statusColor, fontSize: 11, fontWeight: '800' }}>{statusLabel}</Text>
                  </View>
                </View>

                {insights ? (
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingTop: 6, borderTopWidth: 1, borderTopColor: colors.border }}>
                    <View style={{ flex: 1, minWidth: 90 }}>
                      <Text style={muted}>Dépensé</Text>
                      <Text style={label}>{insights.spend} {draft.currency}</Text>
                    </View>
                    <View style={{ flex: 1, minWidth: 90 }}>
                      <Text style={muted}>Impressions</Text>
                      <Text style={label}>{insights.impressions}</Text>
                    </View>
                    <View style={{ flex: 1, minWidth: 70 }}>
                      <Text style={muted}>Clics</Text>
                      <Text style={label}>{insights.clicks}</Text>
                    </View>
                  </View>
                ) : null}

                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  {isPublishedExternal && canEdit ? (
                    <TouchableOpacity
                      disabled={isRowBusy}
                      onPress={() => void toggleCampaignStatus(draft)}
                      style={[button, { flex: 1, minHeight: 38 }]}
                    >
                      <Ionicons name={draft.status === 'active' ? 'pause-outline' : 'play-outline'} size={15} color={colors.text} />
                      <Text style={{ color: colors.text, fontSize: FontSize.xs, fontWeight: '700' }}>
                        {draft.status === 'active' ? 'Pause' : 'Relancer'}
                      </Text>
                    </TouchableOpacity>
                  ) : null}

                  {canPublishDraftNow && canEdit ? (
                    <TouchableOpacity
                      disabled={isRowBusy}
                      onPress={() => void (async () => {
                        setActionId(draft.draft_id);
                        try {
                          await ecommerce.publishMetaCampaign(draft.draft_id, true);
                          onFeedback(`Campagne publiée sur ${draft.provider_label_fr}.`);
                          await load();
                        } catch (error: any) {
                          onFeedback(error?.message || 'Publication impossible.', 'error');
                        } finally {
                          setActionId(null);
                        }
                      })()}
                      style={[button, { flex: 1, minHeight: 38, backgroundColor: colors.primary, borderColor: colors.primary }]}
                    >
                      <Ionicons name="rocket-outline" size={15} color="#fff" />
                      <Text style={{ color: '#fff', fontSize: FontSize.xs, fontWeight: '800' }}>Publier sur {draft.provider_label_fr}</Text>
                    </TouchableOpacity>
                  ) : null}

                  {draft.open_url ? (
                    <TouchableOpacity
                      onPress={() => void Linking.openURL(draft.open_url)}
                      style={[button, { minHeight: 38 }]}
                    >
                      <Ionicons name="open-outline" size={15} color={colors.text} />
                      <Text style={{ color: colors.text, fontSize: FontSize.xs, fontWeight: '700' }}>Ouvrir</Text>
                    </TouchableOpacity>
                  ) : null}

                  {canEdit ? (
                    <TouchableOpacity
                      disabled={isRowBusy}
                      onPress={() => removeCampaign(draft)}
                      style={[button, { minHeight: 38, paddingHorizontal: 10 }]}
                    >
                      <Ionicons name="trash-outline" size={15} color={colors.danger || '#ef4444'} />
                    </TouchableOpacity>
                  ) : null}
                </View>
              </View>
            );
          })}
        </View>
      ) : null}
    </View>
  );
}
