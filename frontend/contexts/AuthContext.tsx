import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Alert, DeviceEventEmitter, Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as LocalAuthentication from 'expo-local-authentication';
import * as Linking from 'expo-linking';
import { ApiError, SESSION_EXPIRED_EVENT, checkAccountSession, auth as authApi, staffPin as staffPinApi, stores as storesApi, userFeatures, notifications as notificationsApi, getToken, setToken, removeToken, setRefreshToken, getRefreshToken, removeRefreshToken, User, PushInstallationPayload } from '../services/api';
import { initPurchases } from '../services/purchases';
import { cache } from '../services/cache';
import { isRestaurantBusiness } from '../utils/business';
import { getAccessContext, hasModulePermission } from '../utils/access';
import { markDeviceHasAccount } from '../hooks/useNotifications';
import { useTranslation } from 'react-i18next';
import {
  clearExplicitLogout,
  clearActiveStoredAccountId,
  getActiveStoredAccountId,
  getStoredAccountSession,
  hasExplicitLogoutMarker,
  listStoredAccountSessions,
  markExplicitLogout,
  removeStoredAccountSession,
  saveStoredAccountSession,
  setActiveStoredAccountId,
  StoredAccountSession,
  updateStoredAccountTokens,
} from '../services/accountSessions';

// Dernier jeton de notification de l'appareil : la déconnexion d'un compte l'en retire.
const DEVICE_PUSH_TOKEN_KEY = 'stockman_device_push_token_v1';

// Retire l'appareil des notifications d'un compte, avec sa session renouvelée au besoin.
async function unregisterDeviceForAccount(accessToken: string | null, refreshToken?: string | null) {
  try {
    const pushToken = await AsyncStorage.getItem(DEVICE_PUSH_TOKEN_KEY);
    if (!pushToken || !accessToken) return;
    const check = await checkAccountSession(accessToken, refreshToken);
    if (check.status !== 'valid') return;
    await notificationsApi.unregisterDeviceWithAccessToken(pushToken, check.access_token);
  } catch {
    // Sans réseau, le nettoyage se fera au prochain enregistrement de l'appareil.
  }
}

type RestoreSessionOptions = {
  preserveDemoSession?: boolean;
};

type AuthState = {
  user: User | null;
  storedAccounts: StoredAccountSession[];
  activeAccountId: string | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  isShopkeeper: boolean;
  isOrgAdmin: boolean;
  isBillingAdmin: boolean;
  isSupplier: boolean;
  isStaff: boolean;
  isSuperAdmin: boolean;
  isAppLocked: boolean;
  isPinSet: boolean;
  isBiometricsEnabled: boolean;
  hasAccountRole: (role: 'billing_admin' | 'org_admin') => boolean;
  hasPermission: (module: string, level?: 'read' | 'write') => boolean;
  hasOperationalAccess: boolean;
  login: (email: string, password: string) => Promise<User>;
  loginWithSocial: (firebaseIdToken: string, signupSurface?: 'mobile' | 'web') => Promise<User>;
  completeSocialProfile: (data: { name?: string; countryCode: string; phone: string; businessType: string; referralSource?: string; hasExistingWebsite?: boolean; existingWebsiteUrl?: string }) => Promise<User>;
  register: (email: string, password: string, name: string, role?: string, phone?: string, currency?: string, businessType?: string, referralSource?: string, countryCode?: string, plan?: string, signupSurface?: 'mobile' | 'web', website?: string, formStartedAt?: number, storeName?: string, language?: string, hasExistingWebsite?: boolean, existingWebsiteUrl?: string) => Promise<User>;
  verifyPhone: (firebaseIdToken: string) => Promise<User>;
  verifyEmail: (otp: string) => Promise<User>;
  restoreSession: (allowRefreshFallback?: boolean, options?: RestoreSessionOptions) => Promise<User | null>;
  addAccount: (email: string, password: string) => Promise<User>;
  switchAccount: (userId: string) => Promise<User | null>;
  removeStoredAccount: (userId: string) => Promise<void>;
  registerPushTokenForStoredAccounts: (pushToken: string, metadata?: Partial<PushInstallationPayload>) => Promise<void>;
  logout: () => Promise<void>;
  switchStore: (storeId: string) => Promise<void>;
  switchOperatorByPin: (pin: string, userId?: string) => Promise<User>;
  setPin: (pin: string) => Promise<void>;
  unlockWithPin: (pin: string) => Promise<boolean>;
  unlockWithBiometrics: () => Promise<boolean>;
  toggleBiometrics: (enabled: boolean) => Promise<void>;
  togglePin: (enabled: boolean) => Promise<void>;
  hasProduction: boolean;
  isRestaurant: boolean;
};

