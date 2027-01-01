function buildInternationalPhone(rawPhone: string, dialCode: string): string {
  const trimmed = rawPhone.trim();
  if (!trimmed) return '';
  const cleaned = trimmed.replace(/[\s().-]+/g, '');
  const dialDigits = dialCode.replace(/\D/g, '');
  if (cleaned.startsWith('+')) {
    const digits = cleaned.slice(1).replace(/\D/g, '');
    if (dialDigits && digits.startsWith(dialDigits + dialDigits) && digits.length - dialDigits.length >= dialDigits.length + 7) {
      return `+${digits.slice(dialDigits.length)}`;
    }
    return `+${digits}`;
  }
  if (cleaned.startsWith('00')) {
    const digits = cleaned.slice(2).replace(/\D/g, '');
    if (dialDigits && digits.startsWith(dialDigits + dialDigits) && digits.length - dialDigits.length >= dialDigits.length + 7) {
      return `+${digits.slice(dialDigits.length)}`;
    }
    return `+${digits}`;
  }
  const digits = cleaned.replace(/\D/g, '');
  if (dialDigits && digits.startsWith(dialDigits) && digits.length >= dialDigits.length + 7) {
    return `+${digits}`;
  }
  return `${dialCode}${digits}`;
}

import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import i18n from '../../services/i18n';

import { useAuth } from '../../contexts/AuthContext';
import { FOOD_PROFILE_DESCRIPTIONS, FoodProfileKey } from '../../../shared/restaurant';
import { auth as authApi } from '../../services/api';
import { useTheme } from '../../contexts/ThemeContext';
import { ApiError } from '../../services/api';
import { COUNTRIES, Country, filterCountries, getCountryName } from '../../constants/countries';
import { BorderRadius, FontSize, Spacing } from '../../constants/theme';
import { getFlagFromCountryCode } from '../../utils/flags';
import KeyboardAwareModal from '../../components/KeyboardAwareModal';
import KeyboardOverlay from '../../components/KeyboardOverlay';

const COMMERCE_SECTORS = [
  { key: 'epicerie', get label() { return i18n.t('auth.sectors.epicerie', { defaultValue: "Épicerie / Supérette / Supermarché" }); }, icon: 'cart-outline' },
  { key: 'pharmacie', get label() { return i18n.t('auth.sectors.pharmacie', { defaultValue: "Pharmacie / Parapharmacie" }); }, icon: 'medical-outline' },
  { key: 'vetements', get label() { return i18n.t('auth.sectors.vetements', { defaultValue: "Vêtements / Mode / Couture" }); }, icon: 'shirt-outline' },
  { key: 'bambinerie', get label() { return i18n.t('auth.sectors.bambinerie', { defaultValue: "Bambinerie / Enfants" }); }, icon: 'happy-outline' },
  { key: 'cosmetiques', get label() { return i18n.t('auth.sectors.cosmetiques', { defaultValue: "Cosmétiques / Beauté / Savonnerie" }); }, icon: 'sparkles-outline' },
  { key: 'electronique', get label() { return i18n.t('auth.sectors.electronique', { defaultValue: "Électronique / Téléphonie" }); }, icon: 'phone-portrait-outline' },
  { key: 'quincaillerie', get label() { return i18n.t('auth.sectors.quincaillerie', { defaultValue: "Quincaillerie / Matériaux" }); }, icon: 'hammer-outline' },
  { key: 'automobile', get label() { return i18n.t('auth.sectors.automobile', { defaultValue: "Pièces Auto / Garage" }); }, icon: 'car-outline' },
  { key: 'papeterie', get label() { return i18n.t('auth.sectors.papeterie', { defaultValue: "Papeterie / Imprimerie / Bureautique" }); }, icon: 'document-text-outline' },
  { key: 'artisanat', get label() { return i18n.t('auth.sectors.artisanat', { defaultValue: "Artisanat / Atelier / Fabrication" }); }, icon: 'color-palette-outline' },
  { key: 'autre', get label() { return i18n.t('auth.sectors.autre', { defaultValue: "Autre" }); }, icon: 'apps-outline' },
] as const;

