import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import SEO from './components/SEO';
import { SiteFooter, SiteHeader } from './components/SiteChrome';

const PLAY_STORE_URL = 'https://play.google.com/store/apps/details?id=com.youssouphasba.stockman';
const APP_STORE_URL = 'https://apps.apple.com/app/stockman/id6760587628';
const WEB_APP_URL = 'https://app.stockman.pro';

function getRedirectUrl(): string {
  const ua = navigator.userAgent.toLowerCase();
  if (/android/.test(ua)) return PLAY_STORE_URL;
  if (/iphone|ipad|ipod/.test(ua)) return APP_STORE_URL;
  return '';
}

export default function AppDownload() {
  const { t } = useTranslation();

  useEffect(() => {
    const url = getRedirectUrl();
    if (url) {
      window.location.replace(url);
    }
  }, []);

  return (
    <div className="da">
      <SEO
        title="Application mobile Stockman - Télécharger sur iOS et Android"
        description="Téléchargez l'application mobile Stockman sur l'App Store ou Google Play pour gérer stock, ventes, clients et dettes. Fonctionne sans internet. Essai gratuit sans carte bancaire."
        url="https://stockman.pro/app"
      />
      <SiteHeader />
      <section className="da-section da-subhero" style={{ textAlign: 'center', maxWidth: 680, margin: '0 auto' }}>
        <p className="da-eyebrow">iOS · Android · Web</p>
        <h1>{t('new_landing.hero.cta_app', 'Télécharger l’application')}</h1>
        <p className="da-lead">
          {t('new_landing.hero.subtitle', 'Stock, ventes, clients et dettes. Fonctionne sans internet. Le site de votre boutique est inclus, en plus.')}
        </p>
        <div className="da-actions" style={{ justifyContent: 'center' }}>
          <a className="da-btn" href={PLAY_STORE_URL}>Google Play (Android)</a>
          <a className="da-btn" href={APP_STORE_URL}>App Store (iOS)</a>
          <a className="da-btn da-btn-light" href={WEB_APP_URL}>Web App (Ordinateur)</a>
        </div>
        <p style={{ marginTop: 18 }}>
          <Link to="/">← {t('new_landing.not_found.home', 'Retour à l’accueil')}</Link>
        </p>
      </section>
      <SiteFooter />
    </div>
  );
}
