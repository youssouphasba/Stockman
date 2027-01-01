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

﻿import React, { useEffect, useMemo, useState } from 'react';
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
import { Link, useFocusEffect, useRouter } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import * as Localization from 'expo-localization';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import i18n from '../../services/i18n';

import { useAuth } from '../../contexts/AuthContext';
import { FOOD_PROFILE_DESCRIPTIONS, FoodProfileKey } from '../../../shared/restaurant';
import { useTheme } from '../../contexts/ThemeContext';
import { ApiError, auth, publicSettings } from '../../services/api';
import { COUNTRIES, Country, filterCountries, getCountryName } from '../../constants/countries';
import { BorderRadius, FontSize, Spacing } from '../../constants/theme';
import { getFlagFromCountryCode } from '../../utils/flags';
import KeyboardAwareModal from '../../components/KeyboardAwareModal';
import KeyboardOverlay from '../../components/KeyboardOverlay';

type SignupStep = 'role' | 'details' | 'business';
type SignupProfile = 'shopkeeper' | 'restaurant' | 'supplier';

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

export default function RegisterScreen() {
  const { t, i18n } = useTranslation();
  const { register } = useAuth();
  const { colors, glassStyle, isDark, setTheme } = useTheme();
  const router = useRouter();
  const { width, height } = useWindowDimensions();
  const compact = width < 390 || height < 760;
  const styles = useMemo(() => createStyles(colors, glassStyle, compact), [colors, glassStyle, compact]);
  // Durée de l'essai gratuit réglée par l'admin ; 30 jours si le serveur ne répond pas.
  const [trialDays, setTrialDays] = useState(30);
  useEffect(() => {
    publicSettings.getTrial().then((data) => { if (data?.days) setTrialDays(data.days); }).catch(() => undefined);
  }, []);
  const authText = {
    title: t('auth.register.title', 'Créer un compte'),
    chooseProfile: t('auth.register.chooseProfile', 'Choisissez votre profil'),
    shopkeeper: t('auth.register.shopkeeper', 'Commerçant'),
    shopkeeperAccount: t('auth.register.shopkeeperAccount', 'Compte commerçant'),
    shopkeeperDesc: t('auth.register.shopkeeperDesc', 'Gérez vos stocks, ventes et clients.'),
    restaurant: t('auth.register.restaurant', 'Restaurant'),
    restaurantAccount: t('auth.register.restaurantAccount', 'Compte restaurant'),
    restaurantDesc: t('auth.register.restaurantDesc', 'Restaurant, fast-food, boulangerie, traiteur : salle, cuisine et fiches techniques.'),
    supplier: t('auth.register.supplier', 'Fournisseur / Grossiste'),
    supplierAccount: t('auth.register.supplierAccount', 'Compte fournisseur / grossiste'),
    supplierDesc: t('auth.register.supplierDesc', 'Publiez votre catalogue et recevez des commandes.'),
    alreadyHaveAccount: t('auth.register.alreadyHaveAccount', 'Déjà un compte ?'),
    name: t('auth.register.name', 'Nom'),
    namePlaceholder: t('auth.register.namePlaceholder', 'Votre nom'),
    countryCurrency: t('auth.register.countryCurrency', 'Pays et devise'),
    phone: t('auth.register.phone', 'Téléphone'),
    phonePlaceholder: t('auth.register.phonePlaceholder', 'Numéro local'),
    email: t('auth.register.email', 'Email'),
    password: t('auth.register.password', 'Mot de passe'),
    passwordPlaceholder: t('auth.register.passwordPlaceholder', 'Minimum 8 caractères'),
    confirmPassword: t('auth.register.confirmPassword', 'Confirmer le mot de passe'),
    confirmPasswordPlaceholder: t('auth.register.confirmPasswordPlaceholder', 'Confirmez votre mot de passe'),
    continue: t('auth.register.continue', 'Continuer'),
    businessType: t('auth.register.businessType', "Secteur d'activité"),
    selectBusinessType: t('auth.register.selectBusinessType', 'Choisissez un secteur'),
    howDidYouHear: t('auth.register.howDidYouHear', 'Comment avez-vous connu Stockman ?'),
    howDidYouHearPlaceholder: t('auth.register.howDidYouHearPlaceholder', 'Ex. : Facebook, ami, client, Google'),
    createAccount: t('auth.register.createAccount', 'Créer mon compte'),
    whatsappNote: t('auth.register.whatsappNote', 'En créant votre compte, vous recevrez sur WhatsApp les messages Stockman Pro liés à votre compte et à l’aide au démarrage. Répondez STOP à tout moment pour ne plus les recevoir.'),
    trialNote: t('auth.register.trialNote', { days: trialDays, defaultValue: '{{days}} jours gratuits • Sans carte bancaire' }),
    errorFillRequired: t('auth.register.errorFillRequired', 'Veuillez remplir tous les champs obligatoires.'),
    errorSelectSector: t('auth.register.errorSelectSector', "Veuillez sélectionner votre secteur d'activité."),
    errorPasswordLength: t('auth.register.errorPasswordLength', 'Le mot de passe doit contenir au moins 8 caractères.'),
    errorPasswordsMismatch: t('auth.register.errorPasswordsMismatch', 'Les mots de passe ne correspondent pas.'),
    errorTerms: t('auth.register.errorTerms', 'Veuillez accepter les CGU et la Politique de confidentialité.'),
    acceptTerms: t('auth.register.acceptTerms', "J'accepte les"),
    acceptPrivacy: t('auth.register.acceptPrivacy', "J'accepte la"),
    changeProfile: t('auth.register.changeProfile', 'Changer de profil'),
  };

  const [step, setStep] = useState<SignupStep>('role');
  const [supplierRegistration, setSupplierRegistration] = useState<'checking' | 'enabled' | 'disabled' | 'unavailable'>('checking');
  const [restaurantRegistration, setRestaurantRegistration] = useState<'checking' | 'enabled' | 'disabled' | 'unavailable'>('checking');
  const [selectedRole, setSelectedRole] = useState<SignupProfile>('shopkeeper');
  const [name, setName] = useState('');
  const [storeName, setStoreName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [acceptedPrivacy, setAcceptedPrivacy] = useState(false);
  const [selectedCountry, setSelectedCountry] = useState<Country>(() => {
    try {
      const region = Localization.getLocales?.()?.[0]?.regionCode?.toUpperCase();
      if (region) {
        const match = COUNTRIES.find((c) => c.code.toUpperCase() === region);
        if (match) return match;
      }
    } catch {}
    return COUNTRIES[0];
  });
  const [showCountryModal, setShowCountryModal] = useState(false);
  const [countrySearch, setCountrySearch] = useState('');
  const [businessType, setBusinessType] = useState('');
  const [formStartedAt] = useState(() => Date.now());
  const [website, setWebsite] = useState('');
  const [showSectorModal, setShowSectorModal] = useState(false);
  const [sectorSearch, setSectorSearch] = useState('');
  const [howDidYouHear, setHowDidYouHear] = useState('');
  const [hasExistingWebsite, setHasExistingWebsite] = useState<boolean | null>(null);
  const [existingWebsiteUrl, setExistingWebsiteUrl] = useState('');

  useFocusEffect(React.useCallback(() => {
    if (step !== 'role') return;
    let active = true;
    setSupplierRegistration('checking');
    void auth.getSupplierRegistration().then(({ enabled }) => {
      if (active) setSupplierRegistration(enabled === true ? 'enabled' : 'disabled');
    }).catch(() => {
      if (active) setSupplierRegistration('unavailable');
    });
    setRestaurantRegistration('checking');
    void auth.getRestaurantRegistration().then(({ enabled }) => {
      if (active) setRestaurantRegistration(enabled === true ? 'enabled' : 'disabled');
    }).catch(() => {
      if (active) setRestaurantRegistration('unavailable');
    });
    return () => { active = false; };
  }, [step]));

  const supplierRegistrationEnabled = supplierRegistration === 'enabled';
  const supplierRegistrationLabel = supplierRegistrationEnabled ? authText.supplierDesc
    : supplierRegistration === 'checking' ? t('common.loading')
    : supplierRegistration === 'disabled' ? t('auth.register.supplierComingSoon')
    : t('auth.register.supplierAvailabilityUnavailable');
  const restaurantRegistrationEnabled = restaurantRegistration === 'enabled';
  const restaurantRegistrationLabel = restaurantRegistrationEnabled ? authText.restaurantDesc
    : restaurantRegistration === 'checking' ? t('common.loading')
    : restaurantRegistration === 'disabled' ? t('auth.register.restaurantComingSoon', "L'inscription des restaurants sera bientôt disponible.")
    : t('auth.register.restaurantAvailabilityUnavailable', "Vérification indisponible pour le moment.");

  function toggleThemeQuick() {
    void setTheme(isDark ? 'light' : 'dark');
  }

  const openLegalDoc = async (url: string) => {
    try {
      await WebBrowser.openBrowserAsync(url);
    } catch {
      setError(t('auth.register.errorRegister'));
    }
  };

  const filteredCountries = useMemo(
    () => filterCountries(countrySearch, i18n.language),
    [countrySearch, i18n.language],
  );

  const activeSectors = selectedRole === 'restaurant' ? RESTAURANT_SECTORS : COMMERCE_SECTORS;

  const filteredSectors = useMemo(() => {
    const query = sectorSearch.trim().toLowerCase();
    if (!query) return activeSectors;
    return activeSectors.filter((sector) => sector.label.toLowerCase().includes(query));
  }, [sectorSearch, activeSectors]);

  const selectedSector = ALL_SECTORS.find((sector) => sector.key === businessType);
  const freeSiteSlug = useMemo(() => {
    const cleaned = (storeName || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
    return cleaned || 'votre-boutique';
  }, [storeName]);
  const phonePlaceholder = `${t('auth.register.phonePlaceholder')} (${getCountryName(selectedCountry, i18n.language)})`;

  async function handleRegister() {
    if (selectedRole === 'supplier' && !supplierRegistrationEnabled) {
      setError(supplierRegistrationLabel);
      return;
    }
    if (selectedRole === 'restaurant' && !restaurantRegistrationEnabled) {
      setError(restaurantRegistrationLabel);
      return;
    }
    const phoneRequired = selectedRole === 'shopkeeper' || selectedRole === 'restaurant';
    if (!name.trim() || !email.trim() || !password.trim() || (phoneRequired && !phone.trim())) {
      setError(authText.errorFillRequired);
      return;
    }
    if (!businessType) {
      setError(authText.errorSelectSector);
      return;
    }
    if (selectedRole === 'shopkeeper' && hasExistingWebsite === true && !existingWebsiteUrl.trim()) {
      setError(t('auth.register.errorWebsiteUrl', 'Saisissez l’adresse de votre site web ou sélectionnez « Non ».'));
      return;
    }

    const fullPhone = buildInternationalPhone(phone, selectedCountry.dialCode);

    if (password.length < 8) {
      setError(authText.errorPasswordLength);
      return;
    }
    if (password !== confirmPassword) {
      setError(authText.errorPasswordsMismatch);
      return;
    }
    if (!storeName.trim()) {
      setError(selectedRole === 'restaurant' ? "Veuillez indiquer le nom de votre établissement." : selectedRole === 'supplier' ? "Veuillez indiquer le nom de votre entreprise." : "Veuillez indiquer le nom de votre boutique.");
      return;
    }
    if (!acceptedTerms || !acceptedPrivacy) {
      setError(authText.errorTerms);
      return;
    }

    setError('');
    setLoading(true);
    try {
      const apiRole = selectedRole === 'supplier' ? 'supplier' : 'shopkeeper';
      const registeredUser = await register(
        email.trim(),
        password,
        name.trim(),
        apiRole,
        fullPhone || undefined,
        selectedCountry.currency,
        businessType,
        howDidYouHear,
        selectedCountry.code,
        apiRole === 'shopkeeper' ? 'starter' : undefined,
        'mobile',
        website,
        formStartedAt,
        storeName.trim(),
        (i18n.language || 'fr').split('-')[0].toLowerCase(),
        selectedRole === 'shopkeeper' && hasExistingWebsite !== null ? hasExistingWebsite : undefined,
        selectedRole === 'shopkeeper' && hasExistingWebsite === true ? existingWebsiteUrl.trim() : undefined,
      );

      if (registeredUser.required_verification === 'email' && !registeredUser.can_access_app) {
        router.replace('/(auth)/verify-email');
      } else if (registeredUser.required_verification === 'phone' && !registeredUser.can_access_app) {
        router.replace('/(auth)/verify-phone');
      } else {
        router.replace('/(tabs)');
      }
    } catch (e) {
      if (selectedRole === 'supplier' && e instanceof ApiError && e.status === 403) {
        setSupplierRegistration('disabled');
        setError(t('auth.register.supplierComingSoon'));
      } else {
        setError(e instanceof ApiError ? e.message : t('auth.register.errorRegister'));
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <LinearGradient colors={[colors.bgDark, colors.bgMid, colors.bgLight]} style={styles.gradient}>
      <KeyboardOverlay style={styles.container}>
        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          <TextInput value={website} onChangeText={setWebsite} style={{ position: 'absolute', opacity: 0, height: 1, width: 1 }} autoComplete="off" importantForAccessibility="no-hide-descendants" accessibilityElementsHidden />
          <View style={styles.header}>
            <TouchableOpacity style={styles.themeBtn} onPress={toggleThemeQuick} activeOpacity={0.85}>
              <Ionicons name={isDark ? 'sunny-outline' : 'moon-outline'} size={20} color={colors.text} />
            </TouchableOpacity>
            <View style={styles.iconCircle}>
              <Ionicons name="person-add" size={36} color={colors.primary} />
            </View>
            <Text style={styles.title} numberOfLines={1} adjustsFontSizeToFit>{authText.title}</Text>
            <Text style={styles.subtitle}>
              {step === 'role'
                ? authText.chooseProfile
                : selectedRole === 'restaurant'
                  ? authText.restaurantAccount
                  : selectedRole === 'shopkeeper'
                    ? authText.shopkeeperAccount
                    : authText.supplierAccount}
            </Text>
          </View>

          {step === 'role' ? (
            <View style={styles.card}>
              <TouchableOpacity
                style={[styles.roleCard, selectedRole === 'shopkeeper' && styles.roleCardActive]}
                onPress={() => {
                  setSelectedRole('shopkeeper');
                  if (RESTAURANT_SECTORS.some((s) => s.key === businessType)) setBusinessType('');
                  setStep('details');
                }}
              >
                <View style={[styles.roleIcon, { backgroundColor: `${colors.primary}20` }]}>
                  <Ionicons name="storefront-outline" size={30} color={colors.primary} />
                </View>
                <View style={styles.roleInfo}>
                  <Text style={styles.roleTitle} numberOfLines={1} adjustsFontSizeToFit>{authText.shopkeeper}</Text>
                  <Text style={styles.roleDesc} numberOfLines={2} ellipsizeMode="tail">{authText.shopkeeperDesc}</Text>
                </View>
                <Ionicons name="chevron-forward" size={24} color={colors.textMuted} />
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.roleCard, selectedRole === 'restaurant' && styles.roleCardActive, !restaurantRegistrationEnabled && { opacity: 0.65 }]}
                disabled={!restaurantRegistrationEnabled}
                accessibilityRole="button"
                accessibilityState={{ disabled: !restaurantRegistrationEnabled, busy: restaurantRegistration === 'checking' }}
                onPress={() => {
                  if (!restaurantRegistrationEnabled) return;
                  setSelectedRole('restaurant');
                  if (!RESTAURANT_SECTORS.some((s) => s.key === businessType)) setBusinessType('restaurant');
                  setStep('details');
                }}
              >
                <View style={[styles.roleIcon, { backgroundColor: `${colors.warning}20` }]}>
                  <Ionicons name="restaurant-outline" size={30} color={colors.warning} />
                </View>
                <View style={styles.roleInfo}>
                  <Text style={styles.roleTitle} numberOfLines={1} adjustsFontSizeToFit>{authText.restaurant}</Text>
                  <Text style={styles.roleDesc} numberOfLines={2} ellipsizeMode="tail">{restaurantRegistrationLabel}</Text>
                </View>
                {restaurantRegistrationEnabled && <Ionicons name="chevron-forward" size={24} color={colors.textMuted} />}
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.roleCard, selectedRole === 'supplier' && styles.roleCardActive]}
                disabled={!supplierRegistrationEnabled}
                accessibilityRole="button"
                accessibilityState={{ disabled: !supplierRegistrationEnabled, busy: supplierRegistration === 'checking' }}
                onPress={() => {
                  if (!supplierRegistrationEnabled) return;
                  setSelectedRole('supplier');
                  setStep('details');
                }}
              >
                <View style={[styles.roleIcon, { backgroundColor: `${colors.secondary}20` }]}>
                  <Ionicons name="cube-outline" size={30} color={colors.secondary} />
                </View>
                <View style={styles.roleInfo}>
                  <Text style={styles.roleTitle} numberOfLines={1} adjustsFontSizeToFit>{authText.supplier}</Text>
                  <Text style={styles.roleDesc}>{supplierRegistrationLabel}</Text>
                </View>
                {supplierRegistrationEnabled && <Ionicons name="chevron-forward" size={24} color={colors.textMuted} />}
              </TouchableOpacity>

              <View style={styles.footer}>
                <Text style={styles.footerText}>{authText.alreadyHaveAccount} </Text>
                <Link href="/(auth)/login" asChild>
                  <TouchableOpacity>
                    <Text style={styles.footerLink}>{t('auth.login.signIn')}</Text>
                  </TouchableOpacity>
                </Link>
              </View>
            </View>
          ) : (
            <View style={styles.card}>
              <TouchableOpacity
                style={styles.backRow}
                onPress={() => setStep(step === 'business' ? 'details' : 'role')}
              >
                <Ionicons name="arrow-back" size={18} color={colors.primary} />
                <Text style={styles.backText}>
                  {step === 'business' ? t('common.back') || 'Retour' : authText.changeProfile}
                </Text>
              </TouchableOpacity>

              {error ? (
                <View style={styles.errorBox}>
                  <Ionicons name="alert-circle" size={18} color={colors.danger} />
                  <Text style={styles.errorText}>{error}</Text>
                </View>
              ) : null}

              {step === 'details' && (
                <>
                  <Field label={authText.name} styles={styles}>
                    <InputWrapper icon="person-outline" styles={styles} colors={colors}>
                      <TextInput
                        style={styles.input}
                        placeholder={authText.namePlaceholder}
                        placeholderTextColor={colors.textMuted}
                        value={name}
                        onChangeText={setName}
                        autoComplete="name"
                      />
                    </InputWrapper>
                  </Field>

                  <Field label={authText.countryCurrency} styles={styles}>
                    <TouchableOpacity style={styles.selector} onPress={() => setShowCountryModal(true)}>
                      <Text style={styles.selectorFlag}>{getCountryFlag(selectedCountry)}</Text>
                      <Text style={styles.selectorValue} numberOfLines={1} ellipsizeMode="tail">{getCountryName(selectedCountry, i18n.language)}</Text>
                      <View style={styles.badge}>
                        <Text style={styles.badgeText}>{selectedCountry.currency}</Text>
                      </View>
                      <Ionicons name="chevron-down" size={18} color={colors.textMuted} />
                    </TouchableOpacity>
                  </Field>

                  <Field label={authText.phone} styles={styles}>
                    <InputWrapper styles={styles} colors={colors}>
                      <View style={styles.dialCodeBox}>
                        <Text style={styles.dialCodeText}>{selectedCountry.dialCode}</Text>
                      </View>
                      <TextInput
                        style={styles.inputWithPrefix}
                        placeholder={phonePlaceholder}
                        placeholderTextColor={colors.textMuted}
                        value={phone}
                        onChangeText={(value) => {
                          const dialDigits = selectedCountry.dialCode.replace(/\D/g, '');
                          const compact = value.replace(/[\s().-]+/g, '');
                          if (compact.startsWith(selectedCountry.dialCode)) {
                            setPhone(compact.slice(selectedCountry.dialCode.length));
                            return;
                          }
                          if (dialDigits && compact.startsWith(`00${dialDigits}`)) {
                            setPhone(compact.slice(dialDigits.length + 2));
                            return;
                          }
                          if (dialDigits && compact.startsWith(dialDigits) && compact.length >= dialDigits.length + 7) {
                            setPhone(compact.slice(dialDigits.length));
                            return;
                          }
                          setPhone(value);
                        }}
                        keyboardType="phone-pad"
                        autoComplete="tel"
                      />
                    </InputWrapper>
                  </Field>

                  <Field label={authText.email} styles={styles}>
                    <InputWrapper icon="mail-outline" styles={styles} colors={colors}>
                      <TextInput
                        style={styles.input}
                        placeholder={t('auth.register.emailPlaceholder')}
                        placeholderTextColor={colors.textMuted}
                        value={email}
                        onChangeText={setEmail}
                        keyboardType="email-address"
                        autoCapitalize="none"
                        autoComplete="email"
                      />
                    </InputWrapper>
                  </Field>

                  <Field label={authText.password} styles={styles}>
                    <InputWrapper icon="lock-closed-outline" styles={styles} colors={colors}>
                      <TextInput
                        style={[styles.input, styles.inputPassword]}
                        placeholder={authText.passwordPlaceholder}
                        placeholderTextColor={colors.textMuted}
                        value={password}
                        onChangeText={setPassword}
                        secureTextEntry={!showPassword}
                        autoComplete="new-password"
                      />
                      <TouchableOpacity onPress={() => setShowPassword((prev) => !prev)} style={styles.eyeButton}>
                        <Ionicons name={showPassword ? 'eye-off-outline' : 'eye-outline'} size={20} color={colors.textMuted} />
                      </TouchableOpacity>
                    </InputWrapper>
                  </Field>

                  <Field label={authText.confirmPassword} styles={styles}>
                    <InputWrapper icon="shield-checkmark-outline" styles={styles} colors={colors}>
                      <TextInput
                        style={styles.input}
                        placeholder={authText.confirmPasswordPlaceholder}
                        placeholderTextColor={colors.textMuted}
                        value={confirmPassword}
                        onChangeText={setConfirmPassword}
                        secureTextEntry={!showPassword}
                        autoComplete="new-password"
                      />
                    </InputWrapper>
                  </Field>

                  <TouchableOpacity
                    style={[styles.button, styles.buttonSecondary]}
                    onPress={() => {
                      const phoneRequired = selectedRole === 'shopkeeper';
                      if (!name.trim() || !email.trim() || !password.trim() || (phoneRequired && !phone.trim())) {
                        setError(authText.errorFillRequired);
                        return;
                      }
                      if (password.length < 8) {
                        setError(authText.errorPasswordLength);
                        return;
                      }
                      if (password !== confirmPassword) {
                        setError(authText.errorPasswordsMismatch);
                        return;
                      }
                      setError('');
                      setStep('business');
                    }}
                  >
                    <Text style={styles.buttonSecondaryText}>{authText.continue}</Text>
                  </TouchableOpacity>
                </>
              )}

              {step === 'business' && (
                <>
                  <Field
                    label={
                      selectedRole === 'restaurant'
                        ? "Nom de l'établissement"
                        : selectedRole === 'supplier'
                          ? "Nom de l'entreprise"
                          : 'Nom de la boutique'
                    }
                    styles={styles}
                  >
                    <InputWrapper icon="storefront-outline" styles={styles} colors={colors}>
                      <TextInput
                        style={styles.input}
                        placeholder={
                          selectedRole === 'restaurant'
                            ? 'Ex. Restaurant Le Teranga'
                            : selectedRole === 'supplier'
                              ? 'Ex. Distribution Diallo'
                              : 'Ex. Boutique Ndiaye'
                        }
                        placeholderTextColor={colors.textMuted}
                        value={storeName}
                        onChangeText={setStoreName}
                        maxLength={100}
                      />
                    </InputWrapper>
                  </Field>

                  <Field label={authText.businessType} styles={styles}>
                    <TouchableOpacity style={styles.selector} onPress={() => setShowSectorModal(true)}>
                      <View style={styles.selectorLeft}>
                        <Ionicons
                          name={(selectedSector?.icon || 'briefcase-outline') as keyof typeof Ionicons.glyphMap}
                          size={18}
                          color={colors.primary}
                        />
                        <Text style={styles.selectorValue} numberOfLines={1} ellipsizeMode="tail">
                          {selectedSector?.label || authText.selectBusinessType}
                        </Text>
                      </View>
                      <Ionicons name="chevron-down" size={18} color={colors.textMuted} />
                    </TouchableOpacity>
                  </Field>

                  {selectedRole === 'shopkeeper' && (
                    <Field label={t('auth.register.hasWebsiteQuestion', 'Vous avez déjà un site web ?')} optional styles={styles}>
                      <View style={{ flexDirection: 'row', gap: 10 }}>
                        <TouchableOpacity
                          style={[
                            styles.selector,
                            {
                              flex: 1,
                              justifyContent: 'center',
                              borderColor: hasExistingWebsite === true ? colors.primary : colors.glassBorder,
                              backgroundColor: hasExistingWebsite === true ? `${colors.primary}20` : colors.inputBg,
                            },
                          ]}
                          accessibilityRole="radio"
                          accessibilityState={{ checked: hasExistingWebsite === true }}
                          onPress={() => { setHasExistingWebsite(true); setError(''); }}
                        >
                          <Ionicons
                            name="globe-outline"
                            size={16}
                            color={hasExistingWebsite === true ? colors.primary : colors.textSecondary}
                          />
                          <Text style={[styles.selectorValue, { marginLeft: 6, color: hasExistingWebsite === true ? colors.primary : colors.text }]}>
                            {t('common.yes', 'Oui')}
                          </Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={[
                            styles.selector,
                            {
                              flex: 1,
                              justifyContent: 'center',
                              borderColor: hasExistingWebsite === false ? colors.success : colors.glassBorder,
                              backgroundColor: hasExistingWebsite === false ? `${colors.success}20` : colors.inputBg,
                            },
                          ]}
                          accessibilityRole="radio"
                          accessibilityState={{ checked: hasExistingWebsite === false }}
                          onPress={() => { setHasExistingWebsite(false); setExistingWebsiteUrl(''); setError(''); }}
                        >
                          <Ionicons
                            name="storefront-outline"
                            size={16}
                            color={hasExistingWebsite === false ? colors.success : colors.textSecondary}
                          />
                          <Text style={[styles.selectorValue, { marginLeft: 6, color: hasExistingWebsite === false ? colors.success : colors.text }]}>
                            {t('common.no', 'Non')}
                          </Text>
                        </TouchableOpacity>
                      </View>

                      {hasExistingWebsite === true && (
                        <View style={{ marginTop: 10, gap: 6 }}>
                          <InputWrapper icon="link-outline" styles={styles} colors={colors}>
                            <TextInput
                              style={styles.input}
                              placeholder={t('auth.register.websiteUrlPlaceholder', 'https://maboutique.com')}
                              placeholderTextColor={colors.textMuted}
                              value={existingWebsiteUrl}
                              onChangeText={setExistingWebsiteUrl}
                              autoCapitalize="none"
                              autoCorrect={false}
                              keyboardType="url"
                              accessibilityLabel={t('auth.register.websiteUrlLabel', 'Adresse de votre site web')}
                            />
                          </InputWrapper>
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
                    </Field>
                  )}

                  <Field label={authText.howDidYouHear} optional styles={styles}>
                    <InputWrapper icon="megaphone-outline" styles={styles} colors={colors}>
                      <TextInput
                        style={styles.input}
                        placeholder={authText.howDidYouHearPlaceholder}
                        placeholderTextColor={colors.textMuted}
                        value={howDidYouHear}
                        onChangeText={setHowDidYouHear}
                      />
                    </InputWrapper>
                  </Field>

                  <View style={styles.checkRow}>
                    <TouchableOpacity onPress={() => setAcceptedTerms((prev) => !prev)}>
                      <Ionicons
                        name={acceptedTerms ? 'checkbox-outline' : 'square-outline'}
                        size={22}
                        color={acceptedTerms ? colors.primary : colors.textMuted}
                      />
                    </TouchableOpacity>
                    <Text style={styles.checkText}>
                      {authText.acceptTerms}{' '}
                      <Text style={styles.legalLink} onPress={() => openLegalDoc('https://stockman.pro/terms')}>
                        {t('common.terms')}
                      </Text>
                    </Text>
                  </View>

                  <View style={styles.checkRow}>
                    <TouchableOpacity onPress={() => setAcceptedPrivacy((prev) => !prev)}>
                      <Ionicons
                        name={acceptedPrivacy ? 'checkbox-outline' : 'square-outline'}
                        size={22}
                        color={acceptedPrivacy ? colors.primary : colors.textMuted}
                      />
                    </TouchableOpacity>
                    <Text style={styles.checkText}>
                      {authText.acceptPrivacy}{' '}
                      <Text style={styles.legalLink} onPress={() => openLegalDoc('https://stockman.pro/privacy')}>
                        {t('common.privacy')}
                      </Text>
                    </Text>
                  </View>

                  <TouchableOpacity style={[styles.button, loading && styles.buttonDisabled]} onPress={handleRegister} disabled={loading}>
                    {loading ? (
                      <ActivityIndicator size="small" color="#fff" />
                    ) : (
                      <>
                        <Text style={styles.buttonText}>{authText.createAccount}</Text>
                        <Ionicons name="arrow-forward" size={18} color="#fff" style={{ marginLeft: 8 }} />
                      </>
                    )}
                  </TouchableOpacity>

                  <Text style={styles.whatsappNote}>{authText.whatsappNote}</Text>

                  {selectedRole === 'shopkeeper' && (
                    <View style={styles.infoBox}>
                      <Ionicons name="gift-outline" size={16} color={colors.primary} />
                      <Text style={styles.infoText}>{authText.trialNote}</Text>
                    </View>
                  )}

                  <View style={styles.footer}>
                    <Text style={styles.footerText}>{authText.alreadyHaveAccount} </Text>
                    <Link href="/(auth)/login" asChild>
                      <TouchableOpacity>
                        <Text style={styles.footerLink}>{t('auth.login.signIn')}</Text>
                      </TouchableOpacity>
                    </Link>
                  </View>
                </>
              )}
            </View>
          )}
        </ScrollView>
      </KeyboardOverlay>

      <SelectionModal
        visible={showCountryModal}
        title={authText.countryCurrency}
        placeholder={t('common.search') || 'Rechercher'}
        query={countrySearch}
        onQueryChange={setCountrySearch}
        onClose={() => setShowCountryModal(false)}
        data={filteredCountries}
        keyExtractor={(item) => item.code}
        renderItem={(item) => (
          <TouchableOpacity
            style={styles.modalItem}
            onPress={() => {
              setSelectedCountry(item);
              setShowCountryModal(false);
              setCountrySearch('');
            }}
          >
            <Text style={styles.modalItemTitle}>{getCountryFlag(item)} {getCountryName(item, i18n.language)}</Text>
            <Text style={styles.modalItemMeta}>{item.dialCode} • {item.currency}</Text>
          </TouchableOpacity>
        )}
        styles={styles}
        colors={colors}
      />

      <SelectionModal
        visible={showSectorModal}
        title={authText.businessType}
        placeholder={t('common.search') || 'Rechercher'}
        query={sectorSearch}
        onQueryChange={setSectorSearch}
        onClose={() => setShowSectorModal(false)}
        data={filteredSectors}
        keyExtractor={(item) => item.key}
        renderItem={(item) => (
          <TouchableOpacity
            style={styles.modalItem}
            onPress={() => {
              setBusinessType(item.key);
              setShowSectorModal(false);
              setSectorSearch('');
            }}
          >
            <View style={{ flex: 1 }}>
              <Text style={styles.modalItemTitle}>{item.label}</Text>
              {(item.key in FOOD_PROFILE_DESCRIPTIONS) && (
                <Text style={styles.modalItemMeta}>{FOOD_PROFILE_DESCRIPTIONS[item.key as FoodProfileKey]}</Text>
              )}
            </View>
          </TouchableOpacity>
        )}
        styles={styles}
        colors={colors}
      />
    </LinearGradient>
  );
}

function Field({
  label,
  optional = false,
  children,
  styles,
}: {
  label: string;
  optional?: boolean;
  children: React.ReactNode;
  styles: ReturnType<typeof createStyles>;
}) {
  return (
    <View style={styles.inputGroup}>
      <Text style={styles.label}>
        {label}
        {optional ? <Text style={styles.optionalText}> (optionnel)</Text> : null}
      </Text>
      {children}
    </View>
  );
}

function InputWrapper({
  icon,
  children,
  styles,
  colors,
}: {
  icon?: keyof typeof Ionicons.glyphMap;
  children: React.ReactNode;
  styles: ReturnType<typeof createStyles>;
  colors: any;
}) {
  return (
    <View style={styles.inputWrapper}>
      {icon ? <Ionicons name={icon} size={20} color={colors.textMuted} style={styles.inputIcon} /> : null}
      {children}
    </View>
  );
}

function SelectionModal<T>({
  visible,
  title,
  placeholder,
  query,
  onQueryChange,
  onClose,
  data,
  keyExtractor,
  renderItem,
  styles,
  colors,
}: {
  visible: boolean;
  title: string;
  placeholder: string;
  query: string;
  onQueryChange: (value: string) => void;
  onClose: () => void;
  data: readonly T[];
  keyExtractor: (item: T) => string;
  renderItem: (item: T) => React.ReactElement;
  styles: ReturnType<typeof createStyles>;
  colors: any;
}) {
  if (!visible) return null;
  return (
    <KeyboardAwareModal
      visible={visible}
      onClose={onClose}
      backgroundColor={colors.card}
      borderColor={colors.border}
      maxHeightRatio={0.86}
      scroll={false}
    >
        <View style={styles.modalCard}>
          <View style={styles.modalHeader}>
            <Text style={styles.modalTitle}>{title}</Text>
            <TouchableOpacity onPress={onClose}>
              <Ionicons name="close" size={22} color={colors.textMuted} />
            </TouchableOpacity>
          </View>

          <View style={styles.searchBox}>
            <Ionicons name="search-outline" size={18} color={colors.textMuted} />
            <TextInput
              style={styles.searchInput}
              value={query}
              onChangeText={onQueryChange}
              placeholder={placeholder}
              placeholderTextColor={colors.textMuted}
            />
          </View>

          <FlatList
            data={data}
            keyExtractor={keyExtractor}
            renderItem={({ item }) => renderItem(item)}
            keyboardShouldPersistTaps="handled"
          />
        </View>
    </KeyboardAwareModal>
  );
}

const createStyles = (colors: any, glassStyle: any, compact: boolean) => StyleSheet.create({
  gradient: { flex: 1 },
  container: { flex: 1 },
  scroll: { padding: compact ? Spacing.md : Spacing.lg, paddingTop: compact ? 54 : 72, paddingBottom: 40 },
  header: { alignItems: 'center', marginBottom: compact ? Spacing.md : Spacing.lg },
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
    zIndex: 2,
  },
  iconCircle: {
    width: compact ? 58 : 72,
    height: compact ? 58 : 72,
    borderRadius: compact ? 29 : 36,
    backgroundColor: colors.glass,
    borderWidth: 1,
    borderColor: colors.glassBorder,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 14,
  },
  title: { fontSize: compact ? 24 : 28, fontWeight: '800', color: colors.text, textAlign: 'center', marginBottom: 8 },
  subtitle: { fontSize: FontSize.md, color: colors.textSecondary, textAlign: 'center', lineHeight: 22 },
  card: {
    ...glassStyle,
    borderRadius: BorderRadius.xl,
    padding: compact ? Spacing.md : Spacing.lg,
  },
  roleCard: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: compact ? 12 : 16,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.glassBorder,
    backgroundColor: colors.inputBg,
    marginBottom: 14,
  },
  roleCardActive: { borderColor: colors.primary, backgroundColor: `${colors.primary}12` },
  roleIcon: { width: compact ? 46 : 54, height: compact ? 46 : 54, borderRadius: 16, justifyContent: 'center', alignItems: 'center', marginRight: compact ? 10 : 14 },
  roleInfo: { flex: 1, minWidth: 0 },
  roleTitle: { fontSize: compact ? 16 : 18, fontWeight: '700', color: colors.text, marginBottom: 4 },
  roleDesc: { fontSize: FontSize.sm, color: colors.textMuted, lineHeight: 18 },
  backRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 18 },
  backText: { color: colors.primary, fontWeight: '700', marginLeft: 6 },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(239,68,68,0.12)',
    borderWidth: 1,
    borderColor: 'rgba(239,68,68,0.35)',
    borderRadius: 14,
    padding: 12,
    marginBottom: 16,
  },
  errorText: { color: colors.danger, marginLeft: 8, flex: 1, fontSize: FontSize.sm },
  inputGroup: { marginBottom: 16 },
  label: { color: colors.text, fontSize: FontSize.sm, fontWeight: '700', marginBottom: 8 },
  optionalText: { color: colors.textMuted, fontWeight: '500' },
  inputWrapper: {
    minHeight: 54,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.inputBg,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
  },
  inputIcon: { marginRight: 10 },
  input: { flex: 1, minWidth: 0, color: colors.text, fontSize: FontSize.md, paddingVertical: 14 },
  inputPassword: { paddingRight: 36 },
  eyeButton: { paddingLeft: 8 },
  selector: {
    minHeight: 54,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.inputBg,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
  },
  selectorLeft: { flexDirection: 'row', alignItems: 'center', flex: 1, gap: 10 },
  selectorFlag: { fontSize: 22, marginRight: 10 },
  selectorValue: { flex: 1, minWidth: 0, color: colors.text, fontSize: FontSize.md },
  badge: {
    backgroundColor: `${colors.primary}20`,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
    marginRight: 10,
  },
  badgeText: { color: colors.primary, fontSize: 12, fontWeight: '700' },
  dialCodeBox: {
    paddingRight: 10,
    marginRight: 10,
    borderRightWidth: 1,
    borderRightColor: colors.border,
  },
  dialCodeText: { color: colors.text, fontWeight: '700' },
  inputWithPrefix: { flex: 1, minWidth: 0, color: colors.text, fontSize: FontSize.md, paddingVertical: 14 },
  checkRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 12 },
  checkText: { color: colors.textSecondary, marginLeft: 10, flex: 1, lineHeight: 20 },
  legalLink: { color: colors.primary, fontWeight: '700' },
  button: {
    marginTop: 8,
    minHeight: 54,
    borderRadius: 14,
    backgroundColor: colors.primary,
    justifyContent: 'center',
    alignItems: 'center',
    flexDirection: 'row',
  },
  buttonSecondary: {
    backgroundColor: colors.inputBg,
    borderWidth: 1,
    borderColor: colors.primary,
  },
  buttonDisabled: { opacity: 0.7 },
  buttonText: { color: '#fff', fontWeight: '800', fontSize: FontSize.md },
  buttonSecondaryText: { color: colors.text, fontWeight: '800', fontSize: FontSize.md },
  infoBox: {
    marginTop: 14,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: `${colors.primary}12`,
    borderRadius: 12,
    padding: 12,
  },
  whatsappNote: { color: colors.textMuted, fontSize: 12, lineHeight: 17, textAlign: 'center', marginTop: 10 },
  infoText: { color: colors.primary, fontSize: FontSize.sm, marginLeft: 8, flex: 1, lineHeight: 18 },
  footer: { marginTop: 20, flexDirection: 'row', justifyContent: 'center', flexWrap: 'wrap' },
  footerText: { color: colors.textMuted },
  footerLink: { color: colors.primary, fontWeight: '700' },
  modalCard: {
    flex: 1,
  },
  modalHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 },
  modalTitle: { color: colors.text, fontSize: 18, fontWeight: '800' },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    paddingHorizontal: 12,
    marginBottom: 14,
    backgroundColor: colors.inputBg,
  },
  searchInput: { flex: 1, color: colors.text, paddingVertical: 12, marginLeft: 8 },
  modalItem: {
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  modalItemTitle: { color: colors.text, fontSize: FontSize.md, fontWeight: '700' },
  modalItemMeta: { color: colors.textMuted, fontSize: FontSize.sm, marginTop: 4 },
});