const RESTAURANT_SECTORS = [
  { key: 'restaurant', get label() { return i18n.t('auth.sectors.restaurant', { defaultValue: "Restaurant" }); }, icon: 'restaurant-outline' },
  { key: 'fast_food', get label() { return i18n.t('auth.sectors.fast_food', { defaultValue: "Fast-food / Snack" }); }, icon: 'fast-food-outline' },
  { key: 'boulangerie', get label() { return i18n.t('auth.sectors.boulangerie', { defaultValue: "Boulangerie / Pâtisserie" }); }, icon: 'cafe-outline' },
  { key: 'traiteur', get label() { return i18n.t('auth.sectors.traiteur', { defaultValue: "Traiteur" }); }, icon: 'nutrition-outline' },
] as const;

const ALL_SECTORS = [...COMMERCE_SECTORS, ...RESTAURANT_SECTORS] as const;

function getCountryFlag(country: Country): string {
  return getFlagFromCountryCode(country.code);
}

export default function CompleteSocialProfileScreen() {
  const { t, i18n } = useTranslation();
  const { user, completeSocialProfile, logout } = useAuth();
  const { colors, glassStyle, isDark, setTheme } = useTheme();
  const router = useRouter();
  const { width, height } = useWindowDimensions();
  const compact = width < 390 || height < 760;
  const styles = useMemo(() => createStyles(colors, glassStyle, compact), [colors, glassStyle, compact]);

  const initialCountry = useMemo(
    () => COUNTRIES.find((country) => country.code === user?.country_code) || COUNTRIES[0],
    [user?.country_code],
  );

  const [name, setName] = useState(user?.name || '');
  const [selectedCountry, setSelectedCountry] = useState<Country>(initialCountry);
  const initialPhone = useMemo(() => {
    const existingPhone = (user?.phone || '').trim();
    if (!existingPhone) return '';
    const dialCode = initialCountry.dialCode;
    return existingPhone.startsWith(dialCode) ? existingPhone.slice(dialCode.length) : existingPhone;
  }, [initialCountry.dialCode, user?.phone]);
  const [showCountryModal, setShowCountryModal] = useState(false);
  const [countrySearch, setCountrySearch] = useState('');
  const [phone, setPhone] = useState(initialPhone);
  const [profileCategory, setProfileCategory] = useState<'shopkeeper' | 'restaurant'>(
    RESTAURANT_SECTORS.some((s) => s.key === (user?.business_type || '')) ? 'restaurant' : 'shopkeeper'
  );
  const [restaurantEnabled, setRestaurantEnabled] = useState(true);
  const [businessType, setBusinessType] = useState(user?.business_type || '');

  React.useEffect(() => {
    authApi.getRestaurantRegistration()
      .then(({ enabled }) => setRestaurantEnabled(enabled === true))
      .catch(() => setRestaurantEnabled(true));
  }, []);
  const [showSectorModal, setShowSectorModal] = useState(false);
  const [sectorSearch, setSectorSearch] = useState('');
  const [howDidYouHear, setHowDidYouHear] = useState(user?.how_did_you_hear || '');
  const [hasExistingWebsite, setHasExistingWebsite] = useState<boolean | null>(null);
  const [existingWebsiteUrl, setExistingWebsiteUrl] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  function toggleThemeQuick() {
    void setTheme(isDark ? 'light' : 'dark');
  }

  const filteredCountries = useMemo(
    () => filterCountries(countrySearch, i18n.language),
    [countrySearch, i18n.language],
  );

  const activeSectors = profileCategory === 'restaurant' ? RESTAURANT_SECTORS : COMMERCE_SECTORS;

  const filteredSectors = useMemo(() => {
    const query = sectorSearch.trim().toLowerCase();
    if (!query) return activeSectors;
    return activeSectors.filter((sector) => sector.label.toLowerCase().includes(query));
  }, [sectorSearch, activeSectors]);

  const selectedSector = ALL_SECTORS.find((sector) => sector.key === businessType);
  const freeSiteSlug = useMemo(() => {
    const cleaned = (name || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
    return cleaned || 'votre-boutique';
  }, [name]);

  async function handleSubmit() {
    if (!name.trim()) {
      setError(t('auth.completeSocialProfile.errorNameRequired'));
      return;
    }
    if (!businessType) {
      setError(t('auth.completeSocialProfile.errorBusinessTypeRequired'));
      return;
    }
    if (!phone.trim()) {
      setError(t('auth.completeSocialProfile.errorPhoneRequired'));
      return;
    }
    if (profileCategory === 'shopkeeper' && hasExistingWebsite === true && !existingWebsiteUrl.trim()) {
      setError(t('auth.register.errorWebsiteUrl', 'Saisissez l’adresse de votre site web ou sélectionnez « Non ».'));
      return;
    }

    const fullPhone = buildInternationalPhone(phone, selectedCountry.dialCode);

    setError('');
    setLoading(true);
    try {
      await completeSocialProfile({
        name: name.trim(),
        countryCode: selectedCountry.code,
        phone: fullPhone,
        businessType,
        referralSource: howDidYouHear,
        hasExistingWebsite: profileCategory === 'shopkeeper' && hasExistingWebsite !== null ? hasExistingWebsite : undefined,
        existingWebsiteUrl: profileCategory === 'shopkeeper' && hasExistingWebsite === true ? existingWebsiteUrl.trim() : undefined,
      });
      router.replace('/(auth)/verify-phone' as any);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t('auth.completeSocialProfile.errorSubmit'));
    } finally {
      setLoading(false);
    }
  }

  async function handleExit() {
    await logout();
    router.replace('/(auth)/login');
  }

  return (
    <LinearGradient colors={[colors.bgDark, colors.bgMid, colors.bgLight]} style={styles.gradient}>
      <KeyboardOverlay style={styles.container}>
        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          <View style={styles.header}>
            <TouchableOpacity style={styles.backBtn} onPress={handleExit}>
              <Ionicons name="arrow-back" size={22} color={colors.text} />
            </TouchableOpacity>
            <TouchableOpacity style={styles.themeBtn} onPress={toggleThemeQuick} activeOpacity={0.85}>
              <Ionicons name={isDark ? 'sunny-outline' : 'moon-outline'} size={20} color={colors.text} />
            </TouchableOpacity>
            <View style={styles.iconCircle}>
              <Ionicons name="business-outline" size={36} color={colors.primary} />
            </View>
            <Text style={styles.title} numberOfLines={2} adjustsFontSizeToFit>{t('auth.completeSocialProfile.title')}</Text>
            <Text style={styles.subtitle} numberOfLines={2}>{t('auth.completeSocialProfile.subtitle')}</Text>
          </View>

          <View style={styles.card}>
            {error ? (
              <View style={styles.errorBox}>
                <Ionicons name="alert-circle" size={18} color={colors.danger} />
                <Text style={styles.errorText}>{error}</Text>
              </View>
            ) : null}

            <View style={styles.inputGroup}>
              <Text style={styles.label}>{t('auth.register.name')}</Text>
              <View style={styles.inputWrapper}>
                <Ionicons name="person-outline" size={20} color={colors.textMuted} style={styles.inputIcon} />
                <TextInput
                  style={styles.input}
                  placeholder={t('auth.register.namePlaceholder')}
                  placeholderTextColor={colors.textMuted}
                  value={name}
                  onChangeText={setName}
                />
              </View>
            </View>

            <View style={styles.inputGroup}>
              <Text style={styles.label}>{t('auth.register.countryCurrency')}</Text>
              <TouchableOpacity style={styles.selector} onPress={() => setShowCountryModal(true)} activeOpacity={0.85}>
                <View style={styles.selectorInfo}>
                  <Text style={styles.selectorFlag}>{getCountryFlag(selectedCountry)}</Text>
                  <View>
                    <Text style={styles.selectorValue} numberOfLines={1} ellipsizeMode="tail">{getCountryName(selectedCountry, i18n.language)}</Text>
                    <Text style={styles.selectorHint}>
                      {selectedCountry.code} • {selectedCountry.currency}
                    </Text>
                  </View>
                </View>
                <Ionicons name="chevron-down" size={18} color={colors.textMuted} />
              </TouchableOpacity>
            </View>

            <View style={styles.inputGroup}>
              <Text style={styles.label}>{t('auth.register.phone')}</Text>
              <View style={styles.inputWrapper}>
                <Text style={styles.dialCode}>{selectedCountry.dialCode}</Text>
                <TextInput
                  style={styles.input}
                  placeholder={t('auth.register.phonePlaceholder')}
                  placeholderTextColor={colors.textMuted}
                  value={phone}
                  onChangeText={setPhone}
                  keyboardType="phone-pad"
                />
              </View>
            </View>

            <View style={styles.inputGroup}>
              <Text style={styles.label}>Profil</Text>
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <TouchableOpacity
                  onPress={() => {
                    setProfileCategory('shopkeeper');
                    if (RESTAURANT_SECTORS.some((s) => s.key === businessType)) setBusinessType('');
                  }}
                  style={[
                    styles.selector,
                    {
                      flex: 1,
                      justifyContent: 'center',
                      borderColor: profileCategory === 'shopkeeper' ? colors.primary : colors.glassBorder,
                      backgroundColor: profileCategory === 'shopkeeper' ? `${colors.primary}20` : colors.inputBg,
                    },
                  ]}
                >
                  <Ionicons name="storefront-outline" size={16} color={profileCategory === 'shopkeeper' ? colors.primary : colors.textSecondary} />
                  <Text style={[styles.selectorValue, { marginLeft: 6, color: profileCategory === 'shopkeeper' ? colors.primary : colors.text }]}>
                    Commerçant
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  disabled={!restaurantEnabled}
                  onPress={() => {
                    if (!restaurantEnabled) return;
                    setProfileCategory('restaurant');
                    if (!RESTAURANT_SECTORS.some((s) => s.key === businessType)) setBusinessType('restaurant');
                  }}
                  style={[
                    styles.selector,
                    {
                      flex: 1,
                      justifyContent: 'center',
                      opacity: restaurantEnabled ? 1 : 0.45,
                      borderColor: profileCategory === 'restaurant' ? colors.warning : colors.glassBorder,
                      backgroundColor: profileCategory === 'restaurant' ? `${colors.warning}20` : colors.inputBg,
                    },
                  ]}
                >
                  <Ionicons name="restaurant-outline" size={16} color={profileCategory === 'restaurant' ? colors.warning : colors.textSecondary} />
                  <Text style={[styles.selectorValue, { marginLeft: 6, color: profileCategory === 'restaurant' ? colors.warning : colors.text }]}>
                    {restaurantEnabled ? 'Restaurant' : 'Restaurant (bientôt)'}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>

            <View style={styles.inputGroup}>
              <Text style={styles.label}>{t('auth.register.businessType')}</Text>
              <TouchableOpacity style={styles.selector} onPress={() => setShowSectorModal(true)} activeOpacity={0.85}>
                <View style={styles.selectorInfo}>
                  <Ionicons
                    name={(selectedSector?.icon as keyof typeof Ionicons.glyphMap) || 'briefcase-outline'}
                    size={18}
                    color={colors.primary}
                  />
                  <View>
                    <Text style={styles.selectorValue} numberOfLines={1} ellipsizeMode="tail">
                      {selectedSector?.label || t('auth.register.selectBusinessType')}
                    </Text>
                    <Text style={styles.selectorHint}>{t('auth.completeSocialProfile.businessHint')}</Text>
                  </View>
                </View>
                <Ionicons name="chevron-down" size={18} color={colors.textMuted} />
              </TouchableOpacity>
            </View>

            {profileCategory === 'shopkeeper' && (
              <View style={styles.inputGroup}>
                <Text style={styles.label}>{t('auth.register.hasWebsiteQuestion', 'Vous avez déjà un site web ?')}</Text>
                <View style={{ flexDirection: 'row', gap: 10 }}>
                  <TouchableOpacity
                    onPress={() => { setHasExistingWebsite(true); setError(''); }}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: hasExistingWebsite === true }}
                    style={[
                      styles.selector,
                      {
                        flex: 1,
                        justifyContent: 'center',
                        borderColor: hasExistingWebsite === true ? colors.primary : colors.glassBorder,
                        backgroundColor: hasExistingWebsite === true ? `${colors.primary}20` : colors.inputBg,
                      },
                    ]}
                  >
                    <Ionicons name="globe-outline" size={16} color={hasExistingWebsite === true ? colors.primary : colors.textSecondary} />
                    <Text style={[styles.selectorValue, { marginLeft: 6, color: hasExistingWebsite === true ? colors.primary : colors.text }]}>
                      {t('common.yes', 'Oui')}
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => { setHasExistingWebsite(false); setExistingWebsiteUrl(''); setError(''); }}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: hasExistingWebsite === false }}
                    style={[
                      styles.selector,
                      {
                        flex: 1,
                        justifyContent: 'center',
                        borderColor: hasExistingWebsite === false ? colors.success : colors.glassBorder,
                        backgroundColor: hasExistingWebsite === false ? `${colors.success}20` : colors.inputBg,
                      },
                    ]}
                  >
                    <Ionicons name="storefront-outline" size={16} color={hasExistingWebsite === false ? colors.success : colors.textSecondary} />
                    <Text style={[styles.selectorValue, { marginLeft: 6, color: hasExistingWebsite === false ? colors.success : colors.text }]}>
                      {t('common.no', 'Non')}
                    </Text>
                  </TouchableOpacity>
                </View>

                {hasExistingWebsite === true && (
                  <View style={{ marginTop: 10, gap: 6 }}>
                    <View style={styles.inputWrapper}>
                      <Ionicons name="link-outline" size={20} color={colors.textMuted} style={styles.inputIcon} />
                      <TextInput
                        style={styles.input}
                        placeholder={t('auth.register.websiteUrlPlaceholder', 'https://maboutique.com')}
                        placeholderTextColor={colors.textMuted}
                        value={existingWebsiteUrl}
                        onChangeText={setExistingWebsiteUrl}
                        autoCapitalize="none"
                        autoCorrect={false}
                        keyboardType="url"
                      />
                    </View>
                    <Text style={{ fontSize: FontSize.xs, color: colors.textSecondary, lineHeight: 18 }}>
                      {t(
                        'auth.register.websitePrepHint',
                        'Stockman commence à préparer automatiquement vos produits, catégories, variantes, photos et collections en arrière-plan dès votre inscription. Rien ne sera enregistré sans votre validation.',
                      )}
                    </Text>
                  </View>
                )}

                {hasExistingWebsite === false && (
                  <View
                    style={{
                      marginTop: 10,
                      flexDirection: 'row',
                      gap: 10,
                      padding: Spacing.sm + 2,
                      borderRadius: BorderRadius.md,
                      borderWidth: 1,
                      borderColor: `${colors.success}45`,
                      backgroundColor: `${colors.success}14`,
                    }}
                  >
                    <Ionicons name="sparkles-outline" size={20} color={colors.success} style={{ marginTop: 2 }} />
                    <View style={{ flex: 1, gap: 6 }}>
                      <Text style={{ fontSize: FontSize.sm, fontWeight: '700', color: colors.text }}>
                        {t('auth.register.freeSiteTitle', 'Stockman vous offre ce site gratuit !')}
                      </Text>
                      <View
                        style={{
                          alignSelf: 'flex-start',
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: 6,
                          paddingHorizontal: 10,
                          paddingVertical: 5,
                          borderRadius: BorderRadius.full,
                          borderWidth: 1,
                          borderColor: `${colors.success}55`,
                          backgroundColor: `${colors.success}22`,
                        }}
                      >
                        <Ionicons name="globe-outline" size={14} color={colors.success} />
                        <Text
                          selectable
                          style={{ fontSize: FontSize.xs, fontWeight: '700', color: colors.text }}
                        >
                          {freeSiteSlug}.stockman.pro
                        </Text>
                      </View>
                      <Text style={{ fontSize: FontSize.xs, color: colors.textSecondary, lineHeight: 18 }}>
                        {t(
                          'auth.register.freeSiteBody',
                          'Synchronisé automatiquement avec votre stock et personnalisable en quelques clics dès la création de votre compte.',
                        )}
                      </Text>
                    </View>
                  </View>
                )}
              </View>
            )}

            <View style={styles.inputGroup}>
              <Text style={styles.label}>{t('auth.register.howDidYouHear')}</Text>
              <View style={styles.inputWrapper}>
                <Ionicons name="megaphone-outline" size={20} color={colors.textMuted} style={styles.inputIcon} />
                <TextInput
                  style={styles.input}
                  placeholder={t('auth.register.howDidYouHearPlaceholder')}
                  placeholderTextColor={colors.textMuted}
                  value={howDidYouHear}
                  onChangeText={setHowDidYouHear}
                />
              </View>
            </View>

            <View style={styles.infoBox}>
              <Ionicons name="information-circle-outline" size={18} color={colors.primary} />
              <Text style={styles.infoText}>
                {t('auth.completeSocialProfile.info', {
                  currency: selectedCountry.currency,
                  country: getCountryName(selectedCountry, i18n.language),
                })}
              </Text>
            </View>

            <TouchableOpacity
              style={[styles.button, loading && styles.buttonDisabled]}
              onPress={handleSubmit}
              disabled={loading}
            >
              {loading ? (
                <ActivityIndicator color="#fff" />
              ) : (
                <Text style={styles.buttonText}>{t('auth.completeSocialProfile.submit')}</Text>
              )}
            </TouchableOpacity>
          </View>
        </ScrollView>
      </KeyboardOverlay>

      <KeyboardAwareModal
        visible={showCountryModal}
        onClose={() => setShowCountryModal(false)}
        backgroundColor={colors.bgDark}
        borderColor={colors.glassBorder}
        maxHeightRatio={0.86}
        scroll={false}
      >
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>{t('auth.completeSocialProfile.countryModalTitle')}</Text>
              <TouchableOpacity onPress={() => setShowCountryModal(false)}>
                <Ionicons name="close" size={24} color={colors.text} />
              </TouchableOpacity>
            </View>
            <View style={styles.modalSearch}>
              <Ionicons name="search-outline" size={18} color={colors.textMuted} style={styles.inputIcon} />
              <TextInput
                style={styles.modalSearchInput}
                placeholder={t('common.search')}
                placeholderTextColor={colors.textMuted}
                value={countrySearch}
                onChangeText={setCountrySearch}
              />
            </View>
            <FlatList
              data={filteredCountries}
              keyExtractor={(item) => item.code}
              keyboardShouldPersistTaps="handled"
              renderItem={({ item }) => (
                <TouchableOpacity
                  style={styles.modalItem}
                  onPress={() => {
                    setSelectedCountry(item);
                    setShowCountryModal(false);
                    setCountrySearch('');
                  }}
                >
                  <Text style={styles.selectorFlag}>{getCountryFlag(item)}</Text>
                  <View style={styles.modalItemText}>
                    <Text style={styles.modalItemTitle}>{getCountryName(item, i18n.language)}</Text>
                    <Text style={styles.modalItemSubtitle}>{item.code} • {item.currency}</Text>
                  </View>
                </TouchableOpacity>
              )}
            />
          </View>
      </KeyboardAwareModal>

      <KeyboardAwareModal
        visible={showSectorModal}
        onClose={() => setShowSectorModal(false)}
        backgroundColor={colors.bgDark}
        borderColor={colors.glassBorder}
        maxHeightRatio={0.86}
        scroll={false}
      >
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>{t('auth.completeSocialProfile.sectorModalTitle')}</Text>
              <TouchableOpacity onPress={() => setShowSectorModal(false)}>
                <Ionicons name="close" size={24} color={colors.text} />
              </TouchableOpacity>
            </View>
            <View style={styles.modalSearch}>
              <Ionicons name="search-outline" size={18} color={colors.textMuted} style={styles.inputIcon} />
              <TextInput
                style={styles.modalSearchInput}
                placeholder={t('common.search')}
                placeholderTextColor={colors.textMuted}
                value={sectorSearch}
                onChangeText={setSectorSearch}
              />
            </View>
            <FlatList
              data={filteredSectors}
              keyExtractor={(item) => item.key}
              keyboardShouldPersistTaps="handled"
              renderItem={({ item }) => (
                <TouchableOpacity
                  style={styles.modalItem}
                  onPress={() => {
                    setBusinessType(item.key);
                    setShowSectorModal(false);
                    setSectorSearch('');
                  }}
                >
                  <Ionicons name={item.icon as keyof typeof Ionicons.glyphMap} size={18} color={colors.primary} />
                  <View style={styles.modalItemText}>
                    <Text style={styles.modalItemTitle}>{item.label}</Text>
                    {(item.key in FOOD_PROFILE_DESCRIPTIONS) && (
                      <Text style={styles.modalItemSubtitle}>{FOOD_PROFILE_DESCRIPTIONS[item.key as FoodProfileKey]}</Text>
                    )}
                  </View>
                </TouchableOpacity>
              )}
            />
          </View>
      </KeyboardAwareModal>
    </LinearGradient>
  );
}

