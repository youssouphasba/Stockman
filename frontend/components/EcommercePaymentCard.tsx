import React, { useState } from 'react';
import { Switch, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../contexts/ThemeContext';
import { BorderRadius, FontSize, Spacing } from '../constants/theme';
import { useTranslation } from 'react-i18next';
import WaveConnectionCard from './WaveConnectionCard';

export type PaymentDraft = {
  wave_phone?: string | null;
  wave_name?: string | null;
  wave_link?: string | null;
  orange_money_phone?: string | null;
  orange_money_name?: string | null;
  orange_money_merchant_code?: string | null;
  pay_on_delivery?: boolean;
  reservation_enabled?: boolean;
  unpaid_expiry_hours?: number;
  payment_instructions?: string | null;
};

type Props = {
  draft: PaymentDraft;
  canEdit: boolean;
  styles: Record<string, any>;
  onChange: (patch: Partial<PaymentDraft>) => void;
  // Faux hors du Sénégal : Wave et Orange Money ne sont pas proposés à cette boutique.
  mobileMoneyAvailable?: boolean;
  wavePlatformEnabled?: boolean;
  orangeMoneyPlatformEnabled?: boolean;
  // Permet d'afficher soit les portefeuilles mobiles, soit les options livraison/stock/consignes.
  mode?: 'all' | 'wallets' | 'options';
};

// Réglage « Paiement des commandes » de la boutique en ligne. Le client paie le commerçant
// directement (Wave/Orange Money au Sénégal, ou hors ligne), puis le commerçant confirme « Paiement reçu ».
export default function EcommercePaymentCard({
  draft,
  canEdit,
  styles,
  onChange,
  mobileMoneyAvailable,
  wavePlatformEnabled,
  orangeMoneyPlatformEnabled,
  mode = 'all',
}: Props) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const [waveConnected, setWaveConnected] = useState(false);
  const [showExpiryInfo, setShowExpiryInfo] = useState(false);
  const wave = Boolean((draft.wave_phone || '').trim()) || waveConnected;
  const orange = Boolean((draft.orange_money_phone || '').trim() || (draft.orange_money_merchant_code || '').trim());
  const showWave = mobileMoneyAvailable !== false && wavePlatformEnabled !== false;
  const showOrange = mobileMoneyAvailable !== false && orangeMoneyPlatformEnabled !== false;
  const mobileMoney = showWave || showOrange;
  const showWalletsBlock = mode !== 'options' && mobileMoney;
  const showOptionsBlock = mode !== 'wallets';

  const wallet = (title: string, active: boolean, children: React.ReactNode) => (
    <View style={{ borderWidth: 1, borderColor: active ? colors.success + '55' : colors.divider, backgroundColor: active ? colors.success + '0D' : colors.card, borderRadius: BorderRadius.md, padding: Spacing.md, gap: Spacing.sm }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: Spacing.sm }}>
        <Text style={[styles.settingLabel, { fontWeight: '700' }]}>{title}</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
          <Ionicons name={active ? 'checkmark-circle' : 'ellipse-outline'} size={16} color={active ? colors.success : colors.textMuted} />
          <Text style={{ color: active ? colors.success : colors.textMuted, fontSize: FontSize.xs, fontWeight: '600' }}>{active ? t('ecommerce_payment.propose_a_vos_clients') : t('ecommerce_payment.non_propose')}</Text>
        </View>
      </View>
      {children}
    </View>
  );

  const hint = (text: string) => <Text style={{ color: colors.textMuted, fontSize: FontSize.xs, lineHeight: 17 }}>{text}</Text>;

  return (
    <View style={{ gap: Spacing.sm, marginTop: Spacing.xs }}>
      {showWalletsBlock && (
        <>
          <Text style={[styles.settingLabel, { fontWeight: '700' }]}>{t('ecommerce_payment.paiement_mobile_money')}</Text>
          {hint(t('ecommerce_payment.vos_clients_vous_paient_directement_en'))}

          {showWave && wallet('Wave', wave, <>
            <TextInput
              style={styles.input}
              value={draft.wave_phone || ''}
              onChangeText={(value) => onChange({ wave_phone: value })}
              placeholder={t('ecommerce_payment.votre_numero_wave_77_123_45')}
              placeholderTextColor={colors.textMuted}
              keyboardType="phone-pad"
              editable={canEdit}
              accessibilityLabel={t('ecommerce_payment.votre_numero_wave')}
            />
            <TextInput
              style={styles.input}
              value={draft.wave_name || ''}
              onChangeText={(value) => onChange({ wave_name: value })}
              placeholder={t('ecommerce_payment.nom_affiche_dans_wave')}
              placeholderTextColor={colors.textMuted}
              editable={canEdit}
              accessibilityLabel={t('ecommerce_payment.nom_affiche_dans_wave')}
            />
            <TextInput
              style={styles.input}
              value={draft.wave_link || ''}
              onChangeText={(value) => onChange({ wave_link: value })}
              placeholder={t('ecommerce_payment.lien_de_paiement_wave_facultatif')}
              placeholderTextColor={colors.textMuted}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              editable={canEdit}
              accessibilityLabel={t('ecommerce_payment.lien_de_paiement_wave_facultatif_2')}
            />
            {hint(t('ecommerce_payment.le_client_verifie_le_nom_avant'))}
            <WaveConnectionCard canEdit={canEdit} styles={styles} onStatusChange={setWaveConnected} />
          </>)}

          {showOrange && wallet('Orange Money', orange, <>
            <TextInput
              style={styles.input}
              value={draft.orange_money_phone || ''}
              onChangeText={(value) => onChange({ orange_money_phone: value })}
              placeholder={t('ecommerce_payment.votre_numero_orange_money_77_123')}
              placeholderTextColor={colors.textMuted}
              keyboardType="phone-pad"
              editable={canEdit}
              accessibilityLabel={t('ecommerce_payment.votre_numero_orange_money')}
            />
            <TextInput
              style={styles.input}
              value={draft.orange_money_name || ''}
              onChangeText={(value) => onChange({ orange_money_name: value })}
              placeholder={t('ecommerce_payment.nom_affiche_dans_orange_money')}
              placeholderTextColor={colors.textMuted}
              editable={canEdit}
              accessibilityLabel={t('ecommerce_payment.nom_affiche_dans_orange_money')}
            />
            <TextInput
              style={styles.input}
              value={draft.orange_money_merchant_code || ''}
              onChangeText={(value) => onChange({ orange_money_merchant_code: value })}
              placeholder="Code marchand Orange Money (6 chiffres)"
              placeholderTextColor={colors.textMuted}
              keyboardType="number-pad"
              maxLength={6}
              editable={canEdit}
              accessibilityLabel="Code marchand Orange Money"
            />
            {hint('Sert à générer les QR codes dynamiques Orange Money en boutique en ligne et en caisse physique.')}
          </>)}
        </>
      )}

      {showOptionsBlock && (
        <>
          <View style={{ borderWidth: 1, borderColor: colors.divider, borderRadius: BorderRadius.md, backgroundColor: colors.card, padding: Spacing.md, gap: Spacing.md }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.md, minHeight: 44 }}>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={[styles.settingLabel, { fontWeight: '600' }]}>{t('ecommerce_payment.accepter_le_paiement_a_la_livraison')}</Text>
                {hint(mobileMoney ? t('ecommerce_payment.le_client_peut_choisir_de_vous_sn') : t('ecommerce_payment.le_client_peut_choisir_de_vous'))}
              </View>
              <Switch
                value={draft.pay_on_delivery === true}
                onValueChange={(value) => onChange({ pay_on_delivery: value })}
                disabled={!canEdit}
                accessibilityLabel={t('ecommerce_payment.accepter_le_paiement_a_la_livraison')}
              />
            </View>

            <View style={{ height: 1, backgroundColor: colors.divider }} />

            <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.md, minHeight: 44 }}>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={[styles.settingLabel, { fontWeight: '600' }]}>{t('ecommerce_payment.reserver_le_stock_des_la_commande')}</Text>
                {hint(t('ecommerce_payment.les_articles_sont_mis_de_cote'))}
              </View>
              <Switch
                value={draft.reservation_enabled !== false}
                onValueChange={(value) => onChange({ reservation_enabled: value })}
                disabled={!canEdit}
                accessibilityLabel={t('ecommerce_payment.reserver_le_stock_des_la_commande')}
              />
            </View>

            {draft.reservation_enabled !== false && (
              <View style={{ gap: Spacing.xs, paddingTop: Spacing.xs }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: Spacing.md }}>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={[styles.settingLabel, { fontWeight: '600' }]}>{t('ecommerce_payment.delai_de_paiement_heures')}</Text>
                    {!mobileMoney && hint(t('ecommerce_payment.delai_stripe_court'))}
                  </View>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <TextInput
                      style={[styles.input, { width: 64, textAlign: 'center', marginBottom: 0, paddingHorizontal: Spacing.sm }]}
                      value={String(draft.unpaid_expiry_hours ?? 24)}
                      onChangeText={(value) => onChange({ unpaid_expiry_hours: Math.max(1, Math.min(168, parseInt(value.replace(/[^0-9]/g, ''), 10) || 24)) })}
                      placeholder="24"
                      placeholderTextColor={colors.textMuted}
                      keyboardType="number-pad"
                      editable={canEdit}
                      accessibilityLabel={t('ecommerce_payment.delai_de_paiement_heures')}
                    />
                    <Text style={[styles.settingLabel, { fontWeight: '600' }]}>h</Text>
                  </View>
                </View>
                <TouchableOpacity
                  accessibilityRole="button"
                  accessibilityState={{ expanded: showExpiryInfo }}
                  onPress={() => setShowExpiryInfo((current) => !current)}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start', minHeight: 32 }}
                >
                  <Ionicons name={showExpiryInfo ? 'chevron-up' : 'chevron-down'} size={14} color={colors.primary} />
                  <Text style={{ color: colors.primary, fontSize: FontSize.xs, fontWeight: '700' }}>
                    {showExpiryInfo ? t('ecommerce_payment.masquer_details') : t('ecommerce_payment.en_savoir_plus')}
                  </Text>
                </TouchableOpacity>
                {showExpiryInfo && hint(t('ecommerce_payment.passe_ce_delai_sans_paiement'))}
              </View>
            )}
          </View>

          <View style={{ gap: 6 }}>
            <Text style={[styles.settingLabel, { fontSize: FontSize.sm, fontWeight: '600' }]}>{t('ecommerce_payment.consignes_label')}</Text>
            <TextInput
              style={[styles.input, styles.textArea, { marginBottom: 0 }]}
              value={draft.payment_instructions || ''}
              onChangeText={(value) => onChange({ payment_instructions: value })}
              placeholder={mobileMoney ? t('ecommerce_payment.autres_consignes_de_paiement_facultatif_virement') : t('ecommerce_payment.consignes_de_paiement_virement_especes_au')}
              placeholderTextColor={colors.textMuted}
              multiline
              editable={canEdit}
              accessibilityLabel={t('ecommerce_payment.consignes_label')}
            />
          </View>
        </>
      )}
    </View>
  );
}
