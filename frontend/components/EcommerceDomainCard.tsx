import React, { useEffect, useRef, useState } from 'react';
import { Alert, AppState, Linking, Share, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import { useTheme } from '../contexts/ThemeContext';
import { BorderRadius, FontSize, Spacing } from '../constants/theme';
import { ecommerce, type EcommerceSite } from '../services/api';
import {
  DNS_PROVIDERS,
  describeDomainState,
  domainInputProblem,
  domainRecords,
  domainState,
  formatCheckedAt,
  providerDnsDashboardUrl,
  providerDnsTip,
  recordPurpose,
  redirectHint,
  shouldAutoCheck,
} from '../utils/ecommerceDomain';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../contexts/AuthContext';
import DomainPurchaseCard from './DomainPurchaseCard';
import DataMigrationModal from './DataMigrationModal';

type Props = {
  site: EcommerceSite;
  canEdit: boolean;
  styles: Record<string, any>;
  onSiteChange: (site: EcommerceSite) => void;
  onFeedback: (message: string, tone?: 'success' | 'error') => void;
};

// Les refus du serveur sont rédigés pour le commerçant ; les autres erreurs restent génériques.
function errorMessage(error: unknown, fallback: string) {
  const status = (error as { status?: number })?.status;
  const message = (error as { message?: string })?.message;
  return status && [400, 403, 409, 502].includes(status) && message ? message : fallback;
}

// Domaine du site : adresse Stockman, connexion d'un domaine en trois étapes et suivi de son état.
export default function EcommerceDomainCard({ site, canEdit, styles, onSiteChange, onFeedback }: Props) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const { user } = useAuth();
  const [domain, setDomain] = useState('');
  const [showWebsiteImport, setShowWebsiteImport] = useState(false);
  const [prefix, setPrefix] = useState(site.slug_prefix || site.slug);
  const [savingPrefix, setSavingPrefix] = useState(false);
  const [busy, setBusy] = useState<null | 'connect' | 'check' | 'disconnect'>(null);
  const [provider, setProvider] = useState<string | null>(null);
  const [detectedProviderKey, setDetectedProviderKey] = useState<string | null>(null);
  const [detectedProviderLabel, setDetectedProviderLabel] = useState<string | null>(null);
  const [showAllProviders, setShowAllProviders] = useState(false);
  const [showManualDns, setShowManualDns] = useState(false);
  const [showBackupAddress, setShowBackupAddress] = useState(false);
  const [showRecords, setShowRecords] = useState(false);
  const [autoConnectUrl, setAutoConnectUrl] = useState<string | null>(null);
  const autoChecked = useRef<string | null>(null);
  const autoConnectChecked = useRef<string | null>(null);
  const autoConnectOpened = useRef(false);

  const state = domainState(site);
  const status = describeDomainState(site);
  const records = domainRecords(site);
  const checkedAt = formatCheckedAt(site.domain_checked_at);
  const redirect = redirectHint(site);
  const stockmanUrl = site.stockman_site_url || site.site_url;
  const toneColor = { neutral: colors.textMuted, progress: colors.info, warning: colors.warning, success: colors.success }[status.tone];
  const inputProblem = domain.trim() ? domainInputProblem(domain) : null;
  useEffect(() => { setPrefix(site.slug_prefix || site.slug); }, [site.slug_prefix, site.slug]);
  const prefixChanged = prefix.trim().toLowerCase() !== (site.slug_prefix || site.slug);
  const nextChange = site.slug_change_available_at ? new Date(site.slug_change_available_at) : null;
  const prefixLocked = !!nextChange && nextChange.getTime() > Date.now();
  const siteHost = records.find((record) => record.purpose === 'site')?.host || site.custom_domain || 'www.votredomaine.com';

  async function run(kind: 'connect' | 'check' | 'disconnect', action: () => Promise<EcommerceSite>, success: (next: EcommerceSite) => string, fallback: string) {
    if (busy) return;
    setBusy(kind);
    try {
      const next = await action();
      onSiteChange(next);
      onFeedback(success(next), 'success');
      return next;
    } catch (error) {
      onFeedback(errorMessage(error, fallback), 'error');
      return null;
    } finally {
      setBusy(null);
    }
  }

  // Tant que le domaine attend le DNS ou son certificat, une vérification part à l'ouverture.
  useEffect(() => {
    if (!canEdit || !site.custom_domain || autoChecked.current === site.custom_domain || !shouldAutoCheck(site)) return;
    autoChecked.current = site.custom_domain;
    ecommerce.checkDomain().then(onSiteChange).catch(() => undefined);
  }, [canEdit, site, onSiteChange]);

  // Détecte silencieusement l'hébergeur DNS (NS) et si Domain Connect (1 clic) est supporté.
  useEffect(() => {
    if (!canEdit || !site.custom_domain || state === 'not_connected' || state === 'active') {
      setAutoConnectUrl(null);
      setDetectedProviderKey(null);
      setDetectedProviderLabel(null);
      setProvider(null);
      setShowAllProviders(false);
      setShowManualDns(false);
      autoConnectChecked.current = null;
      return;
    }
    if (autoConnectChecked.current === site.custom_domain) return;
    autoConnectChecked.current = site.custom_domain;
    setAutoConnectUrl(null);
    setDetectedProviderKey(null);
    setDetectedProviderLabel(null);
    setProvider(null);
    setShowAllProviders(false);
    setShowManualDns(false);
    ecommerce.connectDomainAuto(site.custom_domain)
      .then((res) => {
        setAutoConnectUrl(res.automatic && res.connect_url ? res.connect_url : null);
        setDetectedProviderKey(res.detected_provider_key || null);
        setDetectedProviderLabel(res.detected_provider_label || null);
        setProvider(res.detected_provider_key || null);
      })
      .catch(() => {
        setAutoConnectUrl(null);
        setDetectedProviderKey(null);
        setDetectedProviderLabel(null);
        setProvider(null);
      });
  }, [canEdit, site.custom_domain, state]);

  // Retour de l'écran d'approbation du fournisseur : vérifier tout de suite,
  // sans attendre le délai de la vérification automatique à l'ouverture.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextState) => {
      if (nextState !== 'active' || !autoConnectOpened.current || !site.custom_domain) return;
      autoConnectOpened.current = false;
      ecommerce.checkDomain().then(onSiteChange).catch(() => undefined);
    });
    return () => subscription.remove();
  }, [site.custom_domain, onSiteChange]);

  async function connect() {
    const problem = domainInputProblem(domain);
    if (problem) {
      onFeedback(problem, 'error');
      return;
    }
    const next = await run('connect', () => ecommerce.connectDomain(domain.trim()), (value) => (domainState(value) === 'active' ? t('ecommerce_domain.domaine_connecte_votre_site_est_en') : t('ecommerce_domain.domaine_enregistre_ajoutez_maintenant_les_enregi')), t('ecommerce_domain.impossible_de_connecter_ce_domaine_pour'));
    if (next) setDomain('');
  }

  function check() {
    void run('check', () => ecommerce.checkDomain(), (value) => describeDomainState(value).title, t('ecommerce_domain.impossible_de_verifier_le_domaine_pour'));
  }

  function disconnect() {
    Alert.alert(
      t('ecommerce_domain.retirer_ce_domaine'),
      t('ecommerce_domain.remove_domain_message', { domain: site.custom_domain }),
      [
        { text: t('ecommerce_domain.annuler'), style: 'cancel' },
        { text: t('ecommerce_domain.retirer'), style: 'destructive', onPress: () => void run('disconnect', () => ecommerce.disconnectDomain(), () => t('ecommerce_domain.domaine_retire_votre_site_reste_en'), t('ecommerce_domain.impossible_de_retirer_le_domaine_pour')) },
      ],
    );
  }

  function savePrefix() {
    if (!prefixChanged || savingPrefix) return;
    Alert.alert(
      t('ecommerce_domain.modifier_le_prefixe'),
      t('ecommerce_domain.prefix_change_warning'),
      [
        { text: t('ecommerce_domain.annuler'), style: 'cancel' },
        { text: t('ecommerce_domain.modifier'), onPress: () => void (async () => {
          setSavingPrefix(true);
          try {
            const next = await ecommerce.updateSite({ slug_prefix: prefix.trim() });
            onSiteChange(next);
            onFeedback(t('ecommerce_domain.prefix_updated'), 'success');
          } catch (error) {
            onFeedback(errorMessage(error, t('ecommerce_domain.prefix_update_failed')), 'error');
          } finally { setSavingPrefix(false); }
        })() },
      ],
    );
  }

  async function copy(value: string, label: string) {
    try {
      await Clipboard.setStringAsync(value);
      onFeedback(t('ecommerce_domain.copied', { label }), 'success');
    } catch {
      onFeedback(t('ecommerce_domain.copy_failed'), 'error');
    }
  }

  async function open(url: string) {
    try {
      await Linking.openURL(url);
    } catch {
      onFeedback(t('ecommerce_domain.impossible_d_ouvrir_le_site_pour'), 'error');
    }
  }

  const smallButton = { flexDirection: 'row' as const, alignItems: 'center' as const, gap: 4, minHeight: 36, paddingHorizontal: Spacing.sm, borderRadius: BorderRadius.md, borderWidth: 1, borderColor: colors.divider };
  const actionButton = (color: string) => [styles.syncButton, { flex: 0, alignSelf: 'stretch' as const, minHeight: 48, backgroundColor: color + '15', borderColor: color + '40' }];

  function addressRow(label: string, url: string, canOpen: boolean) {
    return (
      <View style={[styles.metricCard, { gap: Spacing.xs }]}>
        <Text style={styles.metricLabel}>{label}</Text>
        <Text selectable style={[styles.metricValue, { fontSize: FontSize.sm }]}>{url}</Text>
        <View style={{ flexDirection: 'row', gap: Spacing.sm }}>
          <TouchableOpacity accessibilityRole="button" accessibilityLabel={`Copier ${label.toLowerCase()}`} style={smallButton} onPress={() => void copy(url, 'Lien')}>
            <Ionicons name="copy-outline" size={16} color={colors.text} />
            <Text style={styles.chipText}>{t('ecommerce_domain.copier')}</Text>
          </TouchableOpacity>
          {canOpen && (
            <TouchableOpacity accessibilityRole="button" accessibilityLabel={`Ouvrir ${label.toLowerCase()}`} style={smallButton} onPress={() => void open(url)}>
              <Ionicons name="open-outline" size={16} color={colors.text} />
              <Text style={styles.chipText}>{t('ecommerce_domain.ouvrir')}</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>
    );
  }

  const dnsInstructionsText = (() => {
    if (!records.length) return '';
    const domainName = site.custom_domain || siteHost;
    return [
      `Bonjour, voici les réglages DNS à ajouter pour connecter le nom de domaine ${domainName} à ma boutique Stockman :`,
      '',
      ...records.map((r, i) => `${i + 1}. Type : ${r.type} | Nom : ${r.name} | Valeur : ${r.value} (${recordPurpose(r, site)})`),
      '',
      'Merci de supprimer les anciens enregistrements A, AAAA ou CNAME sur ces mêmes noms si présents.',
    ].join('\n');
  })();

  async function shareDnsInstructions() {
    if (!dnsInstructionsText) return;
    try {
      await Share.share({ message: dnsInstructionsText });
    } catch {
      await Clipboard.setStringAsync(dnsInstructionsText);
      onFeedback('Instructions DNS copiées : vous pouvez les envoyer à votre technicien.', 'success');
    }
  }

  async function shareDnsWhatsapp() {
    if (!dnsInstructionsText) return;
    const url = `https://wa.me/?text=${encodeURIComponent(dnsInstructionsText)}`;
    try {
      await Linking.openURL(url);
    } catch {
      await shareDnsInstructions();
    }
  }

  const recordsBlock = (
    <View style={{ gap: Spacing.sm }}>
      {records.map((record) => (
        <View key={`${record.type}-${record.name}-${record.value}`} style={[styles.metricCard, { gap: Spacing.xs }]}>
          <Text style={[styles.settingDesc, { fontWeight: '700', color: colors.text }]}>{recordPurpose(record, site)}</Text>
          <View style={{ flexDirection: 'row', gap: Spacing.md }}>
            <View style={{ width: 64 }}>
              <Text style={styles.metricLabel}>{t('ecommerce_domain.type')}</Text>
              <Text selectable style={[styles.metricValue, { fontSize: FontSize.sm }]}>{record.type}</Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.metricLabel}>{t('ecommerce_domain.nom')}</Text>
              <Text selectable style={[styles.metricValue, { fontSize: FontSize.sm }]}>{record.name}</Text>
            </View>
          </View>
          <Text style={styles.metricLabel}>{t('ecommerce_domain.valeur')}</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.sm }}>
            <Text selectable style={[styles.metricValue, { flex: 1, fontSize: FontSize.sm }]}>{record.value}</Text>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel={t('ecommerce_domain.copy_record_value', { type: record.type, name: record.name })} style={smallButton} onPress={() => void copy(record.value, t('ecommerce_domain.value'))}>
              <Ionicons name="copy-outline" size={16} color={colors.text} />
              <Text style={styles.chipText}>{t('ecommerce_domain.copier')}</Text>
            </TouchableOpacity>
          </View>
        </View>
      ))}
      <Text style={styles.settingDesc}>{t('ecommerce_domain.remove_old_records', { host: siteHost })}</Text>
    </View>
  );

  const prefixDisabled = !prefixChanged || savingPrefix || prefixLocked;
  const detectedDashboard = providerDnsDashboardUrl(detectedProviderKey, detectedProviderLabel, site.custom_domain);
  const detectedTip = providerDnsTip(detectedProviderKey, detectedProviderLabel);
  const selectedProviderItem = DNS_PROVIDERS.find((item) => item.key === provider);
  const selectedDashboard = selectedProviderItem
    ? providerDnsDashboardUrl(selectedProviderItem.key, selectedProviderItem.label, site.custom_domain)
    : null;
  const shareButtonStyle = [styles.syncButton, { flex: 1, minHeight: 42, borderColor: colors.divider, backgroundColor: colors.glass }];

  const prefixEditorBlock = canEdit ? (
    <View style={{ gap: Spacing.sm }}>
      <Text style={[styles.settingLabel, { fontWeight: '700' }]}>{t('ecommerce_domain.modifier_le_prefixe')}</Text>
      <Text style={styles.settingDesc}>{t('ecommerce_domain.prefix_help')}</Text>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.xs }}>
        <TextInput
          style={[styles.input, { flex: 1, marginBottom: 0 }]}
          value={prefix}
          onChangeText={(value) => setPrefix(value.toLowerCase().replace(/[^a-z0-9-]/g, '-'))}
          placeholder="ma-boutique"
          placeholderTextColor={colors.textMuted}
          autoCapitalize="none"
          autoCorrect={false}
          editable={!savingPrefix && !prefixLocked}
          accessibilityLabel={t('ecommerce_domain.modifier_le_prefixe')}
        />
        <Text style={styles.settingDesc}>.stockman.pro</Text>
      </View>
      <Text style={styles.settingDesc}>
        {prefixLocked && nextChange
          ? t('ecommerce_domain.prefix_locked_until', { date: nextChange.toLocaleDateString() })
          : t('ecommerce_domain.prefix_preview', { prefix: prefix.trim() || 'ma-boutique' })}
      </Text>
      <TouchableOpacity
        accessibilityRole="button"
        accessibilityState={{ disabled: prefixDisabled }}
        style={[actionButton(colors.primary), prefixDisabled && { opacity: 0.45 }]}
        disabled={prefixDisabled}
        onPress={savePrefix}
      >
        <Ionicons name="create-outline" size={18} color={colors.primary} />
        <Text style={{ color: colors.primary, fontSize: FontSize.sm, fontWeight: '700' }}>{savingPrefix ? t('ecommerce_domain.saving') : t('ecommerce_domain.modifier_le_prefixe')}</Text>
      </TouchableOpacity>
    </View>
  ) : null;

  const manualDnsBlock = (
    <View style={{ gap: Spacing.sm }}>
      {detectedProviderLabel && !showAllProviders ? (
        <View style={[styles.metricCard, { gap: Spacing.sm, borderColor: colors.success + '45', backgroundColor: colors.success + '0D' }]}>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: Spacing.xs }}>
            <View style={[styles.badge, { backgroundColor: colors.success + '22' }]}>
              <Text style={{ color: colors.success, fontWeight: '700', fontSize: FontSize.xs }}>
                {t('ecommerce_domain.host_detected', { provider: detectedProviderLabel })}
              </Text>
            </View>
            <TouchableOpacity accessibilityRole="button" onPress={() => setShowAllProviders(true)}>
              <Text style={{ color: colors.primary, fontSize: FontSize.xs, fontWeight: '700' }}>Autre hébergeur ?</Text>
            </TouchableOpacity>
          </View>
          {!!detectedTip && <Text style={styles.settingDesc}>{detectedTip}</Text>}
          {detectedDashboard && (
            <TouchableOpacity
              accessibilityRole="button"
              style={[actionButton(colors.primary), { backgroundColor: colors.primary, borderColor: colors.primary }]}
              onPress={() => void open(detectedDashboard.url)}
            >
              <Ionicons name="open-outline" size={18} color="#fff" />
              <Text style={{ color: '#fff', fontSize: FontSize.sm, fontWeight: '700' }}>
                Ouvrir ma zone DNS {detectedDashboard.label}
              </Text>
            </TouchableOpacity>
          )}
        </View>
      ) : (
        <View style={{ gap: Spacing.sm }}>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: Spacing.xs }}>
            <Text style={[styles.settingDesc, { fontWeight: '700', color: colors.text }]}>{t('ecommerce_domain.ou_faire_ces_reglages')}</Text>
            {!!detectedProviderLabel && (
              <TouchableOpacity accessibilityRole="button" onPress={() => setShowAllProviders(false)}>
                <Text style={{ color: colors.primary, fontSize: FontSize.xs, fontWeight: '700' }}>
                  Revenir à {detectedProviderLabel}
                </Text>
              </TouchableOpacity>
            )}
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm }} accessibilityRole="radiogroup" accessibilityLabel={t('ecommerce_domain.fournisseur_du_domaine')}>
            {DNS_PROVIDERS.map((item) => {
              const active = provider === item.key;
              return (
                <TouchableOpacity
                  key={item.key}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: active }}
                  onPress={() => setProvider(active ? null : item.key)}
                  style={[styles.chip, { marginRight: 0, minHeight: 40, justifyContent: 'center' }, active && { borderColor: colors.primary, backgroundColor: colors.primary + '20' }]}
                >
                  <Text style={[styles.chipText, active && { color: colors.primary }]}>{item.label}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
          {!!selectedProviderItem && <Text style={styles.settingDesc}>{selectedProviderItem.tip}</Text>}
          {selectedDashboard && (
            <TouchableOpacity
              accessibilityRole="button"
              style={actionButton(colors.primary)}
              onPress={() => void open(selectedDashboard.url)}
            >
              <Ionicons name="open-outline" size={18} color={colors.primary} />
              <Text style={{ color: colors.primary, fontSize: FontSize.sm, fontWeight: '700' }}>
                Ouvrir ma zone DNS {selectedDashboard.label}
              </Text>
            </TouchableOpacity>
          )}
        </View>
      )}
      <Text style={[styles.settingLabel, { fontWeight: '700' }]}>{t('ecommerce_domain.enregistrements_a_creer_chez_votre_fournisseur')}</Text>
      {recordsBlock}
      {records.length > 0 && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm }}>
          <TouchableOpacity accessibilityRole="button" style={shareButtonStyle} onPress={() => void shareDnsWhatsapp()}>
            <Ionicons name="logo-whatsapp" size={16} color={colors.success} />
            <Text style={{ color: colors.text, fontSize: FontSize.xs, fontWeight: '700' }}>Envoyer par WhatsApp</Text>
          </TouchableOpacity>
          <TouchableOpacity accessibilityRole="button" style={shareButtonStyle} onPress={() => void shareDnsInstructions()}>
            <Ionicons name="share-outline" size={16} color={colors.primary} />
            <Text style={{ color: colors.text, fontSize: FontSize.xs, fontWeight: '700' }}>Partager au technicien</Text>
          </TouchableOpacity>
        </View>
      )}
    </View>
  );

  return (
    <View style={{ gap: Spacing.md, marginBottom: Spacing.md }}>
      <View accessibilityRole="summary" style={{ borderLeftWidth: 4, borderLeftColor: toneColor, backgroundColor: toneColor + '14', borderRadius: BorderRadius.md, padding: Spacing.md, gap: Spacing.xs }}>
        <Text style={[styles.settingLabel, { fontWeight: '700' }]}>{status.title}</Text>
        {state !== 'not_connected' && !!site.custom_domain && (
          <Text selectable style={[styles.metricValue, { fontSize: FontSize.sm, color: colors.text }]}>{site.custom_domain}</Text>
        )}
        <Text style={styles.settingDesc}>{status.text}</Text>
        {!!redirect && <Text style={[styles.settingDesc, site.domain_redirect_ready ? null : { color: colors.warning }]}>{redirect}</Text>}
      </View>

      {state === 'not_connected' && !!stockmanUrl && addressRow('Adresse Stockman', stockmanUrl, true)}
      {state === 'not_connected' && prefixEditorBlock}

      {state === 'not_connected' && canEdit && (
        <View style={{ gap: Spacing.sm }}>
          <Text style={[styles.settingLabel, { fontWeight: '700' }]}>{t('ecommerce_domain.connecter_votre_nom_de_domaine')}</Text>
          {[t('ecommerce_domain.saisissez_le_domaine_que_vous_possedez'), t('ecommerce_domain.ajoutez_chez_votre_fournisseur_les_enregistremen'), t('ecommerce_domain.lancez_la_verification_le_site_passe')].map((step, index) => (
            <View key={step} style={{ flexDirection: 'row', gap: Spacing.sm, alignItems: 'flex-start' }}>
              <View style={[styles.badge, { backgroundColor: colors.primary + '20' }]}>
                <Text style={{ color: colors.primary, fontWeight: '700', fontSize: FontSize.xs }}>{index + 1}</Text>
              </View>
              <Text style={[styles.settingDesc, { flex: 1 }]}>{step}</Text>
            </View>
          ))}
          <TextInput
            style={[styles.input, { marginBottom: 0 }]}
            value={domain}
            onChangeText={setDomain}
            placeholder={t('ecommerce_domain.votredomaine_com')}
            placeholderTextColor={colors.textMuted}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            editable={!busy}
            accessibilityLabel={t('ecommerce_domain.votre_nom_de_domaine')}
            onSubmitEditing={() => void connect()}
          />
          <Text style={[styles.settingDesc, inputProblem ? { color: colors.warning } : null]}>
            {inputProblem || t('ecommerce_domain.sans_https_avec_un_domaine_comme')}
          </Text>
          <TouchableOpacity
            accessibilityRole="button"
            style={[
              actionButton(colors.primary),
              { backgroundColor: colors.primary, borderColor: colors.primary },
              (!!busy || !domain.trim()) && { opacity: 0.55 },
            ]}
            disabled={!!busy || !domain.trim()}
            onPress={() => void connect()}
          >
            <Ionicons name="link-outline" size={18} color="#fff" />
            <Text style={{ color: '#fff', fontSize: FontSize.sm, fontWeight: '700' }}>{busy === 'connect' ? t('ecommerce_domain.connecting') : t('ecommerce_domain.connect_domain')}</Text>
          </TouchableOpacity>
        </View>
      )}

      {state === 'not_connected' && canEdit && !user?.parent_user_id && (
        <View style={[styles.metricCard, { gap: Spacing.xs, borderColor: colors.info + '45', backgroundColor: colors.info + '10' }]}>
          <Text style={[styles.settingLabel, { fontWeight: '700' }]}>Vous avez déjà des produits sur ce site ?</Text>
          <Text style={styles.settingDesc}>
            Importez automatiquement vos produits, catégories, variantes, photos et collections dans votre stock avant ou pendant le transfert.
          </Text>
          <TouchableOpacity
            accessibilityRole="button"
            style={[actionButton(colors.info), { marginTop: Spacing.xs }]}
            onPress={() => setShowWebsiteImport(true)}
          >
            <Ionicons name="globe-outline" size={18} color={colors.info} />
            <Text style={{ color: colors.info, fontSize: FontSize.sm, fontWeight: '700' }}>Importer les produits de ce site</Text>
          </TouchableOpacity>
        </View>
      )}

      {state === 'not_connected' && canEdit && (
        <DomainPurchaseCard styles={styles} onFeedback={onFeedback} ordersOnly={false} />
      )}

      {state === 'active' && !!site.custom_domain && addressRow(t('ecommerce_domain.votre_domaine'), `https://${site.custom_domain}`, true)}

      {state !== 'not_connected' && state !== 'active' && (
        <View style={{ gap: Spacing.sm }}>
          {autoConnectUrl ? (
            <>
              <View style={[styles.metricCard, { gap: Spacing.xs, borderColor: colors.primary + '55', backgroundColor: colors.primary + '10' }]}>
                <Text style={[styles.settingLabel, { fontWeight: '700', color: colors.primary }]}>{t('ecommerce_domain.auto_title')}</Text>
                <Text style={styles.settingDesc}>{t('ecommerce_domain.auto_text')}</Text>
                <TouchableOpacity
                  accessibilityRole="button"
                  style={[actionButton(colors.primary), { backgroundColor: colors.primary, borderColor: colors.primary }]}
                  onPress={() => { autoConnectOpened.current = true; void Linking.openURL(autoConnectUrl); }}
                >
                  <Ionicons name="flash-outline" size={18} color="#fff" />
                  <Text style={{ color: '#fff', fontSize: FontSize.sm, fontWeight: '700' }}>
                    {detectedProviderLabel ? `Connecter automatiquement avec ${detectedProviderLabel}` : t('ecommerce_domain.auto_button')}
                  </Text>
                </TouchableOpacity>
              </View>
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityState={{ expanded: showManualDns }}
                style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.xs, minHeight: 40 }}
                onPress={() => setShowManualDns((value) => !value)}
              >
                <Ionicons name={showManualDns ? 'chevron-up' : 'chevron-down'} size={18} color={colors.textMuted} />
                <Text style={styles.settingDesc}>Configurer manuellement</Text>
              </TouchableOpacity>
              {showManualDns && manualDnsBlock}
            </>
          ) : manualDnsBlock}
        </View>
      )}

      {state === 'active' && records.length > 0 && (
        <View style={{ gap: Spacing.sm }}>
          <TouchableOpacity accessibilityRole="button" accessibilityState={{ expanded: showRecords }} style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.xs, minHeight: 40 }} onPress={() => setShowRecords((value) => !value)}>
            <Ionicons name={showRecords ? 'chevron-up' : 'chevron-down'} size={18} color={colors.textMuted} />
            <Text style={styles.settingDesc}>{showRecords ? t('ecommerce_domain.masquer_les_enregistrements_dns') : t('ecommerce_domain.voir_les_enregistrements_dns')}</Text>
          </TouchableOpacity>
          {showRecords && recordsBlock}
        </View>
      )}

      {state !== 'not_connected' && canEdit && (
        <View style={{ gap: Spacing.sm }}>
          <TouchableOpacity accessibilityRole="button" style={actionButton(colors.info)} disabled={!!busy} onPress={check}>
            <Ionicons name="refresh-outline" size={18} color={colors.info} />
            <Text style={{ color: colors.info, fontSize: FontSize.sm, fontWeight: '700' }}>{busy === 'check' ? t('ecommerce_domain.verification') : state === 'active' ? t('ecommerce_domain.verifier_a_nouveau') : t('ecommerce_domain.verifier_maintenant')}</Text>
          </TouchableOpacity>
          {!!checkedAt && <Text style={[styles.settingDesc, { textAlign: 'center' }]}>{checkedAt}</Text>}
          <TouchableOpacity accessibilityRole="button" style={{ alignSelf: 'center', minHeight: 40, justifyContent: 'center' }} disabled={!!busy} onPress={disconnect}>
            <Text style={{ color: colors.danger, fontSize: FontSize.sm, fontWeight: '600' }}>{busy === 'disconnect' ? 'Retrait...' : 'Retirer ce domaine'}</Text>
          </TouchableOpacity>
        </View>
      )}

      {state !== 'not_connected' && canEdit && (
        <DomainPurchaseCard styles={styles} onFeedback={onFeedback} ordersOnly />
      )}

      {state !== 'not_connected' && (!!stockmanUrl || canEdit) && (
        <View style={{ borderTopWidth: 1, borderTopColor: colors.divider, paddingTop: Spacing.sm, gap: Spacing.sm }}>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityState={{ expanded: showBackupAddress }}
            style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: Spacing.sm, minHeight: 44 }}
            onPress={() => setShowBackupAddress((value) => !value)}
          >
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={[styles.settingLabel, { fontWeight: '600' }]}>Adresse Stockman de secours</Text>
              {!!stockmanUrl && <Text numberOfLines={1} style={styles.settingDesc}>{stockmanUrl}</Text>}
            </View>
            <Ionicons name={showBackupAddress ? 'chevron-up' : 'chevron-down'} size={18} color={colors.textMuted} />
          </TouchableOpacity>
          {showBackupAddress && (
            <View style={{ gap: Spacing.md }}>
              {!!stockmanUrl && addressRow('Adresse Stockman', stockmanUrl, true)}
              {prefixEditorBlock}
            </View>
          )}
        </View>
      )}

      <DataMigrationModal
        visible={showWebsiteImport}
        initialMode="website"
        initialWebsiteUrl={
          domain.trim()
            ? (domain.trim().startsWith('http') ? domain.trim() : `https://${domain.trim()}`)
            : (site.last_imported_website_url || '')
        }
        onClose={() => setShowWebsiteImport(false)}
        onImported={() => onFeedback('Produits importés depuis votre site dans votre stock.', 'success')}
      />
    </View>
  );
}
