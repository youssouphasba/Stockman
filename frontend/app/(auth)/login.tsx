import React, { useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  Platform,
  ScrollView,
  ActivityIndicator,
  Alert,
  useWindowDimensions,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Link, useRouter } from 'expo-router';
import * as SecureStore from 'expo-secure-store';
import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import Constants from 'expo-constants';
import * as AppleAuthentication from 'expo-apple-authentication';
import * as Crypto from 'expo-crypto';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../../contexts/AuthContext';
import { Spacing, BorderRadius, FontSize } from '../../constants/theme';
import { ApiError, academy as academyApi, auth as authApi, demo as demoApi, removeRefreshToken, removeToken, setToken, setRefreshToken } from '../../services/api';
import * as LocalAuthentication from 'expo-local-authentication';
import { useTheme } from '../../contexts/ThemeContext';
import auth from '@react-native-firebase/auth';
import * as Google from 'expo-auth-session/providers/google';
import { GoogleSignin, isErrorWithCode, isSuccessResponse, statusCodes } from '@react-native-google-signin/google-signin';
import { useTranslation } from 'react-i18next';
import KeyboardOverlay from '../../components/KeyboardOverlay';

const ENTERPRISE_DEMO_URL = 'https://stockman.pro/demo?type=enterprise';
const GOOGLE_CLIENT_ID_KEYS = [
  'EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID',
  'EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID',
  'EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID',
] as const;
const GOOGLE_CLIENT_ID_PLACEHOLDER = 'google-auth-not-configured';
const GOOGLE_CLIENT_IDS: Record<(typeof GOOGLE_CLIENT_ID_KEYS)[number], string | undefined> = {
  EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID: process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID?.trim(),
  EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID: process.env.EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID?.trim(),
  EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID: process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID?.trim(),
};

function getGoogleClientId(envKey: (typeof GOOGLE_CLIENT_ID_KEYS)[number]) {
  const value = GOOGLE_CLIENT_IDS[envKey];
  return value ? value : undefined;
}

function getGoogleNativeRedirectUri(clientId?: string) {
  if (!clientId) return undefined;
  const normalizedClientId = clientId.replace(/\.apps\.googleusercontent\.com$/, '');
  if (!normalizedClientId) return undefined;
  return `com.googleusercontent.apps.${normalizedClientId}:/oauthredirect`;
}

WebBrowser.maybeCompleteAuthSession();