const AuthContext = createContext<AuthState | undefined>(undefined);

function shouldInitPurchases(userData: User): boolean {
  const plan = userData.effective_plan || userData.subscription_plan || userData.plan;
  if (plan === 'enterprise') return false;
  if (userData.role === 'supplier' || userData.role === 'super_admin') return false;
  return true;
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const { t } = useTranslation();
  const [user, setUser] = useState<User | null>(null);
  const [storedAccounts, setStoredAccounts] = useState<StoredAccountSession[]>([]);
  const [activeAccountId, setActiveAccountIdState] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isAppLocked, setIsAppLocked] = useState(false);
  const [isPinSet, setIsPinSet] = useState(false);
  const [isBiometricsEnabled, setIsBiometricsEnabled] = useState(false);
  const [hasProduction, setHasProduction] = useState(false);
  const [isRestaurant, setIsRestaurant] = useState(false);
  // Restauration ou changement de compte en cours : un refus de session y est attendu et déjà géré.
  const authTransitionRef = useRef(0);
  const sessionExpiredHandlingRef = useRef(false);

  const hydrateAuthenticatedUser = useCallback(async (userData: User) => {
    await cache.setSyncScope({
      user_id: userData.user_id,
      owner_id: userData.parent_user_id || userData.user_id,
      store_id: userData.active_store_id || null,
    });
    setUser(userData);
    try {
      const f = await userFeatures.get();
      setHasProduction(f.has_production);
      setIsRestaurant(isRestaurantBusiness(f));
    } catch (e) {
      console.warn('Failed to load user features:', e);
    }
    if (Platform.OS !== 'web' && shouldInitPurchases(userData)) {
      initPurchases(userData.user_id).catch(console.warn);
    }
  }, []);

  const persistCurrentSession = useCallback(async (userData: User) => {
    const currentAccessToken = await getToken();
    if (!currentAccessToken) return;
    const currentRefreshToken = await getRefreshToken();
    const updatedAccounts = await saveStoredAccountSession(userData, currentAccessToken, currentRefreshToken);
    await clearExplicitLogout();
    setStoredAccounts(updatedAccounts);
    setActiveAccountIdState(userData.user_id);
  }, []);

  const hydrateAndPersistUser = useCallback(async (userData: User) => {
    if (userData && !userData.is_demo) {
      void markDeviceHasAccount();
    }
    await hydrateAuthenticatedUser(userData);
    await persistCurrentSession(userData);
  }, [hydrateAuthenticatedUser, persistCurrentSession]);

  const restoreSession = useCallback(async (allowRefreshFallback: boolean = false, options?: RestoreSessionOptions) => {
    authTransitionRef.current += 1;
    try {
      return await restoreSessionInner(allowRefreshFallback, options);
    } finally {
      authTransitionRef.current -= 1;
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hydrateAndPersistUser]);

  const restoreSessionInner = async (allowRefreshFallback: boolean = false, options?: RestoreSessionOptions) => {
    const token = await getToken();
    const refreshToken = !token ? await getRefreshToken() : null;
    const hydrateFromActiveToken = async () => {
      if (!token && (!allowRefreshFallback || !refreshToken)) {
        return null;
      }
      const userData = await authApi.me();
      if (userData.is_demo && !options?.preserveDemoSession) {
        const rememberedAccounts = await listStoredAccountSessions();
        if (rememberedAccounts.some((entry) => !entry.user.is_demo)) {
          await removeToken();
          await removeRefreshToken();
          return null;
        }
      }
      await hydrateAndPersistUser(userData);
      return userData;
    };

    try {
      const restoredFromActive = await hydrateFromActiveToken();
      if (restoredFromActive) return restoredFromActive;
    } catch (error) {
      // Ignore and fall back to remembered accounts.
    }

    const rememberedAccounts = await listStoredAccountSessions();
    setStoredAccounts(rememberedAccounts);
    const explicitLogout = await hasExplicitLogoutMarker();
    if (explicitLogout) {
      setUser(null);
      setHasProduction(false);
      setIsRestaurant(false);
      setActiveAccountIdState(null);
      return null;
    }

    const preferredAccountId = await getActiveStoredAccountId();
    const orderedAccounts = [
      ...rememberedAccounts.filter((entry) => entry.user.user_id === preferredAccountId),
      ...rememberedAccounts.filter((entry) => entry.user.user_id !== preferredAccountId),
    ];
    let canUseLocalAccountFallback = false;

    for (const session of orderedAccounts) {
      try {
        await setToken(session.access_token);
        if (session.refresh_token) {
          await setRefreshToken(session.refresh_token);
        } else {
          await removeRefreshToken();
        }
        const userData = await authApi.me();
        await hydrateAndPersistUser(userData);
        return userData;
      } catch (error) {
        if (!(error instanceof ApiError && error.status === 401)) {
          canUseLocalAccountFallback = true;
        }
      }
    }

    const localFallback = canUseLocalAccountFallback ? orderedAccounts[0] : null;
    if (localFallback) {
      await setToken(localFallback.access_token);
      if (localFallback.refresh_token) {
        await setRefreshToken(localFallback.refresh_token);
      } else {
        await removeRefreshToken();
      }
      await hydrateAuthenticatedUser(localFallback.user);
      setActiveAccountIdState(localFallback.user.user_id);
      return localFallback.user;
    }

    setUser(null);
    setHasProduction(false);
    setIsRestaurant(false);
    setActiveAccountIdState(null);
    return null;
  };

  const consumeDemoLink = useCallback(async (url?: string | null) => {
    if (!url) return false;
    const parsed = Linking.parse(url);
    const accessToken = typeof parsed.queryParams?.demo_access_token === 'string'
      ? parsed.queryParams.demo_access_token
      : null;
    if (!accessToken) return false;

    const refreshToken = typeof parsed.queryParams?.demo_refresh_token === 'string'
      ? parsed.queryParams.demo_refresh_token
      : null;

    await setToken(accessToken);
    if (refreshToken) {
      await setRefreshToken(refreshToken);
    }
    await restoreSession(false, { preserveDemoSession: true });
    return true;
  }, [restoreSession]);

  const checkAuth = useCallback(async () => {
    try {
      const initialUrl = await Linking.getInitialURL();
      const hasConsumedDemoLink = await consumeDemoLink(initialUrl);
      if (hasConsumedDemoLink) {
        return;
      }

      await restoreSession(true);
    } catch (error) {
      setUser(null);
      setHasProduction(false);
      setIsRestaurant(false);
      setStoredAccounts([]);
      setActiveAccountIdState(null);
    } finally {
      setIsLoading(false);
    }
  }, [consumeDemoLink, restoreSession]);

  useEffect(() => {
    void checkAuth();
    void loadSecuritySettings();
    const subscription = Linking.addEventListener('url', ({ url }) => {
      void consumeDemoLink(url);
    });

    const timer = setTimeout(() => {
      setIsLoading((loading) => {
        if (loading) {
          console.warn('Auth check timed out, forcing loading to false');
          return false;
        }
        return loading;
      });
    }, 15000);

    return () => {
      clearTimeout(timer);
      subscription.remove();
    };
  }, [checkAuth, consumeDemoLink]);

  async function loadSecuritySettings() {
    try {
      const pin = await SecureStore.getItemAsync('user_pin');
      setIsPinSet(!!pin);
      const biom = await SecureStore.getItemAsync('biometrics_enabled');
      setIsBiometricsEnabled(biom === 'true');

      if (pin) {
        setIsAppLocked(true);
      }
    } catch (e) {
      console.error('Failed to load security settings', e);
    }
  }

  async function login(email: string, password: string) {
    const response = await authApi.login(email, password);
    await setToken(response.access_token);
    if (response.refresh_token) await setRefreshToken(response.refresh_token);
    await cache.clear();
    await hydrateAndPersistUser(response.user);
    return response.user;
  }

  async function addAccount(email: string, password: string) {
    const previousAccessToken = await getToken();
    const previousRefreshToken = await getRefreshToken();
    const previousUser = user;
    const previousActiveAccountId = activeAccountId;
    try {
      const response = await authApi.login(email, password);
      const updatedAccounts = await saveStoredAccountSession(response.user, response.access_token, response.refresh_token);
      setStoredAccounts(updatedAccounts);
      if (previousActiveAccountId) {
        await setActiveStoredAccountId(previousActiveAccountId);
        setActiveAccountIdState(previousActiveAccountId);
      }
      return response.user;
    } finally {
      if (previousAccessToken) {
        await setToken(previousAccessToken);
      } else {
        await removeToken();
      }
      if (previousRefreshToken) {
        await setRefreshToken(previousRefreshToken);
      } else {
        await removeRefreshToken();
      }
      if (previousUser) {
        await hydrateAuthenticatedUser(previousUser);
      }
    }
  }

  async function loginWithSocial(firebaseIdToken: string, signupSurface: 'mobile' | 'web' = 'mobile') {
    const response = await authApi.socialLogin(firebaseIdToken, signupSurface);
    await setToken(response.access_token);
    if (response.refresh_token) await setRefreshToken(response.refresh_token);
    await cache.clear();
    await hydrateAndPersistUser(response.user);
    return response.user;
  }

  async function completeSocialProfile(data: { name?: string; countryCode: string; phone: string; businessType: string; referralSource?: string; hasExistingWebsite?: boolean; existingWebsiteUrl?: string }) {
    const response = await authApi.completeSocialProfile({
      name: data.name?.trim() || undefined,
      country_code: data.countryCode,
      phone: data.phone.trim(),
      business_type: data.businessType,
      how_did_you_hear: data.referralSource?.trim() || undefined,
      has_existing_website: data.hasExistingWebsite,
      existing_website_url: data.existingWebsiteUrl?.trim() || undefined,
    });
    await cache.clear({ preserveSyncQueue: true, preserveLastSync: true });
    await hydrateAndPersistUser(response.user);
    return response.user;
  }

  async function register(
    email: string,
    password: string,
    name: string,
    role: string = 'shopkeeper',
    phone: string = '',
    currency?: string,
    businessType?: string,
    referralSource?: string,
    countryCode?: string,
    plan?: string,
    signupSurface: 'mobile' | 'web' = 'mobile',
    website: string = '',
    formStartedAt?: number,
    storeName?: string,
    language?: string,
    hasExistingWebsite?: boolean,
    existingWebsiteUrl?: string
  ) {
    const response = await authApi.register(
      email, password, name, role, phone, currency, businessType, referralSource,
      countryCode, plan, signupSurface, website, formStartedAt, storeName, language,
      { has_existing_website: hasExistingWebsite, existing_website_url: existingWebsiteUrl },
    );
    await setToken(response.access_token);
    if (response.refresh_token) await setRefreshToken(response.refresh_token);
    await cache.clear();
    await hydrateAndPersistUser(response.user);
    return response.user;
  }

  async function verifyPhone(firebaseIdToken: string) {
    const response = await authApi.verifyPhone(firebaseIdToken);
    await hydrateAndPersistUser(response.user);
    return response.user;
  }

  async function verifyEmail(otp: string) {
    const response = await authApi.verifyEmail(otp);
    await hydrateAndPersistUser(response.user);
    return response.user;
  }

  // Session refusée par le serveur (expirée, révoquée ou ouverte ailleurs) : on déconnecte l'appareil
  // sans appeler le serveur, on oublie cette session morte et on garde les actions hors ligne en attente.
  const handleSessionExpired = async () => {
    if (authTransitionRef.current > 0 || sessionExpiredHandlingRef.current || !user) return;
    sessionExpiredHandlingRef.current = true;
    try {
      const expiredUserId = user.user_id;
      setIsAppLocked(false);
      await cache.clear({ preserveSyncQueue: true, preserveLastSync: true });
      setStoredAccounts(await removeStoredAccountSession(expiredUserId));
      await clearActiveStoredAccountId();
      await removeToken();
      await removeRefreshToken();
      setUser(null);
      setHasProduction(false);
      setIsRestaurant(false);
      setActiveAccountIdState(null);
      Alert.alert(
        t('auth.session_expired_title', 'Session expirée'),
        t('auth.session_expired_message', 'Votre session n\'est plus valide. Reconnectez-vous pour continuer.'),
      );
    } finally {
      sessionExpiredHandlingRef.current = false;
    }
  };
  const handleSessionExpiredRef = useRef(handleSessionExpired);
  handleSessionExpiredRef.current = handleSessionExpired;
  useEffect(() => {
    const subscription = DeviceEventEmitter.addListener(SESSION_EXPIRED_EVENT, () => {
      void handleSessionExpiredRef.current();
    });
    return () => subscription.remove();
  }, []);

  async function logout() {
    const loggedOutUserId = user?.user_id;
    if (user && !user.is_demo) {
      void markDeviceHasAccount();
    }
    // L'appareil cesse de recevoir les notifications de ce compte, puis le compte quitte la liste
    // des comptes mémorisés : sa session est fermée, il ne pourrait plus être rouvert sans mot de passe.
    await unregisterDeviceForAccount(await getToken(), await getRefreshToken());
    try {
      await authApi.logout();
    } catch (error) {
      // ignore server-side failure
    }
    const rememberedAccounts = loggedOutUserId
      ? await removeStoredAccountSession(loggedOutUserId)
      : await listStoredAccountSessions();

    setIsAppLocked(false);
    await cache.clear();
    await cache.setSyncScope(null);
    setUser(null);
    setHasProduction(false);
    setIsRestaurant(false);
    setActiveAccountIdState(null);
    setStoredAccounts(rememberedAccounts);
    await markExplicitLogout();
    await clearActiveStoredAccountId();
    await removeToken();
    await removeRefreshToken();
  }

  async function switchAccount(userId: string) {
    authTransitionRef.current += 1;
    try {
      return await switchAccountInner(userId);
    } finally {
      authTransitionRef.current -= 1;
    }
  }

  async function switchAccountInner(userId: string) {
    const targetSession = await getStoredAccountSession(userId);
    if (!targetSession) {
      throw new Error(t('account_switcher.account_missing', 'Ce compte n\'est plus mémorisé sur cet appareil.'));
    }

    // La session du compte visé est vérifiée avant de quitter le compte actuel : si elle a été fermée,
    // on reste sur le compte actuel au lieu de se retrouver déconnecté.
    const check = await checkAccountSession(targetSession.access_token, targetSession.refresh_token);
    if (check.status === 'expired') {
      setStoredAccounts(await removeStoredAccountSession(userId));
      throw new Error(t(
        'account_switcher.session_closed',
        'La session de ce compte a été fermée. Ajoutez-le de nouveau avec son adresse e-mail et son mot de passe.',
      ));
    }

    // Le compte quitté garde ses jetons les plus récents pour y revenir plus tard.
    if (user) {
      const currentAccess = await getToken();
      if (currentAccess) await updateStoredAccountTokens(user.user_id, currentAccess, await getRefreshToken());
    }

    const nextAccess = check.status === 'valid' ? check.access_token : targetSession.access_token;
    const nextRefresh = check.status === 'valid' ? check.refresh_token : targetSession.refresh_token;
    await setToken(nextAccess);
    if (nextRefresh) {
      await setRefreshToken(nextRefresh);
    } else {
      await removeRefreshToken();
    }
    await setActiveStoredAccountId(userId);
    setActiveAccountIdState(userId);
    await cache.clear({ preserveSyncQueue: true, preserveLastSync: true });
    setIsRestaurant(false);

    if (check.status === 'valid') {
      await hydrateAndPersistUser(check.user);
      return check.user;
    }
    // Sans réseau : on ouvre le compte avec les informations mémorisées.
    await hydrateAuthenticatedUser(targetSession.user);
    setStoredAccounts(await saveStoredAccountSession(targetSession.user, nextAccess, nextRefresh));
    return targetSession.user;
  }

  async function removeStoredAccount(userId: string) {
    const isCurrentAccount = user?.user_id === userId;
    const removedSession = await getStoredAccountSession(userId);
    if (isCurrentAccount) {
      await unregisterDeviceForAccount(await getToken(), await getRefreshToken());
    } else if (removedSession) {
      await unregisterDeviceForAccount(removedSession.access_token, removedSession.refresh_token);
    }
    const updatedAccounts = await removeStoredAccountSession(userId);
    setStoredAccounts(updatedAccounts);

    if (!isCurrentAccount) {
      return;
    }

    const nextAccount = updatedAccounts[0] || null;
    if (nextAccount) {
      await setToken(nextAccount.access_token);
      if (nextAccount.refresh_token) {
        await setRefreshToken(nextAccount.refresh_token);
      } else {
        await removeRefreshToken();
      }
      await setActiveStoredAccountId(nextAccount.user.user_id);
      setActiveAccountIdState(nextAccount.user.user_id);
      await restoreSession(true);
      return;
    }

    await clearActiveStoredAccountId();
    await removeToken();
    setUser(null);
    setHasProduction(false);
    setIsRestaurant(false);
    setActiveAccountIdState(null);
  }

  async function switchStore(storeId: string) {
    if (!user) return;
    try {
      const updatedUser = await storesApi.setActive(storeId);
      await cache.clear({ preserveSyncQueue: true, preserveLastSync: true });
      await hydrateAndPersistUser(updatedUser);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        const restored = await restoreSession(true);
        if (restored) {
          const updatedUser = await storesApi.setActive(storeId);
          await cache.clear({ preserveSyncQueue: true, preserveLastSync: true });
          await hydrateAndPersistUser(updatedUser);
          return;
        }
      }
      console.error('Failed to switch store', e);
      throw e;
    }
  }

  // L'appareil reçoit les notifications de chaque compte mémorisé encore connecté ; un compte dont la
  // session a été fermée quitte la liste, et le serveur retire l'appareil des comptes oubliés.
  const registerPushTokenForStoredAccounts = useCallback(async (pushToken: string, metadata?: Partial<PushInstallationPayload>) => {
    await AsyncStorage.setItem(DEVICE_PUSH_TOKEN_KEY, pushToken).catch(() => undefined);
    const accounts = await listStoredAccountSessions();
    const activeId = await getActiveStoredAccountId();
    const keep: string[] = [];
    const closed: string[] = [];
    await Promise.all(
      accounts.map(async (account) => {
        const accountId = account.user.user_id;
        try {
          let accessToken = account.access_token;
          let refreshToken = account.refresh_token;
          if (accountId === activeId) {
            accessToken = (await getToken()) || accessToken;
            refreshToken = (await getRefreshToken()) || refreshToken;
          }
          let status = await notificationsApi.registerTokenWithAccessToken(pushToken, accessToken, metadata);
          if (status === 401) {
            const check = await checkAccountSession(accessToken, refreshToken);
            if (check.status === 'expired') {
              closed.push(accountId);
              return;
            }
            if (check.status === 'valid') {
              if (accountId === activeId) {
                await setToken(check.access_token);
                if (check.refresh_token) await setRefreshToken(check.refresh_token);
              }
              await updateStoredAccountTokens(accountId, check.access_token, check.refresh_token);
              status = await notificationsApi.registerTokenWithAccessToken(pushToken, check.access_token, metadata);
            }
          }
          keep.push(accountId);
        } catch (error) {
          // Sans réseau, le compte reste inscrit tel quel.
          keep.push(accountId);
          console.warn(`Push token registration failed for account ${accountId}`, error);
        }
      }),
    );
    let remaining = accounts;
    for (const accountId of closed) {
      if (accountId !== activeId) remaining = await removeStoredAccountSession(accountId);
    }
    setStoredAccounts(remaining);
    if (keep.length) {
      await notificationsApi.pruneDevice(pushToken, keep).catch(() => undefined);
    }
  }, []);

  async function setPin(pin: string) {
    await SecureStore.setItemAsync('user_pin', pin);
    setIsPinSet(true);
    setIsAppLocked(false);
  }

  async function togglePin(enabled: boolean) {
    if (!enabled) {
      await SecureStore.deleteItemAsync('user_pin');
      setIsPinSet(false);
      setIsAppLocked(false);
    }
  }

  async function unlockWithPin(pin: string) {
    const savedPin = await SecureStore.getItemAsync('user_pin');
    if (savedPin === pin) {
      setIsAppLocked(false);
      return true;
    }
    return false;
  }

  async function unlockWithBiometrics() {
    const hasHardware = await LocalAuthentication.hasHardwareAsync();
    const isEnrolled = await LocalAuthentication.isEnrolledAsync();

    if (!hasHardware || !isEnrolled) return false;

    const result = await LocalAuthentication.authenticateAsync({
      promptMessage: t('auth.login.biometricPrompt'),
      fallbackLabel: t('auth.login.biometricFallback'),
    });

    if (result.success) {
      setIsAppLocked(false);
      return true;
    }
    return false;
  }

  async function toggleBiometrics(enabled: boolean) {
    if (enabled) {
      const hasHardware = await LocalAuthentication.hasHardwareAsync();
      const isEnrolled = await LocalAuthentication.isEnrolledAsync();
      if (!hasHardware || !isEnrolled) {
        throw new Error('biometrics_unavailable');
      }
    }
    await SecureStore.setItemAsync('biometrics_enabled', enabled ? 'true' : 'false');
    setIsBiometricsEnabled(enabled);
  }

  async function switchOperatorByPin(pin: string, userId?: string): Promise<User> {
    const res = await staffPinApi.switchPin(pin, userId);
    await cache.clear({ preserveSyncQueue: true, preserveLastSync: true });
    if (res?.access_token) {
      await setToken(res.access_token);
    }
    if (res?.refresh_token) {
      await setRefreshToken(res.refresh_token);
    }
    if (res?.user) {
      setUser(res.user);
      setIsAppLocked(false);
    }
    return res.user;
  }

  const role = user?.role || 'shopkeeper';
  const access = getAccessContext(user);
  const accountRoles = access.accountRoles;
  const isSuperAdmin = access.isSuperAdmin;
  const isOrgAdmin = access.isOrgAdmin;
  const isBillingAdmin = access.isBillingAdmin;
  const hasOperationalAccess = access.hasOperationalAccess;

  return (
    <AuthContext.Provider
      value={{
        user,
        storedAccounts,
        activeAccountId,
        isLoading,
        isAuthenticated: !!user,
        isShopkeeper: role === 'shopkeeper',
        isOrgAdmin,
        isBillingAdmin,
        isSupplier: role === 'supplier',
        isStaff: role === 'staff',
        isSuperAdmin,
        hasAccountRole: (requiredRole: 'billing_admin' | 'org_admin') => isSuperAdmin || accountRoles.includes(requiredRole) || role === 'shopkeeper',
        hasPermission: (module: string, level: 'read' | 'write' = 'read') => {
          return hasModulePermission(user, module as any, level);
        },
        hasOperationalAccess,
        login,
        loginWithSocial,
        completeSocialProfile,
        register,
        verifyPhone,
        verifyEmail,
        restoreSession,
        addAccount,
        switchAccount,
        removeStoredAccount,
        registerPushTokenForStoredAccounts,
        logout,
        switchStore,
        switchOperatorByPin,
        isAppLocked,
        isPinSet,
        isBiometricsEnabled,
        setPin,
        unlockWithPin,
        unlockWithBiometrics,
        toggleBiometrics,
        togglePin,
        hasProduction,
        isRestaurant,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return context;
}
