import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Switch, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useTheme } from '../contexts/ThemeContext';
import { BorderRadius, FontSize, Spacing } from '../constants/theme';
import { ecommerce } from '../services/api';
import i18n from '../services/i18n';

type Props = {
  canEdit: boolean;
  onFeedback: (message: string, tone?: 'success' | 'error') => void;
};

const STATUS_LABELS: Record<string, string> = {
  get pending() { return i18n.t('common.pending', { defaultValue: "En attente" }); },
  get approved() { return i18n.t('customer_accounts_card.publie', { defaultValue: "Publié" }); },
  get rejected() { return i18n.t('customer_accounts_card.refuse', { defaultValue: "Refusé" }); },
};
const toggles = (): [string, string, string][] => [
  ['enabled', i18n.t('customer_accounts.enabled', { defaultValue: "Comptes clients" }), i18n.t('customer_accounts_card.connexion_par_code_e_mail_sans_mot_de_passe_commandes_ad', { defaultValue: "Connexion par code e-mail, sans mot de passe : commandes, adresses et favoris." })],
  ['reviews_enabled', i18n.t('customer_accounts.reviews_enabled', { defaultValue: "Avis produits" }), i18n.t('customer_accounts_card.vos_clients_connectes_peuvent_laisser_un_avis_sur_vos_pr', { defaultValue: "Vos clients connectés peuvent laisser un avis sur vos produits." })],
  ['reviews_require_verified', i18n.t('customer_accounts.reviews_require_verified', { defaultValue: "Avis réservés aux achats vérifiés" }), i18n.t('customer_accounts_card.seuls_les_clients_ayant_recu_le_produit_peuvent_laisser', { defaultValue: "Seuls les clients ayant reçu le produit peuvent laisser un avis." })],
  ['reviews_auto_approve_verified', i18n.t('customer_accounts.reviews_auto_approve_verified', { defaultValue: "Publier automatiquement les achats vérifiés" }), i18n.t('customer_accounts_card.les_autres_avis_restent_en_moderation', { defaultValue: "Les autres avis restent en modération." })],
];