export default function LoginScreen() {
  const { t } = useTranslation();
  const { colors, glassStyle, isDark, setTheme } = useTheme();
  const { login, loginWithSocial, isBiometricsEnabled, restoreSession } = useAuth();
  const router = useRouter();
  const { width, height } = useWindowDimensions();
  const compact = width < 390 || height < 760;
  const styles = React.useMemo(() => createStyles(colors, glassStyle, compact), [colors, glassStyle, compact]);
  const authText = {
    title: t('login_screen.stockman'),
    subtitle: t('auth.login.subtitle', 'Connectez-vous pour continuer.'),
    email: t('auth.login.email', 'Email'),
    password: t('auth.login.password', 'Mot de passe'),
    emailPlaceholder: t('auth.login.emailPlaceholder', 'votre@email.com'),
    passwordPlaceholder: t('auth.login.passwordPlaceholder', 'Votre mot de passe'),
    rememberMe: t('auth.login.rememberMe', 'Se souvenir de moi'),
    signIn: t('auth.login.signIn', 'Se connecter'),
    noAccount: t('auth.login.noAccount', 'Pas encore de compte ?'),
    signUp: t('auth.login.signUp', "S'inscrire"),
    orContinue: t('auth.login.orContinue', 'Ou continuer avec'),
    continueGoogle: t('auth.login.continueGoogle', 'Continuer avec Google'),
    tryDemo: t('auth.login.tryDemo', 'Essayer la démo gratuite'),
    demoHint: t('auth.login.demoHint', "Explorez l'application sans inscription."),
  };

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [socialLoading, setSocialLoading] = useState<'google' | 'apple' | null>(null);
  const [demoLoading, setDemoLoading] = useState(false);
  const [demoType, setDemoType] = useState<string | null>(null);
  const [isBiometricAvailable, setIsBiometricAvailable] = useState(false);
  const [isAppleAvailable, setIsAppleAvailable] = useState(false);
  const [academyAvailable, setAcademyAvailable] = useState(false);

  React.useEffect(() => {
    let active = true;
    academyApi
      .status()
      .then((res) => {
        if (active) setAcademyAvailable(Boolean(res?.available));
      })
      .catch(() => {
        if (active) setAcademyAvailable(false);
      });
    return () => {
      active = false;
    };
  }, []);

  function toggleThemeQuick() {
    void setTheme(isDark ? 'light' : 'dark');
  }

  React.useEffect(() => {
    loadSavedCredentials();
    void checkBiometrics();
    void checkAppleAvailability();
  }, []);

  const googleClientIds = React.useMemo(() => {
    const webClientId = getGoogleClientId('EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID');
    const androidClientId = getGoogleClientId('EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID');
    const iosClientId = getGoogleClientId('EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID');

    return {
      webClientId: webClientId || GOOGLE_CLIENT_ID_PLACEHOLDER,
      androidClientId,
      iosClientId,
      nativeRedirectUri: getGoogleNativeRedirectUri(androidClientId),
      hasWebConfig: Boolean(webClientId),
      hasNativeConfig: Boolean(androidClientId || iosClientId),
    };
  }, []);

  React.useEffect(() => {
    if (Platform.OS === 'web') {
      return;
    }
    if (!googleClientIds.hasNativeConfig) {
      return;
    }

    GoogleSignin.configure({
      webClientId: googleClientIds.webClientId,
      iosClientId: googleClientIds.iosClientId,
      offlineAccess: false,
      profileImageSize: 120,
    });
  }, [googleClientIds.hasNativeConfig, googleClientIds.iosClientId, googleClientIds.webClientId]);

  const [googleRequest, googleResponse, promptGoogle] = Google.useIdTokenAuthRequest({
    webClientId: googleClientIds.hasWebConfig ? googleClientIds.webClientId : undefined,
    iosClientId: Platform.OS === 'ios' ? googleClientIds.iosClientId : undefined,
    androidClientId: Platform.OS === 'android' ? googleClientIds.androidClientId : undefined,
    redirectUri: Platform.OS === 'web' ? undefined : googleClientIds.nativeRedirectUri,
  });

  React.useEffect(() => {
    if (!googleResponse) return;
    if (googleResponse.type !== 'success') {
      setSocialLoading(null);
      if (googleResponse.type === 'error') {
        setError(t('auth.login.socialError'));
      }
      return;
    }
    const idToken = (googleResponse as any)?.params?.id_token;
    if (!idToken) {
      setError(t('auth.login.socialMissingToken'));
      setSocialLoading(null);
      return;
    }
    void handleGoogleToken(idToken);
  }, [googleResponse, t]);

  async function checkBiometrics() {
    try {
      const hasHardware = await LocalAuthentication.hasHardwareAsync();
      const isEnrolled = await LocalAuthentication.isEnrolledAsync();
      setIsBiometricAvailable(hasHardware && isEnrolled && isBiometricsEnabled);
    } catch {
      setIsBiometricAvailable(false);
    }
  }

  async function checkAppleAvailability() {
    if (Platform.OS !== 'ios') {
      setIsAppleAvailable(false);
      return;
    }
    try {
      const available = await AppleAuthentication.isAvailableAsync();
      setIsAppleAvailable(available);
    } catch {
      setIsAppleAvailable(false);
    }
  }

  async function loadSavedCredentials() {
    try {
      const savedEmail = await SecureStore.getItemAsync('user_email');
      if (savedEmail) {
        setEmail(savedEmail);
        setRememberMe(true);
      }
      await SecureStore.deleteItemAsync('user_password');
    } catch (e) {
      console.error('Failed to load credentials', e);
    }
  }

  async function handleLogin() {
    if (!email.trim() || !password.trim()) {
      setError(t('auth.login.errorFillFields'));
      return;
    }
    setError('');
    setLoading(true);
    try {
      const loggedInUser = await login(email.trim(), password);
      if (rememberMe) {
        await SecureStore.setItemAsync('user_email', email.trim());
      } else {
        await SecureStore.deleteItemAsync('user_email');
      }
      if (loggedInUser.required_verification === 'email' && !loggedInUser.can_access_app) {
        router.replace('/(auth)/verify-email');
      } else if (loggedInUser.required_verification === 'phone' && !loggedInUser.can_access_app) {
        router.replace('/(auth)/verify-phone');
      } else {
        router.replace('/(tabs)');
      }
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t('auth.login.errorLogin'));
    } finally {
      setLoading(false);
    }
  }


  async function handleForgotPassword() {
    if (!email.trim()) { setError(t('auth.login.errorFillFields')); return; }
    setError(''); setLoading(true);
    try {
      const result = await authApi.requestPasswordReset(email.trim());
      Alert.alert(t('auth.login.forgotPassword', 'Mot de passe oublié ?'), result.message);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t('auth.login.errorLogin'));
    } finally { setLoading(false); }
  }

  async function handleBiometricLogin() {
    try {
      const result = await LocalAuthentication.authenticateAsync({
        promptMessage: t('auth.login.biometricLogin'),
      });

      if (result.success) {
        setLoading(true);
        try {
          const restoredUser = await restoreSession(true);
          if (restoredUser) {
            router.replace('/(tabs)');
          } else {
            setError(t('auth.login.biometricNoCreds'));
          }
        } catch {
          setError(t('auth.login.biometricNoCreds'));
        } finally {
          setLoading(false);
        }
      }
    } catch {
      setError(t('auth.login.biometricNoCreds'));
    }
  }

  async function handleGoogleLogin() {
    if (Platform.OS !== 'web') {
      if (!googleClientIds.hasNativeConfig) {
        const missingKey = Platform.OS === 'android'
          ? 'EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID'
          : 'EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID';
        setError(`${t('auth.login.googleConfigMissing')} (${missingKey})`);
        return;
      }

      setError('');
      setSocialLoading('google');
      try {
        if (Platform.OS === 'android') {
          await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
        }

        const response = await GoogleSignin.signIn();
        if (!isSuccessResponse(response)) {
          setSocialLoading(null);
          return;
        }

        let idToken = response.data.idToken;
        if (!idToken) {
          const tokens = await GoogleSignin.getTokens();
          idToken = tokens.idToken;
        }

        if (!idToken) {
          setError(t('auth.login.socialMissingToken'));
          setSocialLoading(null);
          return;
        }

        await handleGoogleToken(idToken);
      } catch (e) {
        if (isErrorWithCode(e)) {
          if (e.code === statusCodes.SIGN_IN_CANCELLED) {
            setSocialLoading(null);
            return;
          }
          if (e.code === statusCodes.PLAY_SERVICES_NOT_AVAILABLE) {
            setError(t('login_screen.google_play_services_est_indisponible_ou'));
            setSocialLoading(null);
            return;
          }
          if (e.code === statusCodes.IN_PROGRESS) {
            setError(t('login_screen.une_tentative_de_connexion_google_est'));
            setSocialLoading(null);
            return;
          }
        }

        setError(e instanceof ApiError ? e.message : t('auth.login.socialError'));
        setSocialLoading(null);
      }
      return;
    }

    if (!googleClientIds.hasWebConfig) {
      const missingKey = 'EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID';
      setError(`${t('auth.login.googleConfigMissing')} (${missingKey})`);
      return;
    }
    if (!googleRequest) {
      setError(t('auth.login.socialError'));
      return;
    }
    setError('');
    setSocialLoading('google');
    try {
      await promptGoogle();
    } catch {
      setError(t('auth.login.socialError'));
      setSocialLoading(null);
    }
  }

  async function handleGoogleToken(idToken: string) {
    try {
      const credential = auth.GoogleAuthProvider.credential(idToken);
      const firebaseUser = await auth().signInWithCredential(credential);
      const firebaseIdToken = await firebaseUser.user.getIdToken();
      const loggedInUser = await loginWithSocial(firebaseIdToken, 'mobile');
      await auth().signOut();
      if (loggedInUser.required_verification === 'email' && !loggedInUser.can_access_app) {
        router.replace('/(auth)/verify-email');
      } else if (loggedInUser.required_verification === 'phone' && !loggedInUser.can_access_app) {
        router.replace('/(auth)/verify-phone');
      } else if (loggedInUser.needs_profile_completion) {
        router.replace('/(auth)/complete-social-profile' as any);
      } else {
        router.replace('/(tabs)');
      }
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t('auth.login.socialError'));
    } finally {
      if (Platform.OS !== 'web') {
        await GoogleSignin.signOut().catch(() => null);
      }
      setSocialLoading(null);
    }
  }

  async function handleAppleLogin() {
    if (!isAppleAvailable) {
      setError(t('auth.login.appleUnavailable'));
      return;
    }
    setError('');
    setSocialLoading('apple');
    try {
      const rawNonce = Crypto.randomUUID();
      const hashedNonce = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, rawNonce);

      const appleCredential = await AppleAuthentication.signInAsync({
        requestedScopes: [
          AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
          AppleAuthentication.AppleAuthenticationScope.EMAIL,
        ],
        nonce: hashedNonce,
      });

      if (!appleCredential.identityToken) {
        setError(t('auth.login.socialMissingToken'));
        return;
      }

      const credential = (auth as any).AppleAuthProvider.credential(appleCredential.identityToken, rawNonce);
      const firebaseUser = await auth().signInWithCredential(credential);
      const firebaseIdToken = await firebaseUser.user.getIdToken();
      const loggedInUser = await loginWithSocial(firebaseIdToken, 'mobile');
      await auth().signOut();

      if (loggedInUser.required_verification === 'email' && !loggedInUser.can_access_app) {
        router.replace('/(auth)/verify-email');
      } else if (loggedInUser.required_verification === 'phone' && !loggedInUser.can_access_app) {
        router.replace('/(auth)/verify-phone');
      } else if (loggedInUser.needs_profile_completion) {
        router.replace('/(auth)/complete-social-profile' as any);
      } else {
        router.replace('/(tabs)');
      }
    } catch (e: any) {
      if (e?.code === 'ERR_REQUEST_CANCELED') {
        setSocialLoading(null);
        return;
      }
      console.error('Apple login error:', e?.code, e?.message, e);
      setError(e instanceof ApiError ? e.message : `${t('auth.login.socialError')} (${e?.code || e?.message || 'unknown'})`);
    } finally {
      setSocialLoading(null);
    }
  }

  async function handleDemo(type: 'retail' | 'restaurant' | 'enterprise') {
    if (type === 'enterprise') {
      if (Platform.OS !== 'web') {
        Alert.alert(
          t('login_screen.demo_enterprise'),
          t('login_screen.utilisez_un_ordinateur_pour_tester_pleinement'),
          [
            { text: t('login_screen.annuler'), style: 'cancel' },
            { text: t('login_screen.ok'), onPress: () => { void Linking.openURL(ENTERPRISE_DEMO_URL); } },
          ],
        );
        return;
      }
      await Linking.openURL(ENTERPRISE_DEMO_URL);
      return;
    }
    setError('');
    setDemoType(type);
    setDemoLoading(true);
    try {
      await removeToken();
      await removeRefreshToken();
      const res = await demoApi.createSession(type);
      await setToken(res.access_token);
      if (res.refresh_token) {
        await setRefreshToken(res.refresh_token);
      }
      const demoUser = await restoreSession(false, { preserveDemoSession: true });
      if (!demoUser) {
        throw new Error(t('auth.login.errorDemo'));
      }
      router.replace('/(tabs)');
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t('auth.login.errorDemo'));
    } finally {
      setDemoLoading(false);
      setDemoType(null);
    }
  }

  return (
    <LinearGradient colors={[colors.bgDark, colors.bgMid, colors.bgLight]} style={styles.gradient}>
      <KeyboardOverlay style={styles.container}>
        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          <View style={styles.header}>
            <TouchableOpacity style={styles.themeBtn} onPress={toggleThemeQuick} activeOpacity={0.85}>
              <Ionicons name={isDark ? 'sunny-outline' : 'moon-outline'} size={20} color={colors.text} />
            </TouchableOpacity>
            <View style={styles.iconCircle}>
              <Ionicons name="cube" size={40} color={colors.primary} />
            </View>
            <Text style={styles.title} numberOfLines={1} adjustsFontSizeToFit>{authText.title}</Text>
            <Text style={styles.subtitle} numberOfLines={2}>{authText.subtitle}</Text>
          </View>

          <View style={styles.card}>
            {error ? (
              <View style={styles.errorBox}>
                <Ionicons name="alert-circle" size={18} color={colors.danger} />
                <Text style={styles.errorText}>{error}</Text>
              </View>
            ) : null}

            <View style={styles.inputGroup}>
              <Text style={styles.label}>{authText.email}</Text>
              <View style={styles.inputWrapper}>
                <Ionicons name="mail-outline" size={20} color={colors.textMuted} style={styles.inputIcon} />
                <TextInput
                  style={styles.input}
                  placeholder={authText.emailPlaceholder}
                  placeholderTextColor={colors.textMuted}
                  value={email}
                  onChangeText={setEmail}
                  keyboardType="email-address"
                  autoCapitalize="none"
                  autoComplete="email"
                />
              </View>
            </View>

            <View style={styles.inputGroup}>
              <Text style={styles.label}>{authText.password}</Text>
              <View style={styles.inputWrapper}>
                <Ionicons name="lock-closed-outline" size={20} color={colors.textMuted} style={styles.inputIcon} />
                <TextInput
                  style={styles.input}
                  placeholder={authText.passwordPlaceholder}
                  placeholderTextColor={colors.textMuted}
                  value={password}
                  onChangeText={setPassword}
                  secureTextEntry={!showPassword}
                  autoComplete="password"
                />
                <TouchableOpacity onPress={() => setShowPassword(!showPassword)} style={styles.eyeBtn}>
                  <Ionicons name={showPassword ? 'eye-off-outline' : 'eye-outline'} size={20} color={colors.textMuted} />
                </TouchableOpacity>
              </View>
            </View>

            <TouchableOpacity style={styles.rememberRow} onPress={() => setRememberMe(!rememberMe)} activeOpacity={0.7}>
              <View style={[styles.checkbox, rememberMe && styles.checkboxActive]}>
                {rememberMe && <Ionicons name="checkmark" size={14} color="#fff" />}
              </View>
              <Text style={styles.rememberText}>{authText.rememberMe}</Text>
            </TouchableOpacity>

            <View style={styles.primaryActionsRow}>
              <TouchableOpacity onPress={handleForgotPassword} disabled={loading} style={{ alignSelf: 'flex-end', paddingVertical: Spacing.xs }}>
                <Text style={styles.footerLink}>{t('auth.login.forgotPassword', 'Mot de passe oublié ?')}</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.button, styles.primaryButton, loading && styles.buttonDisabled]} onPress={handleLogin} disabled={loading}>
                {loading ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonText}>{authText.signIn}</Text>}
              </TouchableOpacity>

              {isBiometricAvailable ? (
                <TouchableOpacity style={styles.biometricButton} onPress={handleBiometricLogin} disabled={loading}>
                  <Ionicons name="finger-print" size={24} color={colors.primary} />
                </TouchableOpacity>
              ) : null}
            </View>

            <View style={styles.divider}>
              <View style={styles.dividerLine} />
              <Text style={styles.dividerText}>{authText.orContinue}</Text>
              <View style={styles.dividerLine} />
            </View>

            <TouchableOpacity
              style={[styles.socialButton, socialLoading === 'google' && styles.buttonDisabled]}
              onPress={handleGoogleLogin}
              disabled={loading || demoLoading || socialLoading !== null}
            >
              {socialLoading === 'google' ? (
                <ActivityIndicator color={colors.primary} />
              ) : (
                <>
                  <Ionicons name="logo-google" size={18} color={colors.primary} />
                  <Text style={styles.socialButtonText} numberOfLines={1} ellipsizeMode="tail">{authText.continueGoogle}</Text>
                </>
              )}
            </TouchableOpacity>

            {Platform.OS === 'ios' && isAppleAvailable ? (
              <View style={styles.appleButtonWrapper}>
                {socialLoading === 'apple' ? (
                  <View style={styles.appleLoadingButton}>
                    <ActivityIndicator color="#fff" />
                  </View>
                ) : (
                  <AppleAuthentication.AppleAuthenticationButton
                    buttonType={AppleAuthentication.AppleAuthenticationButtonType.SIGN_IN}
                    buttonStyle={AppleAuthentication.AppleAuthenticationButtonStyle.WHITE}
                    cornerRadius={BorderRadius.md}
                    style={styles.appleButton}
                    onPress={handleAppleLogin}
                  />
                )}
              </View>
            ) : null}

            <View style={styles.footer}>
              <Text style={styles.footerText}>{authText.noAccount} </Text>
              <Link href="/(auth)/register" asChild>
                <TouchableOpacity>
                  <Text style={styles.footerLink}>{authText.signUp}</Text>
                </TouchableOpacity>
              </Link>
            </View>

            <Text style={styles.demoTitle}>{authText.tryDemo}</Text>
            <View style={styles.demoRow}>
              <TouchableOpacity
                style={[styles.demoButton, { flex: 1 }, demoType === 'retail' && styles.buttonDisabled]}
                onPress={() => handleDemo('retail')}
                disabled={demoLoading || loading}
              >
                {demoType === 'retail' ? (
                  <ActivityIndicator color={colors.primary} size="small" />
                ) : (
                  <>
                    <Ionicons name="storefront-outline" size={18} color={colors.primary} />
                    <Text style={styles.demoButtonText} numberOfLines={1} ellipsizeMode="tail">{t('auth.login.demoRetail')}</Text>
                  </>
                )}
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.demoButton, { flex: 1 }, demoType === 'restaurant' && styles.buttonDisabled]}
                onPress={() => handleDemo('restaurant')}
                disabled={demoLoading || loading}
              >
                {demoType === 'restaurant' ? (
                  <ActivityIndicator color={colors.primary} size="small" />
                ) : (
                  <>
                    <Ionicons name="restaurant-outline" size={18} color={colors.primary} />
                    <Text style={styles.demoButtonText} numberOfLines={1} ellipsizeMode="tail">{t('auth.login.demoRestaurant')}</Text>
                  </>
                )}
              </TouchableOpacity>
            </View>

            <TouchableOpacity style={styles.demoEnterpriseButton} onPress={() => handleDemo('enterprise')} disabled={demoLoading || loading}>
              <Ionicons name="globe-outline" size={18} color={colors.text} />
              <Text style={styles.demoEnterpriseText} numberOfLines={1} ellipsizeMode="tail">{t('auth.login.demoEnterprise')}</Text>
              <Ionicons name="open-outline" size={14} color={colors.textMuted} />
            </TouchableOpacity>
            {academyAvailable ? (
              <TouchableOpacity
                style={styles.academyButton}
                onPress={() => {
                  const webAppUrl = (Constants.expoConfig?.extra?.webAppUrl || 'https://app.stockman.pro').replace(/\/$/, '');
                  void WebBrowser.openBrowserAsync(`${webAppUrl}/academy`);
                }}
              >
                <Ionicons name="school-outline" size={18} color={colors.success} />
                <Text style={styles.academyButtonText} numberOfLines={1} ellipsizeMode="tail">
                  Stockman Academy
                </Text>
                <Ionicons name="open-outline" size={14} color={colors.success} />
              </TouchableOpacity>
            ) : null}
            <Text style={styles.demoHint}>{authText.demoHint}</Text>
          </View>
        </ScrollView>
      </KeyboardOverlay>
    </LinearGradient>
  );
}

