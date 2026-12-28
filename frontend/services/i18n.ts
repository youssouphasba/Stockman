import i18n, { LanguageDetectorAsyncModule } from 'i18next';
import { initReactI18next } from 'react-i18next';
import * as Localization from 'expo-localization';
import AsyncStorage from '@react-native-async-storage/async-storage';

// Import locales
import fr from '../locales/fr.json';
import en from '../locales/en.json';
import es from '../locales/es.json';
import wo from '../locales/wo.json';
import ff from '../locales/ff.json';
import zh from '../locales/zh.json';
import hi from '../locales/hi.json';
import de from '../locales/de.json';
import it from '../locales/it.json';
import pl from '../locales/pl.json';
import ro from '../locales/ro.json';
import pt from '../locales/pt.json';
import tr from '../locales/tr.json';
import ar from '../locales/ar.json';
import ru from '../locales/ru.json';
import { setOrderPaymentTranslator } from '../utils/orderPayment';
import { setDenkmaShippingTranslator } from '../utils/denkmaShipping';
import { setBoxtalShippingTranslator } from '../utils/boxtalShipping';
import { setDenkmaSignupTranslator } from '../utils/denkmaSignup';
import { setEcommerceAppearanceTranslator } from '../utils/ecommerceAppearance';
import { setEcommerceDomainTranslator } from '../utils/ecommerceDomain';
import { setEcommerceSetupTranslator } from '../utils/ecommerceSetup';
import { setActiveLocale } from '../utils/activeLocale';
import { I18nManager } from 'react-native';
import { setSharedRestaurantTranslator } from '../../shared/restaurant';

const resources = {
    fr: { translation: fr },
    en: { translation: en },
    es: { translation: es },
    wo: { translation: wo },
    ff: { translation: ff },
    zh: { translation: zh },
    hi: { translation: hi },
    de: { translation: de },
    it: { translation: it },
    pl: { translation: pl },
    ro: { translation: ro },
    pt: { translation: pt },
    tr: { translation: tr },
    ar: { translation: ar },
    ru: { translation: ru },
};

const LANGUAGE_KEY = 'user-language';
const MANUAL_FLAG_KEY = 'user-language-manual';

const languageDetector: LanguageDetectorAsyncModule = {
    type: 'languageDetector',
    async: true,
    detect: (callback) => {
        void (async () => {
            try {
                const isManual = await AsyncStorage.getItem(MANUAL_FLAG_KEY);
                const savedLanguage = await AsyncStorage.getItem(LANGUAGE_KEY);

                console.log('[i18n] Detection started. Manual flag:', isManual, 'Saved lang:', savedLanguage);

                if (isManual === 'true' && savedLanguage) {
                    console.log('[i18n] SUCCESS: Using manually selected language:', savedLanguage);
                    callback(savedLanguage);
                    return;
                }

                if (savedLanguage && isManual !== 'true') {
                    await AsyncStorage.removeItem(LANGUAGE_KEY);
                    console.log('[i18n] CLEANUP: Removed stale language cache');
                }
            } catch (error) {
                console.error('[i18n] Error during detection:', error);
            }

            const locales = Localization.getLocales();
            const deviceLanguage = locales?.[0]?.languageCode ?? 'fr';

            console.log('[i18n] SYSTEM: Device Locales:', JSON.stringify(locales));
            console.log('[i18n] FINAL CHOICE: Using system language ->', deviceLanguage);

            callback(deviceLanguage);
        })();
    },
    init: () => { },
    cacheUserLanguage: async (lng: string) => {
        // Note: Automatic caching is disabled here to avoid locking the system language.
        // Persistence is handled manually in LanguagePickerModal for user-initiated changes.
    },
};

i18n
    .use(languageDetector)
    .use(initReactI18next)
    .init({
        resources,
        // Texte manquant dans une langue : le wolof et le peul reprennent le français, les autres l'anglais.
        fallbackLng: { wo: ['fr'], ff: ['fr'], fr: [], default: ['en', 'fr'] },
        interpolation: {
            escapeValue: false,
        },
        react: {
            useSuspense: false,
        },
    });

// Libellés de paiement des commandes en ligne (fichier partagé avec le web, sans dépendance à i18next).
setOrderPaymentTranslator((key, fallback, vars) => i18n.t(key, { defaultValue: fallback, ...(vars || {}) }));
setDenkmaShippingTranslator((key, fallback, vars) => i18n.t(key, { defaultValue: fallback, ...(vars || {}) }));
setBoxtalShippingTranslator((key, fallback, vars) => i18n.t(key, { defaultValue: fallback, ...(vars || {}) }));
setDenkmaSignupTranslator((key, fallback, vars) => i18n.t(key, { defaultValue: fallback, ...(vars || {}) }));
setEcommerceAppearanceTranslator((key, fallback, vars) => i18n.t(key, { defaultValue: fallback, ...(vars || {}) }));
setEcommerceDomainTranslator((key, fallback, vars) => i18n.t(key, { defaultValue: fallback, ...(vars || {}) }));
setEcommerceSetupTranslator((key, fallback, vars) => i18n.t(key, { defaultValue: fallback, ...(vars || {}) }));
setSharedRestaurantTranslator((key, fallback, vars) => i18n.t(key, { defaultValue: fallback, ...(vars || {}) }));

// Sens de lecture (arabe) : on autorise le RTL et on aligne le sens natif sur
// la langue active. React Native n'applique le changement qu'au redémarrage
// de l'application : on ne force aucun rechargement en pleine session (risque
// de perdre une vente en cours), le nouveau sens s'applique au prochain lancement.
export function applyReadingDirection(language?: string | null): boolean {
    const rtl = String(language || i18n.language || '').toLowerCase().startsWith('ar');
    I18nManager.allowRTL(true);
    if (I18nManager.isRTL !== rtl) {
        I18nManager.forceRTL(rtl);
    }
    return rtl;
}
i18n.on('languageChanged', (language) => {
    applyReadingDirection(language);
});

// Dates, heures et nombres suivent la langue active de l'utilisateur.
setActiveLocale(i18n.resolvedLanguage || i18n.language);
i18n.on('languageChanged', (lng) => setActiveLocale(lng));

export default i18n;
