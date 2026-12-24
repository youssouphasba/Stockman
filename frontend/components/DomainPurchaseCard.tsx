import React, { useEffect, useState } from 'react';
import { Linking, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../contexts/ThemeContext';
import { BorderRadius, FontSize, Spacing } from '../constants/theme';
import { ecommerce, type DomainOwnerContact, type DomainPurchaseOrder, type DomainPurchaseResult, type DomainPurchaseStatus } from '../services/api';
import { useTranslation } from 'react-i18next';
import { COUNTRIES } from '../constants/countries';

const ZERO_DECIMAL_CURRENCIES = new Set(['XOF', 'XAF', 'GNF', 'JPY', 'KRW', 'RWF', 'UGX', 'VND', 'MGA', 'BIF', 'DJF', 'KMF', 'PYG', 'VUV']);

const formatDomainMoney = (value: number | null | undefined, currency?: string | null, locale?: string) => {
  if (value == null) return '—';
  const cur = (currency || 'EUR').toUpperCase();
  if (cur === 'XOF' || cur === 'XAF') {
    return `${Math.round(value).toLocaleString(locale)} FCFA`;
  }
  try {
    return new Intl.NumberFormat(locale, {
      style: 'currency',
      currency: cur,
      maximumFractionDigits: ZERO_DECIMAL_CURRENCIES.has(cur) ? 0 : 2,
    }).format(value);
  } catch {
    return `${ZERO_DECIMAL_CURRENCIES.has(cur) ? Math.round(value) : value.toFixed(2).replace('.', ',')} ${cur}`;
  }
};

const ORDER_STATUS_KEYS: Record<string, string> = {
  pending_payment: 'purchase_status_pending_payment',
  registering: 'purchase_status_registering',
  registered: 'purchase_status_registered',
  validation_pending: 'purchase_status_validation_pending',
  validation_rejected: 'purchase_status_validation_rejected',
  refunded: 'purchase_status_refunded',
  payment_failed: 'purchase_status_payment_failed',
};

const REQUIRED_CONTACT_FIELDS = ['firstName', 'lastName', 'email', 'phone', 'address1', 'zipCode', 'city', 'country'] as const;

// Achat de domaine mobile sans friction : recherche en direct, récapitulatif
// titulaire 1-clic, suivi temps réel et badges lisibles.
export default function DomainPurchaseCard({ styles, onFeedback, ordersOnly = false }: {
  styles: Record<string, any>;
  onFeedback: (message: string, tone?: 'success' | 'error') => void;
  ordersOnly?: boolean;
}) {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
  const [status, setStatus] = useState<DomainPurchaseStatus | null>(null);
  const [name, setName] = useState('');
  const [results, setResults] = useState<DomainPurchaseResult[]>([]);
  const [orders, setOrders] = useState<DomainPurchaseOrder[]>([]);
  const [busy, setBusy] = useState(false);
  const [pendingDomain, setPendingDomain] = useState<string | null>(null);
  const [editingContact, setEditingContact] = useState(false);
  const [countryQuery, setCountryQuery] = useState('');
  const [contact, setContact] = useState<DomainOwnerContact>({
    firstName: '', lastName: '', bodyName: '', email: '', phone: '', address1: '', zipCode: '', city: '', country: '',
  });

  const isContactComplete = REQUIRED_CONTACT_FIELDS.every((f) => String(contact[f] || '').trim().length > 0);

  useEffect(() => {
    ecommerce.domainPurchaseStatus().then((data) => {
      setStatus(data);
      if (data.default_contact) {
        const loadedCountry = data.default_contact?.country || data.country || '';
        setContact((prev) => ({ ...prev, ...data.default_contact, country: loadedCountry || prev.country }));
        const found = COUNTRIES.find((c) => c.code === loadedCountry);
        if (found) setCountryQuery(`${found.flag} ${found.name} (${found.code})`);
      }
    }).catch(() => setStatus(null));
    ecommerce.domainPurchaseOrders().then((data) => setOrders(data.orders)).catch(() => undefined);
  }, []);

  const hasInFlightOrder = orders.some((o) => o.status === 'pending_payment' || o.status === 'registering');
  useEffect(() => {
    if (!hasInFlightOrder) return undefined;
    const timer = setInterval(() => {
      ecommerce.domainPurchaseOrders().then((data) => setOrders(data.orders)).catch(() => undefined);
    }, 4000);
    return () => clearInterval(timer);
  }, [hasInFlightOrder]);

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

  async function buy(domain: string, validationRequired?: boolean) {
    if (busy) return;
    if (!validationRequired && pendingDomain !== domain) {
      setPendingDomain(domain);
      setEditingContact(!isContactComplete);
      return;
    }
    if (!validationRequired && !isContactComplete) {
      setEditingContact(true);
      onFeedback(t('ecommerce_domain.purchase_contact_complete'), 'error');
      return;
    }
    setBusy(true);
    try {
      const order = await ecommerce.purchaseDomain(domain, validationRequired ? undefined : contact);
      if (order.checkout_url) {
        await Linking.openURL(order.checkout_url);
        return;
      }
      setPendingDomain(null);
      onFeedback(order.message || t('ecommerce_domain.purchase_validation_sent', { defaultValue: 'Demande envoyée en validation, aucun paiement prélevé.' }), 'success');
      const data = await ecommerce.domainPurchaseOrders();
      setOrders(data.orders);
    } catch (error: any) {
      onFeedback(error?.message || t('ecommerce_domain.purchase_failed', { defaultValue: "L'achat n'a pas pu démarrer. Aucun montant n'a été prélevé." }), 'error');
    } finally { setBusy(false); }
  }

  if (ordersOnly && orders.length === 0) return null;

  return (
    <View style={{ gap: Spacing.sm, borderWidth: 1, borderColor: colors.divider, borderRadius: BorderRadius.md, padding: Spacing.md }}>
      {!ordersOnly && (
        <>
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
                <View key={result.domain} style={[styles.metricCard, { gap: Spacing.xs, borderLeftWidth: 4, borderLeftColor: result.available ? '#16a34a' : '#dc2626' }]}>
                  <Text style={[styles.settingDesc, { fontWeight: '700', color: colors.text }]}>{result.domain}</Text>
                  {result.available && result.quote ? (
                    <>
                      <Text style={styles.settingDesc}>
                        {t('ecommerce_domain.purchase_price', {
                          defaultValue: 'Coût registrar {{cost}} + frais de service {{fee}} = {{total}} / an · renouvellement {{renewal}} / an',
                          cost: formatDomainMoney(result.quote.registrar_cost, result.quote.currency, i18n.language),
                          fee: formatDomainMoney(result.quote.service_fee, result.quote.currency, i18n.language),
                          total: formatDomainMoney(result.quote.total, result.quote.currency, i18n.language),
                          renewal: formatDomainMoney(result.quote.renewal_total, result.quote.currency, i18n.language),
                        })}
                        {result.validation_required ? t('ecommerce_domain.purchase_validation_note', { defaultValue: ' · justificatif demandé, aucun paiement avant accord' }) : ''}
                      </Text>
                      <TouchableOpacity accessibilityRole="button" disabled={busy} onPress={() => void buy(result.domain, result.validation_required)}
                        style={[styles.syncButton, { flex: 0, alignSelf: 'stretch', minHeight: 44, backgroundColor: colors.primary + '15', borderColor: colors.primary + '40' }]}>
                        <Text style={{ color: colors.primary, fontSize: FontSize.sm, fontWeight: '700' }}>
                          {result.validation_required
                            ? t('ecommerce_domain.purchase_request_validation', { defaultValue: 'Demander la validation' })
                            : pendingDomain === result.domain
                              ? t('ecommerce_domain.purchase_confirm_below')
                              : t('ecommerce_domain.purchase_buy', { defaultValue: 'Acheter' })}
                        </Text>
                      </TouchableOpacity>
                    </>
                  ) : result.available && result.price_unknown ? (
                    <Text style={styles.settingDesc}>{t('ecommerce_domain.purchase_price_unknown')}</Text>
                  ) : (
                    <Text style={[styles.settingDesc, { color: '#dc2626' }]}>{t('ecommerce_domain.purchase_taken', { defaultValue: "Ce domaine n'est plus disponible." })}</Text>
                  )}
                </View>
              ))}
              {status?.payment_methods?.some((m) => m.checkout_ready) ? (
                <Text style={styles.settingDesc}>
                  {t('ecommerce_domain.purchase_payment_methods', {
                    methods: status.payment_methods.filter((m) => m.checkout_ready)
                      .map((m) => m.id === 'card' ? t('ecommerce_domain.purchase_method_card') : m.id === 'wave' ? 'Wave' : 'Orange Money')
                      .join(', '),
                  })}
                </Text>
              ) : null}
              {pendingDomain ? (
                <View style={[styles.metricCard, { gap: Spacing.xs, borderColor: colors.primary + '55' }]}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: Spacing.sm }}>
                    <Text style={[styles.settingLabel, { fontWeight: '700', flex: 1 }]}>{t('ecommerce_domain.purchase_contact_title', { domain: pendingDomain })}</Text>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.md }}>
                      {isContactComplete && !editingContact ? (
                        <TouchableOpacity onPress={() => setEditingContact(true)}>
                          <Text style={{ color: colors.primary, fontSize: FontSize.xs, fontWeight: '700' }}>{t('ecommerce_domain.purchase_modify')}</Text>
                        </TouchableOpacity>
                      ) : null}
                      <TouchableOpacity onPress={() => setPendingDomain(null)}>
                        <Text style={{ color: colors.textMuted, fontSize: FontSize.xs, fontWeight: '700' }}>{t('ecommerce_domain.purchase_cancel')}</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                  {isContactComplete && !editingContact ? (
                    <Text style={styles.settingDesc}>
                      {contact.firstName} {contact.lastName}{contact.bodyName ? ` (${contact.bodyName})` : ''} · {contact.email} · {contact.phone} · {contact.address1}, {contact.zipCode} {contact.city}
                    </Text>
                  ) : (
                    <>
                      <Text style={styles.settingDesc}>{t('ecommerce_domain.purchase_contact_help')}</Text>
                      <TextInput style={[styles.input, { marginBottom: 0 }]} value={contact.firstName} onChangeText={(v) => setContact({ ...contact, firstName: v })} placeholder={t('ecommerce_domain.purchase_first_name')} placeholderTextColor={colors.textMuted} />
                      <TextInput style={[styles.input, { marginBottom: 0 }]} value={contact.lastName} onChangeText={(v) => setContact({ ...contact, lastName: v })} placeholder={t('ecommerce_domain.purchase_last_name')} placeholderTextColor={colors.textMuted} />
                      <TextInput style={[styles.input, { marginBottom: 0 }]} value={contact.bodyName || ''} onChangeText={(v) => setContact({ ...contact, bodyName: v })} placeholder={t('ecommerce_domain.purchase_company_optional')} placeholderTextColor={colors.textMuted} />
                      <TextInput style={[styles.input, { marginBottom: 0 }]} value={contact.email} onChangeText={(v) => setContact({ ...contact, email: v })} placeholder={t('ecommerce_domain.purchase_email')} keyboardType="email-address" autoCapitalize="none" placeholderTextColor={colors.textMuted} />
                      <TextInput style={[styles.input, { marginBottom: 0 }]} value={contact.phone} onChangeText={(v) => setContact({ ...contact, phone: v })} placeholder={t('ecommerce_domain.purchase_phone')} keyboardType="phone-pad" placeholderTextColor={colors.textMuted} />
                      <TextInput style={[styles.input, { marginBottom: 0 }]} value={contact.address1} onChangeText={(v) => setContact({ ...contact, address1: v })} placeholder={t('ecommerce_domain.purchase_address')} placeholderTextColor={colors.textMuted} />
                      <TextInput style={[styles.input, { marginBottom: 0 }]} value={contact.zipCode} onChangeText={(v) => setContact({ ...contact, zipCode: v })} placeholder={t('ecommerce_domain.purchase_postal_code')} placeholderTextColor={colors.textMuted} />
                      <TextInput style={[styles.input, { marginBottom: 0 }]} value={contact.city} onChangeText={(v) => setContact({ ...contact, city: v })} placeholder={t('ecommerce_domain.purchase_city')} placeholderTextColor={colors.textMuted} />
                      <TextInput style={[styles.input, { marginBottom: 0 }]} value={countryQuery}
                        onChangeText={(v) => { setCountryQuery(v); setContact({ ...contact, country: '' }); }}
                        placeholder={t('ecommerce_domain.purchase_country')} placeholderTextColor={colors.textMuted} autoCapitalize="words" />
                      {countryQuery.trim().length >= 2 && !contact.country ? COUNTRIES
                        .filter((c) => c.name.toLowerCase().includes(countryQuery.trim().toLowerCase()) || c.code === countryQuery.trim().toUpperCase())
                        .slice(0, 6)
                        .map((c) => (
                          <TouchableOpacity key={c.code} accessibilityRole="button"
                            onPress={() => { setContact({ ...contact, country: c.code }); setCountryQuery(`${c.flag} ${c.name} (${c.code})`); }}
                            style={[styles.syncButton, { flex: 0, alignSelf: 'stretch', minHeight: 40 }]}>
                            <Text style={{ color: colors.text, fontSize: FontSize.sm }}>{c.flag} {c.name} ({c.code} · {c.dialCode})</Text>
                          </TouchableOpacity>
                        )) : null}
                    </>
                  )}
                  <TouchableOpacity accessibilityRole="button" disabled={busy} onPress={() => void buy(pendingDomain, false)}
                    style={[styles.syncButton, { flex: 0, alignSelf: 'stretch', minHeight: 46, backgroundColor: colors.primary, borderColor: colors.primary }]}>
                    <Text style={{ color: '#fff', fontSize: FontSize.sm, fontWeight: '700' }}>
                      {busy ? t('ecommerce_domain.purchase_opening_payment') : t('ecommerce_domain.purchase_pay_register', { domain: pendingDomain })}
                    </Text>
                  </TouchableOpacity>
                </View>
              ) : null}
            </>
          )}
        </>
      )}
      {orders.length > 0 && (
        <Text style={[styles.settingLabel, { fontWeight: '700' }]}>{t('ecommerce_domain.purchase_orders_title')}</Text>
      )}
      {orders.map((order) => (
        <View key={order.order_id} style={[styles.metricCard, { gap: 4 }]}>
          <Text style={[styles.settingDesc, { fontWeight: '700', color: colors.text }]}>
            {order.domain} · {ORDER_STATUS_KEYS[order.status] ? t(`ecommerce_domain.${ORDER_STATUS_KEYS[order.status]}`) : order.status}
          </Text>
          <Text style={styles.settingDesc}>
            {order.expires_at ? t('ecommerce_domain.purchase_expires_on', { date: new Date(order.expires_at).toLocaleDateString(i18n.language || undefined) }) : ''}
            {order.invoice?.number ? ` · ${t('ecommerce_domain.purchase_invoice', { number: order.invoice.number, total: formatDomainMoney(order.invoice.total, order.quote?.currency, i18n.language) })}` : ''}
          </Text>
          {order.status === 'registered' ? (
            <TouchableOpacity onPress={() => void Linking.openURL(`https://${order.domain}`)}>
              <Text style={{ color: colors.primary, fontSize: FontSize.xs, fontWeight: '700' }}>{t('ecommerce_domain.purchase_open_site')} → https://{order.domain}</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      ))}
    </View>
  );
}