// Comptes clients et avis produits : réglages et modération depuis le téléphone.
export default function CustomerAccountsCard({ canEdit, onFeedback }: Props) {
  const { colors } = useTheme();
  const [report, setReport] = useState<any>(null);
  const [settings, setSettings] = useState<any>(null);
  const [filter, setFilter] = useState('pending');
  const [replies, setReplies] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const savedSettingsRef = useRef('');
  const [showDetails, setShowDetails] = useState(false);

  const load = useCallback(async () => {
    try {
      const data = await ecommerce.getCustomerAccounts(filter === 'all' ? undefined : filter);
      setReport(data);
      setLoadError(false);
      // Ne jamais écraser des interrupteurs modifiés non enregistrés quand on
      // change de filtre ou qu'on modère un avis.
      setSettings((current: any) => {
        if (!current || JSON.stringify(current) === savedSettingsRef.current) {
          savedSettingsRef.current = JSON.stringify(data.settings);
          return data.settings;
        }
        return current;
      });
    } catch (error: any) {
      setLoadError(true);
      onFeedback(error?.message || i18n.t('customer_accounts_card.comptes_clients_et_avis_indisponibles', { defaultValue: "Comptes clients et avis indisponibles." }), 'error');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filter]);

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

  if (!report || !settings) {
    return (
      <View style={{ padding: Spacing.md, alignItems: 'center', gap: Spacing.sm }}>
        {loadError ? <>
          <Text style={{ color: colors.textMuted }}>{i18n.t('customer_accounts_card.comptes_clients_et_avis_indisponibles', { defaultValue: "Comptes clients et avis indisponibles." }) }</Text>
          <TouchableOpacity accessibilityRole="button" style={button} onPress={() => void load()}>
            <Text style={{ color: colors.primary, fontWeight: '800' }}>{i18n.t('common.retry', { defaultValue: "Réessayer" }) }</Text>
          </TouchableOpacity>
        </> : <>
          <ActivityIndicator color={colors.primary} />
          <Text style={{ color: colors.textMuted }}>{i18n.t('customer_accounts_card.chargement_des_comptes_clients_et_des_avis', { defaultValue: "Chargement des comptes clients et des avis…" }) }</Text>
        </>}
      </View>
    );
  }

  const act = async (run: () => Promise<any>, message: string) => {
    setBusy(true);
    try { await run(); onFeedback(message); await load(); }
    catch (error: any) { onFeedback(error?.message || i18n.t('customer_accounts_card.action_impossible', { defaultValue: "Action impossible." }), 'error'); }
    finally { setBusy(false); }
  };

  return (
    <View style={{ gap: Spacing.md }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm }}>
        {([
          [i18n.t('customer_accounts.enabled', { defaultValue: "Comptes clients" }), String(report.customer_accounts)],
          [i18n.t('customer_accounts_card.avis_en_attente', { defaultValue: "Avis en attente" }), String(report.counts.pending)],
          [i18n.t('customer_accounts_card.avis_publies', { defaultValue: "Avis publiés" }), String(report.counts.approved)],
          ...(report.summary.average != null ? [[i18n.t('customer_accounts_card.note_moyenne', { defaultValue: "Note moyenne" }), `${report.summary.average}/5`] as const] : []),
        ] as const).map(([title, value]) => (
          <View key={title} style={{ flexGrow: 1, flexBasis: '45%', borderWidth: 1, borderColor: colors.border, borderRadius: BorderRadius.md, padding: Spacing.md, gap: 2 }}>
            <Text style={{ color: colors.text, fontSize: FontSize.lg, fontWeight: '800' }}>{value}</Text>
            <Text style={muted}>{title}</Text>
          </View>
        ))}
      </View>
      <TouchableOpacity accessibilityRole="button" accessibilityState={{ expanded: showDetails }} onPress={() => setShowDetails(!showDetails)}>
        <Text style={{ color: colors.primary, fontWeight: '700' }}>{showDetails ? i18n.t('customer_accounts_card.masquer_les_details', { defaultValue: "Masquer les détails" }) : 'En savoir plus'}</Text>
      </TouchableOpacity>
      {showDetails ? <Text style={muted}>{i18n.t('customer_accounts_card.aucun_avis_publie_sans_votre_accord_sauf_achats_verifies', { defaultValue: "Aucun avis publié sans votre accord, sauf achats vérifiés si vous activez la publication automatique. L'e-mail des clients ne s'affiche jamais." }) }</Text> : null}

      {toggles().map(([key, title, hint]) => {
        // Réglage dépendant : sans effet tant que le réglage parent est coupé.
        const parentOff = (key === 'reviews_enabled' && !settings.enabled)
          || ((key === 'reviews_require_verified' || key === 'reviews_auto_approve_verified')
            && (!settings.enabled || !settings.reviews_enabled));
        return (
        <View key={key} style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.md, opacity: parentOff ? 0.5 : 1 }}>
          <View style={{ flex: 1 }}>
            <Text style={label}>{title}</Text>
            <Text style={muted}>{parentOff ? i18n.t('customer_accounts_card.activez_dabord_les_comptes_clients_et_les_avis', { defaultValue: "Activez d’abord les comptes clients et les avis." }) : hint}</Text>
          </View>
          <Switch
            value={Boolean(settings[key]) && !parentOff}
            disabled={!canEdit || busy || parentOff}
            accessibilityLabel={title}
            onValueChange={(value) => setSettings((current: any) => ({ ...current, [key]: value }))}
          />
        </View>
        );
      })}
      {JSON.stringify(settings) !== JSON.stringify(report.settings) ? (
        <TouchableOpacity accessibilityRole="button" disabled={!canEdit || busy}
          style={[button, { backgroundColor: colors.primary, borderColor: colors.primary, opacity: !canEdit || busy ? 0.5 : 1 }]}
          onPress={() => void act(() => ecommerce.updateCustomerAccountsSettings(settings),
            i18n.t('customer_accounts.settings_saved', { defaultValue: "Réglages des comptes clients et des avis enregistrés." }))}>
          <Text style={{ color: '#fff', fontWeight: '800' }}>{i18n.t('customer_accounts_card.enregistrer_les_modifications', { defaultValue: "Enregistrer les modifications" }) }</Text>
        </TouchableOpacity>
      ) : <Text style={muted}>{i18n.t('customer_accounts_card.aucune_modification_a_enregistrer', { defaultValue: "Aucune modification à enregistrer." }) }</Text>}

      <Text style={[label, { fontSize: FontSize.md }]}>{i18n.t('customer_accounts.reviews_enabled', { defaultValue: "Avis produits" }) }</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm }}>
        {[['pending', i18n.t('customer_accounts_card.en_attente_count', { count: report.counts.pending, defaultValue: "En attente ({{count}})" })],
          ['approved', i18n.t('customer_accounts_card.publies_count', { count: report.counts.approved, defaultValue: "Publiés ({{count}})" })],
          ['rejected', i18n.t('customer_accounts_card.refuses_count', { count: report.counts.rejected, defaultValue: "Refusés ({{count}})" })],
          ['all', 'Tous']].map(([key, title]) => (
          <TouchableOpacity key={key} accessibilityRole="button" accessibilityState={{ selected: filter === key }}
            onPress={() => setFilter(key)}
            style={[button, filter === key && { backgroundColor: colors.primary, borderColor: colors.primary }]}>
            <Text style={{ color: filter === key ? '#fff' : colors.text, fontWeight: '700' }}>{title}</Text>
          </TouchableOpacity>
        ))}
      </View>

      {report.reviews.length === 0 ? (
        <Text style={muted}>Aucun avis {filter === 'pending' ? i18n.t('customer_accounts_card.en_attente_de_validation', { defaultValue: "en attente de validation" }) : i18n.t('customer_accounts_card.dans_cette_liste', { defaultValue: "dans cette liste" })}.</Text>
      ) : report.reviews.map((review: any) => (
        <View key={review.review_id} style={{ gap: Spacing.xs, borderWidth: 1, borderColor: colors.border, borderRadius: BorderRadius.md, padding: Spacing.md }}>
          <Text style={label}>
            {'★'.repeat(review.rating)}{'☆'.repeat(5 - review.rating)} {review.product_name || i18n.t('common.product', { defaultValue: "Produit" })}
          </Text>
          <Text style={muted}>
            par {review.author_name}
            {review.verified_purchase ? i18n.t('customer_accounts_card.achat_verifie', { defaultValue: "· Achat vérifié" }) : ''}
            {' · '}{STATUS_LABELS[review.status] || review.status}
          </Text>
          {review.title ? <Text style={label}>{review.title}</Text> : null}
          <Text style={muted}>{review.body}</Text>
          {review.merchant_reply ? <Text style={muted}>Votre réponse : {review.merchant_reply}</Text> : null}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm, marginTop: Spacing.xs }}>
            {review.status !== 'approved' && (
              <TouchableOpacity accessibilityRole="button" disabled={!canEdit || busy}
                style={[button, { backgroundColor: colors.primary, borderColor: colors.primary, opacity: !canEdit || busy ? 0.5 : 1 }]}
                onPress={() => void act(() => ecommerce.moderateReview(review.review_id, { status: 'approved' }),
                  i18n.t('customer_accounts_card.avis_approuve_et_publie_sur_votre_boutique', { defaultValue: "Avis approuvé et publié sur votre boutique." }))}>
                <Text style={{ color: '#fff', fontWeight: '800' }}>{i18n.t('customer_accounts.approve', { defaultValue: "Approuver et publier" }) }</Text>
              </TouchableOpacity>
            )}
            {review.status !== 'rejected' && (
              <TouchableOpacity accessibilityRole="button" disabled={!canEdit || busy}
                style={[button, { opacity: !canEdit || busy ? 0.5 : 1 }]}
                onPress={() => void act(() => ecommerce.moderateReview(review.review_id, { status: 'rejected' }),
                  i18n.t('customer_accounts_card.avis_refuse_il_ne_sera_pas_publie', { defaultValue: "Avis refusé : il ne sera pas publié." }))}>
                <Text style={{ color: colors.text, fontWeight: '700' }}>{i18n.t('customer_accounts_card.refuser', { defaultValue: "Refuser" }) }</Text>
              </TouchableOpacity>
            )}
            {review.status === 'approved' && (
              <TouchableOpacity accessibilityRole="button" disabled={!canEdit || busy}
                style={[button, { opacity: !canEdit || busy ? 0.5 : 1 }]}
                onPress={() => void act(() => ecommerce.moderateReview(review.review_id, { status: 'pending' }),
                  i18n.t('customer_accounts_card.avis_retire_de_la_boutique_en_attente_de_validation', { defaultValue: "Avis retiré de la boutique, en attente de validation." }))}>
                <Text style={{ color: colors.text, fontWeight: '700' }}>{i18n.t('customer_accounts.unpublish', { defaultValue: "Retirer de la boutique" }) }</Text>
              </TouchableOpacity>
            )}
          </View>
          <Text style={[label, { marginTop: Spacing.sm }]}>{i18n.t('customer_accounts.reply', { defaultValue: "Répondre publiquement à cet avis" }) }</Text>
          <TextInput
            style={[input, { minHeight: 64, textAlignVertical: 'top' }]}
            value={replies[review.review_id] ?? review.merchant_reply ?? ''}
            onChangeText={(value) => setReplies((current) => ({ ...current, [review.review_id]: value }))}
            placeholder={i18n.t('customer_accounts_card.merci_pour_votre_avis', { defaultValue: "Merci pour votre avis…" })}
            placeholderTextColor={colors.textMuted}
            multiline
            maxLength={1000}
            accessibilityLabel={i18n.t('customer_accounts_card.reponse_publique_a_cet_avis', { defaultValue: "Réponse publique à cet avis" })}
          />
          <TouchableOpacity accessibilityRole="button"
            disabled={!canEdit || busy
              || (replies[review.review_id] ?? review.merchant_reply ?? '') === (review.merchant_reply ?? '')}
            style={[button, { opacity: !canEdit || busy
              || (replies[review.review_id] ?? review.merchant_reply ?? '') === (review.merchant_reply ?? '') ? 0.5 : 1 }]}
            onPress={() => void act(
              () => ecommerce.moderateReview(review.review_id,
                { reply: replies[review.review_id] ?? review.merchant_reply ?? '' }),
              i18n.t('customer_accounts_card.reponse_enregistree', { defaultValue: "Réponse enregistrée." }))}>
            <Text style={{ color: colors.text, fontWeight: '700' }}>{i18n.t('customer_accounts.save_reply', { defaultValue: "Enregistrer la réponse" }) }</Text>
          </TouchableOpacity>
        </View>
      ))}
    </View>
  );
}
