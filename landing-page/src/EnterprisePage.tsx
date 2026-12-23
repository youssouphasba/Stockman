import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import SEO from './components/SEO';
import { SiteFooter, SiteHeader } from './components/SiteChrome';
import { getObjectArray } from './utils/translation';
import {
  ENTERPRISE_PRICING_URL,
  ENTERPRISE_SIGNUP_URL,
  LANDING_DEMO_PATH,
  LANDING_KEYWORDS,
} from './data/marketing';

export default function EnterprisePage() {
  const { t } = useTranslation();
  const highlights = getObjectArray<{ title: string; desc: string }>(t, 'enterprise_highlights').slice(0, 6);

  const structuredData = [
    {
      '@context': 'https://schema.org',
      '@type': 'SoftwareApplication',
      name: 'Stockman Enterprise',
      applicationCategory: 'BusinessApplication',
      operatingSystem: 'Web, iOS, Android',
      url: 'https://stockman.pro/enterprise',
      image: 'https://stockman.pro/assets/screenshots/enterprise-executive-dashboard.png',
      description: t('enterprise_page.subtitle'),
      offers: { '@type': 'Offer', url: ENTERPRISE_PRICING_URL, priceCurrency: 'EUR', price: '14.99' },
    },
  ];

  return (
    <div className="da">
      <SEO
        title={`${t('enterprise_page.h1_pre')} ${t('enterprise_page.h1_gradient')} - Stockman`}
        description={t('enterprise_page.subtitle')}
        url="https://stockman.pro/enterprise"
        image="https://stockman.pro/assets/screenshots/enterprise-executive-dashboard.png"
        keywords={[...LANDING_KEYWORDS, 'Stockman Enterprise', 'application web gestion entreprise']}
        structuredData={structuredData}
      />

      <SiteHeader />

      <section className="da-hero">
        <div>
          <p className="da-eyebrow">{t('enterprise_page.badge')}</p>
          <h1>{t('enterprise_page.h1_pre')} {t('enterprise_page.h1_gradient')}</h1>
          <p>{t('enterprise_page.subtitle')}</p>
          <div className="da-actions">
            <a className="da-btn" href={ENTERPRISE_SIGNUP_URL}>
              {t('new_landing.nav.try', 'Essayer gratuitement')}
            </a>
            <Link to={`${LANDING_DEMO_PATH}?type=enterprise`}>
              {t('enterprise_page.cta_demo')}
            </Link>
          </div>
        </div>
        <figure className="da-showcase-frame">
          <div className="da-showcase-bar" aria-hidden="true">
            <span /><span /><span />
            <em>app.stockman.pro</em>
          </div>
          <img
            src="/assets/screenshots/enterprise-executive-dashboard.png"
            alt="Stockman Enterprise"
          />
        </figure>
      </section>

      <section className="da-section">
        <h2>{t('new_landing.plans.enterprise_summary', 'Recommandé — en plus de Starter :')}</h2>
        <div className="da-grid">
          {highlights.map((item) => (
            <article key={item.title}>
              <h3>{item.title}</h3>
              <p>{item.desc}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="da-section da-dark da-final">
        <h2>{t('new_landing.final.title', 'Prêt à maîtriser votre commerce ?')}</h2>
        <p>{t('new_landing.plans.enterprise_p3', 'Boutiques et points de vente illimités')} · {t('new_landing.plans.enterprise_p4', 'Utilisateurs illimités et permissions par rôle')} · {t('new_landing.plans.enterprise_p5', 'Gestion complète depuis le back-office web')}.</p>
        <div className="da-actions">
          <a className="da-btn da-btn-light" href={ENTERPRISE_SIGNUP_URL}>{t('new_landing.nav.try', 'Essayer gratuitement')}</a>
          <Link to="/#offres">{t('new_landing.plans.title', 'Des offres claires')}</Link>
        </div>
      </section>

      <SiteFooter />
    </div>
  );
}