const createStyles = (colors: any, glassStyle: any, compact: boolean) =>
  StyleSheet.create({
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
      borderWidth: 1,
      borderColor: colors.glassBorder,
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
      color: colors.textSecondary,
      textAlign: 'center',
    },
    card: {
      ...glassStyle,
      padding: compact ? Spacing.md : Spacing.lg,
    },
    errorBox: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: 'rgba(239, 68, 68, 0.15)',
      borderRadius: BorderRadius.sm,
      padding: Spacing.sm,
      marginBottom: Spacing.md,
      gap: Spacing.sm,
    },
    errorText: {
      color: colors.danger,
      fontSize: FontSize.sm,
      flex: 1,
    },
    inputGroup: {
      marginBottom: Spacing.md,
    },
    label: {
      color: colors.textSecondary,
      fontSize: FontSize.sm,
      fontWeight: '600',
      marginBottom: Spacing.xs,
    },
    inputWrapper: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: colors.inputBg,
      borderRadius: BorderRadius.md,
      borderWidth: 1,
      borderColor: colors.divider,
    },
    inputIcon: {
      paddingLeft: Spacing.md,
    },
    input: {
      flex: 1,
      minWidth: 0,
      color: colors.text,
      fontSize: FontSize.md,
      paddingVertical: Spacing.md,
      paddingHorizontal: Spacing.sm,
    },
    eyeBtn: {
      padding: Spacing.md,
    },
    primaryActionsRow: {
      flexDirection: 'row',
      gap: Spacing.sm,
    },
    button: {
      borderRadius: BorderRadius.md,
      paddingVertical: Spacing.md,
      alignItems: 'center',
      marginTop: Spacing.sm,
      justifyContent: 'center',
    },
    primaryButton: {
      backgroundColor: colors.primary,
      flex: 1,
    },
    biometricButton: {
      width: 56,
      marginTop: Spacing.sm,
      borderRadius: BorderRadius.md,
      backgroundColor: colors.inputBg,
      borderWidth: 1,
      borderColor: colors.primary,
      alignItems: 'center',
      justifyContent: 'center',
    },
    buttonDisabled: {
      opacity: 0.6,
    },
    buttonText: {
      color: '#fff',
      fontSize: FontSize.md,
      fontWeight: '700',
    },
    footer: {
      flexDirection: 'row',
      justifyContent: 'center',
      marginTop: Spacing.lg,
      flexWrap: 'wrap',
    },
    footerText: {
      color: colors.textSecondary,
      fontSize: FontSize.sm,
    },
    footerLink: {
      color: colors.primary,
      fontSize: FontSize.sm,
      fontWeight: '600',
    },
    rememberRow: {
      flexDirection: 'row',
      alignItems: 'center',
      marginBottom: Spacing.lg,
      alignSelf: 'flex-start',
    },
    checkbox: {
      width: 20,
      height: 20,
      borderRadius: 4,
      borderWidth: 2,
      borderColor: colors.divider,
      marginRight: Spacing.sm,
      justifyContent: 'center',
      alignItems: 'center',
      backgroundColor: colors.inputBg,
    },
    checkboxActive: {
      backgroundColor: colors.primary,
      borderColor: colors.primary,
    },
    rememberText: {
      color: colors.textSecondary,
      fontSize: FontSize.sm,
    },
    divider: {
      flexDirection: 'row',
      alignItems: 'center',
      marginTop: Spacing.lg,
      marginBottom: Spacing.md,
    },
    dividerLine: {
      flex: 1,
      height: 1,
      backgroundColor: colors.divider,
    },
    dividerText: {
      color: colors.textMuted,
      fontSize: FontSize.sm,
      marginHorizontal: Spacing.sm,
    },
    socialButton: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: Spacing.sm,
      borderWidth: 1,
      borderColor: colors.divider,
      borderRadius: BorderRadius.md,
      paddingVertical: Spacing.sm + 2,
      backgroundColor: colors.inputBg,
      marginBottom: Spacing.sm,
    },
    socialButtonText: {
      color: colors.text,
      fontSize: FontSize.sm,
      fontWeight: '600',
      flexShrink: 1,
    },
    appleButtonWrapper: {
      marginBottom: Spacing.sm,
    },
    appleButton: {
      width: '100%',
      height: 46,
    },
    appleLoadingButton: {
      height: 46,
      borderRadius: BorderRadius.md,
      backgroundColor: '#111827',
      alignItems: 'center',
      justifyContent: 'center',
    },
    demoTitle: {
      color: colors.textSecondary,
      fontSize: FontSize.sm,
      fontWeight: '700',
      textAlign: 'center',
      marginBottom: Spacing.sm,
    },
    demoRow: {
      flexDirection: compact ? 'column' : 'row',
      gap: Spacing.sm,
    },
    demoButton: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: Spacing.xs,
      borderWidth: 1,
      borderColor: colors.primary,
      borderRadius: BorderRadius.md,
      paddingVertical: Spacing.sm + 2,
      backgroundColor: `${colors.primary}12`,
      minWidth: 0,
    },
    demoButtonText: {
      color: colors.primary,
      fontSize: FontSize.sm,
      fontWeight: '600',
      flexShrink: 1,
      textAlign: 'center',
    },
    demoEnterpriseButton: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: Spacing.sm,
      borderWidth: 1,
      borderColor: colors.divider,
      borderRadius: BorderRadius.md,
      paddingVertical: Spacing.sm + 2,
      backgroundColor: colors.inputBg,
      marginTop: Spacing.sm,
    },
    demoEnterpriseText: {
      color: colors.text,
      fontSize: FontSize.sm,
      fontWeight: '600',
      flexShrink: 1,
    },
    academyButton: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: Spacing.sm,
      borderWidth: 1,
      borderColor: colors.success,
      borderRadius: BorderRadius.md,
      paddingVertical: Spacing.sm + 2,
      backgroundColor: `${colors.success}15`,
      marginTop: Spacing.sm,
    },
    academyButtonText: {
      color: colors.success,
      fontSize: FontSize.sm,
      fontWeight: '700',
      flexShrink: 1,
    },
    demoHint: {
      color: colors.textMuted,
      fontSize: FontSize.xs,
      textAlign: 'center',
      marginTop: Spacing.xs,
    },
  });
