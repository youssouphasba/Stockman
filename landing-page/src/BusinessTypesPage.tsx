import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import SEO from './components/SEO';
import { SiteFooter, SiteHeader } from './components/SiteChrome';
import { getStringArray } from './utils/translation';
import {
  BUSINESS_TYPE_SLUGS,
  ENTERPRISE_SIGNUP_URL,
  LANDING_DEMO_PATH,
  LANDING_KEYWORDS,
} from './data/marketing';

export default function BusinessTypesPage() {
  const { t } = useTranslation();

  const structuredData = [
    {
      '@context': 'https://schema.org',
      '@type': 'CollectionPage',
      name: 'Business types Stockman',
      url: 'https://stockman.pro/business-types',
      description: t('business_types_page.subtitle'),
    },
  ];

  return (
    <div className="da">
      <SEO
        title={t('business_types_page.h1')}
        description={t('business_types_page.subtitle')}
        url="https://stockman.pro/business-types"
        keywords={[...LANDING_KEYWORDS, 'business types', 'logiciel commerce', 'logiciel restaurant', 'logiciel production']}
        structuredData={structuredData}
      />

      <SiteHeader />

      <section className="da-section da-subhero">
        <p className="da-eyebrow">{t('business_types_page.badge')}</p>
        <h1>{t('business_types_page.h1')}</h1>
        <p className="da-lead">{t('business_types_page.subtitle')}</p>
      </section>

      <section className="da-section da-section-tight">
        <div className="da-sector-grid">
          {BUSINESS_TYPE_SLUGS.map((slug) => {
            const highlights = getStringArray(t, `business_types.${slug}.highlights`).slice(0, 4);
            return (
              <article key={slug} className="da-sector-card">
                <div className="da-sector-head">
                  <h2>{t(`business_types.${slug}.title`)}</h2>
                  <span className="da-plan-tag">{t(`business_types.${slug}.recommended_plan`)}</span>
                </div>
                <p className="da-sector-desc">{t(`business_types.${slug}.overview`)}</p>
                {highlights.length > 0 && (
                  <ul className="da-perks">
                    {highlights.map((item) => <li key={item}>{item}</li>)}
                  </ul>
                )}
                <div className="da-actions">
                  <a className="da-btn" href={ENTERPRISE_SIGNUP_URL}>
                    {t('new_landing.nav.try', 'Essayer gratuitement')}
                  </a>
                  <Link to="/site-gratuit">{t('new_landing.final.models', 'Voir les modèles')}</Link>
                </div>
              </article>
            );
          })}
        </div>
      </section>

      <section className="da-section da-dark da-final">
        <h2>{t('new_landing.final.title', 'Prêt à maîtriser votre commerce ?')}</h2>
        <p>{t('new_landing.hero.subtitle', 'Stock, ventes, clients et dettes. Fonctionne sans internet. Le site de votre boutique est inclus, en plus.')}</p>
        <div className="da-actions">
          <a className="da-btn da-btn-light" href={ENTERPRISE_SIGNUP_URL}>{t('new_landing.nav.try', 'Essayer gratuitement')}</a>
          <Link to={LANDING_DEMO_PATH}>{t('new_landing.hero.cta_demo', 'Tester la démo')}</Link>
        </div>
      </section>

      <SiteFooter />
    </div>
  );
}
