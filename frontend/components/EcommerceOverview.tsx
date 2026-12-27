import React, { useCallback, useState } from 'react';
import { ActivityIndicator, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import { useAuth } from '../contexts/AuthContext';
import { useTheme } from '../contexts/ThemeContext';
import { ecommerce as ecommerceApi, EcommerceStats } from '../services/api';
import { formatCurrency } from '../utils/format';
import { getActiveLocale } from '../utils/activeLocale';
import i18n from '../services/i18n';

// Statistiques E-com du commerçant, en sections lisibles. Toutes les données
// viennent du serveur ; rien n'est inventé. Définitions affichées en clair :
// - Chiffre des commandes : total des commandes reçues sur la période, hors
//   annulées et refusées. Le panier moyen est calculé sur la même base.
// - CA livré : ventes nées des commandes livrées. Il peut être à 0 alors que
//   des commandes sont reçues mais pas encore livrées.
export default function EcommerceOverview({ refreshKey, onOpenOrders }: {
  refreshKey: number;
  onOpenOrders?: () => void;
}) {
  const { user } = useAuth();
  const { colors } = useTheme();
  const router = useRouter();
  const [days, setDays] = useState(30);
  const [stats, setStats] = useState<EcommerceStats | null>(null);
  const [report, setReport] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);

  useFocusEffect(useCallback(() => {
    let cancelled = false;
    setLoading(true);
    setError(false);
    void (async () => {
      try {
        const [result, marketing] = await Promise.all([
          ecommerceApi.getStats(days),
          ecommerceApi.getMarketingAnalytics(days).catch(() => null),
        ]);
        if (cancelled) return;
        setStats(result);
        setReport(marketing);
      } catch {
        if (cancelled) return;
        setStats(null);
        setError(true);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [days, refreshKey, retry, user?.user_id, user?.active_store_id]));

  const currency = stats?.site?.currency || user?.currency;
  const money = (value?: number | null) => formatCurrency(value ?? 0, currency);
  const num = (value?: number | null) => Number(value ?? 0).toLocaleString(getActiveLocale());
  const pct = (value?: number | null) => `${Number(value ?? 0).toLocaleString(getActiveLocale(), { maximumFractionDigits: 2 })} %`;

  const card = (label: string, value: string, definition: string) => (
    <View key={label} style={{ flexGrow: 1, flexBasis: '45%', borderWidth: 1, borderColor: colors.border, borderRadius: 14, padding: 12, gap: 2 }}>
      <Text style={{ color: colors.textMuted, fontSize: 12 }}>{label}</Text>
      <Text adjustsFontSizeToFit minimumFontScale={0.7} numberOfLines={1} style={{ color: colors.text, fontSize: 20, fontWeight: '800' }}>{value}</Text>
      <Text style={{ color: colors.textMuted, fontSize: 11, lineHeight: 15 }}>{definition}</Text>
    </View>
  );
  const section = (title: string, children: React.ReactNode) => (
    <View key={title} style={{ gap: 8 }}>
      <Text style={{ color: colors.text, fontSize: 16, fontWeight: '800' }}>{title}</Text>
      {children}
    </View>
  );
  const grid = (cards: React.ReactNode[]) => (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{cards}</View>
  );
  const actionRow = (label: string, count: number, onPress: () => void) => (
    <TouchableOpacity key={label} accessibilityRole="button" onPress={onPress}
      style={{ minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderColor: colors.border, borderRadius: 14, paddingHorizontal: 12 }}>
      <Text style={{ color: colors.text, fontWeight: '700', flex: 1 }}>{label}</Text>
      <Text style={{ color: colors.primary, fontWeight: '800' }}>{count}</Text>
      <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
    </TouchableOpacity>
  );

  return (
    <View style={{ marginBottom: 20, gap: 16 }}>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {[7, 30, 90].map((value) => (
          <TouchableOpacity key={value} accessibilityRole="button" accessibilityState={{ selected: days === value }}
            onPress={() => setDays(value)}
            style={{ minHeight: 44, paddingHorizontal: 16, borderRadius: 999, borderWidth: 1, alignItems: 'center', justifyContent: 'center',
              borderColor: days === value ? colors.primary : colors.border,
              backgroundColor: days === value ? colors.primary : 'transparent' }}>
            <Text style={{ color: days === value ? '#fff' : colors.text, fontWeight: '700' }}>{value} jours</Text>
          </TouchableOpacity>
        ))}
      </View>

      {loading ? <ActivityIndicator accessibilityLabel={i18n.t('ecommerce_overview.chargement_des_statistiques_e_com', { defaultValue: "Chargement des statistiques E-com" })} color={colors.primary} /> : null}
      {!loading && error ? (
        <View>
          <Text style={{ color: colors.textMuted }}>{i18n.t('ecommerce_overview.statistiques_indisponibles_pour_le_moment', { defaultValue: "Statistiques indisponibles pour le moment." }) }</Text>
          <TouchableOpacity accessibilityRole="button" style={{ minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 8 }}
            onPress={() => setRetry((value) => value + 1)}>
            <Ionicons name="refresh-outline" size={20} color={colors.primary} />
            <Text style={{ color: colors.primary, fontWeight: '700' }}>{i18n.t('common.retry', { defaultValue: "Réessayer" }) }</Text>
          </TouchableOpacity>
        </View>
      ) : null}

      {!loading && stats ? <>
        {section('Vue d’ensemble', grid([
          card(i18n.t('supplier.orders', { defaultValue: "Commandes reçues" }), num(stats.kept_orders_30d ?? stats.orders_30d), i18n.t('ecommerce_overview.sur_jours_hors_annulees', { count: days, defaultValue: "Sur {{count}} jours, hors annulées et refusées." })),
          card(i18n.t('ecommerce_overview.chiffre_des_commandes', { defaultValue: "Chiffre des commandes" }), money(stats.ordered_amount_30d), i18n.t('ecommerce_overview.total_des_commandes_recues_pas_encore_forcement_livrees', { defaultValue: "Total des commandes reçues, pas encore forcément livrées." })),
          card(i18n.t('ecommerce_overview.panier_moyen', { defaultValue: "Panier moyen" }), money(stats.average_order_30d), i18n.t('ecommerce_overview.chiffre_des_commandes_divise_par_les_commandes_recues', { defaultValue: "Chiffre des commandes divisé par les commandes reçues." })),
          card(i18n.t('ecommerce_overview.conversion', { defaultValue: "Conversion" }), pct(stats.conversion_rate_30d), i18n.t('ecommerce_overview.commandes_recues_pour_100_visites_de_la_boutique', { defaultValue: "Commandes reçues pour 100 visites de la boutique." })),
          card(i18n.t('ecommerce_overview.ca_livre', { defaultValue: "CA livré" }), money(stats.revenue_30d), i18n.t('ecommerce_overview.ventes_des_commandes_livrees_a_0_si_rien_nest_encore_liv', { defaultValue: "Ventes des commandes livrées. À 0 si rien n’est encore livré." })),
          card(i18n.t('accounting.treasury_collected', { defaultValue: "Encaissé" }), money(stats.collected_30d), i18n.t('ecommerce_overview.argent_deja_recu_sur_les_ventes_en_ligne', { defaultValue: "Argent déjà reçu sur les ventes en ligne." })),
        ]))}

        {section(i18n.t('ecommerce_overview.a_traiter', { defaultValue: "À traiter" }), <View style={{ gap: 8 }}>
          {actionRow(i18n.t('supplier.pending_orders', { defaultValue: "Commandes en attente" }), stats.pending_orders, () => onOpenOrders?.())}
          {actionRow(i18n.t('ecommerce_overview.paniers_abandonnes', { defaultValue: "Paniers abandonnés" }), stats.abandoned_carts_open_period ?? report?.abandoned?.open ?? 0,
            () => router.push({ pathname: '/(tabs)/settings', params: { section: 'storeEcommerce' } }))}
          {actionRow(i18n.t('ecommerce_overview.avis_en_attente_de_validation', { defaultValue: "Avis en attente de validation" }), stats.reviews_pending ?? 0,
            () => router.push({ pathname: '/(tabs)/settings', params: { section: 'storeEcommerce' } }))}
          {(stats.cancelled_orders_30d ?? 0) > 0 ? (
            <Text style={{ color: colors.textMuted, fontSize: 12 }}>
              {num(stats.cancelled_orders_30d)} commande(s) annulée(s) ou refusée(s) sur la période, exclues des montants.
            </Text>
          ) : null}
        </View>)}

        {section('Trafic', grid([
          card('Visites', num(stats.visits_30d), i18n.t('ecommerce_overview.ouvertures_sur_jours', { count: days, defaultValue: "Ouvertures de la boutique sur {{count}} jours." })),
          card('Visiteurs uniques', num(stats.unique_visitors_30d), i18n.t('ecommerce_overview.personnes_differentes_venues_sur_la_boutique', { defaultValue: "Personnes différentes venues sur la boutique." })),
          card('Fiches vues', num(stats.product_views_period), i18n.t('ecommerce_overview.pages_produit_ouvertes_par_les_visiteurs', { defaultValue: "Pages produit ouvertes par les visiteurs." })),
          card(i18n.t('ecommerce_overview.ajouts_au_panier', { defaultValue: "Ajouts au panier" }), num(stats.add_to_cart_30d), i18n.t('ecommerce_overview.produits_mis_au_panier_sans_commande_forcement', { defaultValue: "Produits mis au panier, sans commande forcément." })),
          card(i18n.t('ecommerce_overview.commandes_commencees', { defaultValue: "Commandes commencées" }), num(stats.checkout_started_period), i18n.t('ecommerce_overview.passages_a_la_caisse_commences', { defaultValue: "Passages à la caisse commencés." })),
          card(i18n.t('ecommerce_overview.panier_vers_commande', { defaultValue: "Panier vers commande" }), pct(stats.cart_to_order_rate_30d), i18n.t('ecommerce_overview.commandes_recues_pour_100_ajouts_au_panier', { defaultValue: "Commandes reçues pour 100 ajouts au panier." })),
        ]))}

        {section(i18n.t('tabs.products', { defaultValue: "Produits" }), <View style={{ gap: 8 }}>
          {(stats.top_ordered_products || []).length ? stats.top_ordered_products.map((item) => (
            <View key={item.product_id} style={{ flexDirection: 'row', gap: 8, borderWidth: 1, borderColor: colors.border, borderRadius: 14, padding: 12 }}>
              <Text style={{ color: colors.text, fontWeight: '700', flex: 1 }}>{item.name}</Text>
              <Text style={{ color: colors.textMuted }}>{num(item.quantity)} vendu(s)</Text>
              <Text style={{ color: colors.text, fontWeight: '800' }}>{money(item.amount)}</Text>
            </View>
          )) : <Text style={{ color: colors.textMuted }}>{i18n.t('ecommerce_overview.aucun_produit_commande_sur_la_periode', { defaultValue: "Aucun produit commandé sur la période." }) }</Text>}
          {(stats.top_cart_products || []).length ? <>
            <Text style={{ color: colors.textMuted, fontSize: 12 }}>{i18n.t('ecommerce_overview.le_plus_souvent_mis_au_panier', { defaultValue: "Le plus souvent mis au panier" }) }</Text>
            {stats.top_cart_products.map((item) => (
              <View key={item.product_id} style={{ flexDirection: 'row', gap: 8, paddingHorizontal: 12 }}>
                <Text style={{ color: colors.text, flex: 1 }}>{item.name}</Text>
                <Text style={{ color: colors.textMuted }}>{num(item.quantity)} au panier</Text>
              </View>
            ))}
          </> : null}
          <Text style={{ color: colors.textMuted, fontSize: 12 }}>
            {num(stats.visible_products)} produit(s) visible(s) sur {num(stats.catalog_products)} au catalogue
            {stats.out_of_stock_products ? ` · ${num(stats.out_of_stock_products)} en rupture` : ''}.
          </Text>
        </View>)}

        {report ? section(i18n.t('ecommerce_overview.clients_et_sources', { defaultValue: "Clients et sources" }), <View style={{ gap: 8 }}>
          {grid([
            card(i18n.t('ecommerce_overview.nouveaux_clients', { defaultValue: "Nouveaux clients" }), report.customers?.new == null ? 'Inconnu' : num(report.customers.new), i18n.t('ecommerce_overview.premiere_commande_sur_la_periode', { defaultValue: "Première commande sur la période." })),
            card(i18n.t('ecommerce_overview.clients_recurrents', { defaultValue: "Clients récurrents" }), report.customers?.recurring == null ? 'Inconnu' : num(report.customers.recurring), i18n.t('ecommerce_overview.deja_commande_avant_ou_plusieurs_fois', { defaultValue: "Déjà commandé avant ou plusieurs fois." })),
            card(i18n.t('ecommerce_overview.paniers_recuperes', { defaultValue: "Paniers récupérés" }), num(report.abandoned?.recovered), i18n.t('ecommerce_overview.paniers_abandonnes_devenus_des_commandes', { defaultValue: "Paniers abandonnés devenus des commandes." })),
            card(i18n.t('ecommerce_overview.relances_envoyees', { defaultValue: "Relances envoyées" }), num(report.abandoned?.reminders_sent), i18n.t('ecommerce_overview.relances_de_panier_envoyees_avec_consentement', { defaultValue: "Relances de panier envoyées avec consentement." })),
          ])}
          {(report.sources || []).map((item: any) => (
            <View key={item.source} style={{ flexDirection: 'row', gap: 8, paddingHorizontal: 12 }}>
              <Text style={{ color: colors.text, flex: 1 }}>Provenance : {item.source}</Text>
              <Text style={{ color: colors.textMuted }}>{num(item.orders)} commande(s)</Text>
            </View>
          ))}
          {(report.campaigns || []).map((item: any) => (
            <View key={item.campaign} style={{ flexDirection: 'row', gap: 8, paddingHorizontal: 12 }}>
              <Text style={{ color: colors.text, flex: 1 }}>Campagne : {item.campaign}</Text>
              <Text style={{ color: colors.textMuted }}>{num(item.orders)} commande(s)</Text>
            </View>
          ))}
        </View>) : null}
      </> : null}
    </View>
  );
}
