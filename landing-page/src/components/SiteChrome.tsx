import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { APP_LOGIN_URL, ENTERPRISE_SIGNUP_URL, LANDING_DEMO_PATH } from '../data/marketing';
import { detectBrowserCountryCode } from '../utils/pricing';

export const LANDING_LANGUAGES = [
  { code: 'fr', label: 'Français' },
  { code: 'en', label: 'English' },
  { code: 'es', label: 'Español' },
  { code: 'pt', label: 'Português' },
  { code: 'de', label: 'Deutsch' },
  { code: 'it', label: 'Italiano' },
  { code: 'ar', label: 'العربية' },
  { code: 'wo', label: 'Wolof' },
  { code: 'ff', label: 'Pulaar' },
  { code: 'tr', label: 'Türkçe' },
  { code: 'ru', label: 'Русский' },
  { code: 'zh', label: '中文' },
  { code: 'hi', label: 'हिन्दी' },
  { code: 'pl', label: 'Polski' },
  { code: 'ro', label: 'Română' },
] as const;

export const REGION_OPTIONS = [
  { code: 'SN', label: 'Sénégal (FCFA)' },
  { code: 'CI', label: 'Côte d’Ivoire (FCFA)' },
  { code: 'CM', label: 'Cameroun (FCFA)' },
  { code: 'GN', label: 'Guinée (GNF)' },
  { code: 'FR', label: 'France (EUR)' },
  { code: 'BE', label: 'Belgique (EUR)' },
  { code: 'US', label: 'International (USD)' },
] as const;

export function SiteHeader() {
  const { t, i18n } = useTranslation();
  const { pathname } = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  const activeLang = (i18n.resolvedLanguage || i18n.language || 'fr').split('-')[0].toLowerCase();

  const handleLanguageChange = (nextLang: string) => {
    void i18n.changeLanguage(nextLang);
    if (typeof document !== 'undefined') {
      document.documentElement.lang = nextLang;
      document.documentElement.dir = nextLang === 'ar' ? 'rtl' : 'ltr';
    }
  };

  const navItems = [
    { to: '/fonctionnalites', label: t('new_landing.nav.features', 'Fonctionnalités') },
    { to: '/site-gratuit', label: t('new_landing.nav.site', 'Votre site gratuit') },
    { to: '/business-types', label: t('new_landing.nav.sectors', 'Métiers') },
    { to: '/domaines', label: t('new_landing.nav.domains', 'Domaines') },
    { to: LANDING_DEMO_PATH, label: t('new_landing.nav.demo', 'Démo') },
  ];

  return (
    <header className="da-nav">
      <Link to="/" className="da-logo" onClick={() => setMenuOpen(false)}>
        <img src="/assets/screenshots/stockman_official_mascot_logo_1771205543077.png" alt="Stockman" />
        Stockman
      </Link>
      <button
        type="button"
        className="da-burger"
        aria-expanded={menuOpen}
        aria-label={t('new_landing.nav.menu', 'Ouvrir le menu')}
        onClick={() => setMenuOpen((prev) => !prev)}
      >
        {menuOpen ? '✕' : '☰'}
      </button>
      <nav className={menuOpen ? 'open' : ''}>
        {navItems.map((item) => (
          <Link
            key={item.to}
            to={item.to}
            className={pathname === item.to ? 'da-nav-active' : ''}
            onClick={() => setMenuOpen(false)}
          >
            {item.label}
          </Link>
        ))}
      </nav>
      <div className={`da-nav-actions ${menuOpen ? 'open' : ''}`}>
        <select
          className="da-lang-select"
          value={activeLang}
          onChange={(e) => handleLanguageChange(e.target.value)}
          aria-label={t('new_landing.nav.language', 'Langue')}
        >
          {LANDING_LANGUAGES.map((lang) => (
            <option key={lang.code} value={lang.code}>{lang.label}</option>
          ))}
        </select>
        <a className="da-login-link" href={APP_LOGIN_URL}>{t('new_landing.nav.login', 'Se connecter')}</a>
        <a className="da-btn" href={ENTERPRISE_SIGNUP_URL}>{t('new_landing.nav.try', 'Essayer gratuitement')}</a>
      </div>
    </header>
  );
}

export function SiteFooter({
  countryCode,
  onCountryChange,
}: {
  countryCode?: string;
  onCountryChange?: (next: string) => void;
}) {
  const { t, i18n } = useTranslation();
  const activeLang = (i18n.resolvedLanguage || i18n.language || 'fr').split('-')[0].toLowerCase();

  const handleLanguageChange = (nextLang: string) => {
    void i18n.changeLanguage(nextLang);
    if (typeof document !== 'undefined') {
      document.documentElement.lang = nextLang;
      document.documentElement.dir = nextLang === 'ar' ? 'rtl' : 'ltr';
    }
  };

  return (
    <footer className="da-footer">
      <div className="da-footer-brand">
        <img src="/assets/screenshots/stockman_official_mascot_logo_1771205543077.png" alt="Stockman" />
        <p>{t('new_landing.footer.company', 'Stockman — disponible dans 234 pays et 15 langues.')}</p>
      </div>
      <div className="da-footer-controls">
        <select
          className="da-lang-select"
          value={activeLang}
          onChange={(e) => handleLanguageChange(e.target.value)}
          aria-label={t('new_landing.nav.language', 'Langue')}
        >
          {LANDING_LANGUAGES.map((lang) => (
            <option key={lang.code} value={lang.code}>{lang.label}</option>
          ))}
        </select>
        {countryCode && onCountryChange && (
          <select
            className="da-region-select"
            value={REGION_OPTIONS.some((r) => r.code === countryCode.toUpperCase()) ? countryCode.toUpperCase() : 'US'}
            onChange={(e) => onCountryChange(e.target.value)}
            aria-label={t('new_landing.plans.region_aria', 'Pays et devise')}
          >
            {REGION_OPTIONS.map((r) => (
              <option key={r.code} value={r.code}>{r.label}</option>
            ))}
          </select>
        )}
      </div>
      <nav>
        {/* Page Sénégal : lien affiché seulement pour un visiteur détecté au
            Sénégal (même détection pays que les prix, locale et fuseau).
            La page reste indexable à son URL pour Google. */}
        {(countryCode || detectBrowserCountryCode()).toUpperCase() === 'SN' && (
          <Link to="/logiciel-de-caisse-senegal">{t('senegal_pos.nav_label', 'Logiciel de caisse Sénégal')}</Link>
        )}
        <Link to="/enterprise">Enterprise</Link>
        <Link to="/about">{t('new_landing.footer.about', 'À propos')}</Link>
        <Link to="/blog">{t('new_landing.footer.blog', 'Blog')}</Link>
        <Link to="/help">{t('new_landing.nav.help', 'Aide')}</Link>
        <Link to="/privacy">{t('new_landing.footer.privacy', 'Confidentialité')}</Link>
        <Link to="/terms">{t('new_landing.footer.terms', 'Conditions')}</Link>
      </nav>
    </footer>
  );
}