const createStyles = (colors: any, glassStyle: any, compact: boolean) => StyleSheet.create({
  gradient: { flex: 1 },
  container: { flex: 1 },
  scroll: {
    flexGrow: 1,
    justifyContent: 'center',
    padding: compact ? Spacing.md : Spacing.lg,
  },
  header: {
    alignItems: 'center',
    marginBottom: compact ? Spacing.lg : Spacing.xl,
  },
  backBtn: {
    position: 'absolute',
    left: 0,
    top: 0,
    padding: 6,
  },
  themeBtn: {
    position: 'absolute',
    right: 0,
    top: 0,
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.glass,
    borderWidth: 1,
    borderColor: colors.glassBorder,
    justifyContent: 'center',
    alignItems: 'center',
  },
  iconCircle: {
    width: compact ? 64 : 80,
    height: compact ? 64 : 80,
    borderRadius: compact ? 32 : 40,
    backgroundColor: colors.glass,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: Spacing.md,
  },
  title: {
    fontSize: compact ? FontSize.xl : FontSize.xxl,
    fontWeight: '700',
    color: colors.text,
    marginBottom: Spacing.xs,
    textAlign: 'center',
  },
  subtitle: {
    fontSize: FontSize.md,
    color: colors.textMuted,
    textAlign: 'center',
    maxWidth: 320,
  },
  card: {
    ...glassStyle,
    padding: compact ? Spacing.md : Spacing.lg,
    borderRadius: BorderRadius.xl,
    gap: Spacing.md,
  },
  inputGroup: {
    gap: Spacing.xs,
  },
  label: {
    color: colors.text,
    fontWeight: '600',
    fontSize: FontSize.sm,
  },
  inputWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.inputBg,
    borderRadius: BorderRadius.lg,
    borderWidth: 1,
    borderColor: colors.glassBorder,
    paddingHorizontal: Spacing.md,
  },
  inputIcon: {
    marginRight: Spacing.sm,
  },
  input: {
    flex: 1,
    minWidth: 0,
    color: colors.text,
    paddingVertical: 14,
    fontSize: FontSize.md,
  },
  dialCode: {
    color: colors.text,
    fontWeight: '700',
    marginRight: Spacing.sm,
  },
  selector: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.inputBg,
    borderRadius: BorderRadius.lg,
    borderWidth: 1,
    borderColor: colors.glassBorder,
    paddingHorizontal: Spacing.md,
    paddingVertical: 14,
  },
  selectorInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    flex: 1,
    minWidth: 0,
  },
  selectorFlag: {
    fontSize: 20,
  },
  selectorValue: {
    color: colors.text,
    fontSize: FontSize.md,
    fontWeight: '600',
    flexShrink: 1,
  },
  selectorHint: {
    color: colors.textMuted,
    fontSize: FontSize.sm,
  },
  infoBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.sm,
    backgroundColor: `${colors.primary}14`,
    borderRadius: BorderRadius.lg,
    padding: Spacing.md,
  },
  infoText: {
    flex: 1,
    color: colors.text,
    lineHeight: 20,
  },
  button: {
    backgroundColor: colors.primary,
    borderRadius: BorderRadius.lg,
    paddingVertical: 16,
    alignItems: 'center',
  },
  buttonDisabled: {
    opacity: 0.6,
  },
  buttonText: {
    color: '#fff',
    fontWeight: '700',
    fontSize: FontSize.md,
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    backgroundColor: `${colors.danger}15`,
    borderRadius: BorderRadius.lg,
    padding: Spacing.md,
  },
  errorText: {
    flex: 1,
    color: colors.danger,
  },
  modalCard: {
    flex: 1,
    gap: Spacing.md,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  modalTitle: {
    color: colors.text,
    fontSize: FontSize.lg,
    fontWeight: '700',
  },
  modalSearch: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.inputBg,
    borderRadius: BorderRadius.lg,
    borderWidth: 1,
    borderColor: colors.glassBorder,
    paddingHorizontal: Spacing.md,
  },
  modalSearchInput: {
    flex: 1,
    minWidth: 0,
    color: colors.text,
    paddingVertical: 14,
  },
  modalItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.glassBorder,
  },
  modalItemText: {
    flex: 1,
  },
  modalItemTitle: {
    color: colors.text,
    fontWeight: '600',
  },
  modalItemSubtitle: {
    color: colors.textMuted,
    fontSize: FontSize.sm,
    marginTop: 2,
  },
});
