import React, { useEffect, useState } from 'react';
import { Linking, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../contexts/ThemeContext';
import { BorderRadius, FontSize, Spacing } from '../constants/theme';
import { ecommerce, type DomainPurchaseOrder, type DomainPurchaseResult, type DomainPurchaseStatus } from '../services/api';
import { useTranslation } from 'react-i18next';

const eur = (value: number | null | undefined) =>
  value == null ? '—' : `${value.toFixed(2).replace('.', ',')} €`;

// Achat de domaine mobile : recherche, prix transparent, renouvellement,
// état bientôt disponible tant que l'admin n'a pas ouvert la vente.
export default function DomainPurchaseCard({ styles, onFeedback }: {
  styles: Record<string, any>;
  onFeedback: (message: string, tone?: 'success' | 'error') => void;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const [status, setStatus] = useState<DomainPurchaseStatus | null>(null);
  const [name, setName] = useState('');
  const [results, setResults] = useState<DomainPurchaseResult[]>([]);
  const [orders, setOrders] = useState<DomainPurchaseOrder[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    ecommerce.domainPurchaseStatus().then(setStatus).catch(() => setStatus(null));
    ecommerce.domainPurchaseOrders().then((data) => setOrders(data.orders)).catch(() => undefined);
  }, []);

  async function search() {
    if (!name.trim() || busy) return;
    setBusy(true);
    try {
      const data = await ecommerce.searchDomainPurchase(name.trim());
      setResults(data.results);
      if (!data.results.length) onFeedback(t('ecommerce_domain.purchase_not_open', { defaultValue: "La recherche de domaine n'est pas encore ouverte pour votre pays." }), 'error');
    } catch (error: any) {
      onFeedback(error?.message || t('ecommerce_domain.purchase_search_failed', { defaultValue: 'Recherche impossible pour le moment.' }), 'error');
    } finally { setBusy(false); }
  }

  async function buy(domain: string) {
    if (busy) return;
    setBusy(true);
    try {
      const order = await ecommerce.purchaseDomain(domain);
      if (order.checkout_url) {
        await Linking.openURL(order.checkout_url);
        return;
      }
      onFeedback(order.message || t('ecommerce_domain.purchase_validation_sent', { defaultValue: 'Demande envoyée en validation, aucun paiement prélevé.' }), 'success');
      const data = await ecommerce.domainPurchaseOrders();
      setOrders(data.orders);
    } catch (error: any) {
      onFeedback(error?.message || t('ecommerce_domain.purchase_failed', { defaultValue: "L'achat n'a pas pu démarrer. Aucun montant n'a été prélevé." }), 'error');
    } finally { setBusy(false); }
  }

  return (
    <View style={{ gap: Spacing.sm, borderWidth: 1, borderColor: colors.divider, borderRadius: BorderRadius.md, padding: Spacing.md }}>
      <Text style={[styles.settingLabel, { fontWeight: '700' }]}>
        {t('ecommerce_domain.purchase_title', { defaultValue: 'Pas encore de domaine ? Achetez le vôtre ici' })}
      </Text>
      {!status?.enabled ? (
        <Text style={styles.settingDesc}>{t('ecommerce_domain.pas_encore_de_domaine_achetez_le')}</Text>
      ) : (
        <>
          <Text style={styles.settingDesc}>
            {t('ecommerce_domain.purchase_help', { defaultValue: "Domaine à votre nom, branchement et HTTPS automatiques. Le prix de renouvellement est affiché dès l'achat." })}
          </Text>
          <TextInput style={[styles.input, { marginBottom: 0 }]} value={name} onChangeText={setName}
            placeholder="maboutique" placeholderTextColor={colors.textMuted}
            autoCapitalize="none" autoCorrect={false} keyboardType="url"
            accessibilityLabel={t('ecommerce_domain.purchase_name', { defaultValue: 'Nom de domaine souhaité' })}
            onSubmitEditing={() => void search()} />
          <TouchableOpacity accessibilityRole="button" disabled={busy || !name.trim()} onPress={() => void search()}
            style={[styles.syncButton, { flex: 0, alignSelf: 'stretch', minHeight: 48, backgroundColor: colors.primary + '15', borderColor: colors.primary + '40' }]}>
            <Ionicons name="search-outline" size={18} color={colors.primary} />
            <Text style={{ color: colors.primary, fontSize: FontSize.sm, fontWeight: '700' }}>
              {busy ? t('ecommerce_domain.purchase_searching', { defaultValue: 'Recherche...' }) : t('ecommerce_domain.purchase_search', { defaultValue: 'Chercher mon domaine' })}
            </Text>
          </TouchableOpacity>
          {results.map((result) => (
            <View key={result.domain} style={[styles.metricCard, { gap: Spacing.xs }]}>
              <Text style={[styles.settingDesc, { fontWeight: '700', color: colors.text }]}>{result.domain}</Text>
              {result.available && result.quote ? (
                <>
                  <Text style={styles.settingDesc}>
                    {t('ecommerce_domain.purchase_price', {
                      defaultValue: 'Coût registrar {{cost}} + frais de service {{fee}} = {{total}} / an · renouvellement {{renewal}} / an',
                      cost: eur(result.quote.registrar_cost), fee: eur(result.quote.service_fee),
                      total: eur(result.quote.total), renewal: eur(result.quote.renewal_total),
                    })}
                    {result.validation_required ? t('ecommerce_domain.purchase_validation_note', { defaultValue: ' · justificatif demandé, aucun paiement avant accord' }) : ''}
                  </Text>
                  <TouchableOpacity accessibilityRole="button" disabled={busy} onPress={() => void buy(result.domain)}
                    style={[styles.syncButton, { flex: 0, alignSelf: 'stretch', minHeight: 44, backgroundColor: colors.primary + '15', borderColor: colors.primary + '40' }]}>
                    <Text style={{ color: colors.primary, fontSize: FontSize.sm, fontWeight: '700' }}>
                      {result.validation_required
                        ? t('ecommerce_domain.purchase_request_validation', { defaultValue: 'Demander la validation' })
                        : t('ecommerce_domain.purchase_buy', { defaultValue: 'Acheter' })}
                    </Text>
                  </TouchableOpacity>
                </>
              ) : (
                <Text style={styles.settingDesc}>{t('ecommerce_domain.purchase_taken', { defaultValue: 'Déjà pris' })}</Text>
              )}
            </View>
          ))}
        </>
      )}
      {orders.map((order) => (
        <Text key={order.order_id} style={styles.settingDesc}>
          {order.domain} · {order.status}
          {order.expires_at ? ` · expire le ${new Date(order.expires_at).toLocaleDateString()}` : ''}
          {order.invoice?.number ? ` · facture ${order.invoice.number} : ${eur(order.invoice.total)}` : ''}
        </Text>
      ))}
    </View>
  );
}
