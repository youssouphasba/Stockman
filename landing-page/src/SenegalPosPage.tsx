import React from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import SEO from './components/SEO';
import { SiteFooter, SiteHeader } from './components/SiteChrome';
import { ENTERPRISE_SIGNUP_URL, MOBILE_APP_URL } from './data/marketing';
import './NewLanding.css';

// Page SEO dédiée « logiciel de caisse Sénégal ».
// Contenu dans les locales (clé senegal_pos, 15 langues), français d'abord.
// Tarifs Sénégal réels du code (utils/pricing.ts, région FCFA) : aucun prix
// inventé, aucun avis, aucun chiffre d'utilisateurs.
const SenegalPosPage: React.FC = () => {
  const { t } = useTranslation();
  const url = 'https://stockman.pro/logiciel-de-caisse-senegal';
  const criteria = [1, 2, 3, 4, 5, 6, 7, 8].map((i) => ({
    title: t(`senegal_pos.c${i}_title`),
    desc: t(`senegal_pos.c${i}_desc`),
  }));
  const faq = [1, 2, 3, 4, 5, 6, 7, 8].map((i) => ({
    q: t(`senegal_pos.q${i}`),
    a: t(`senegal_pos.a${i}`),
  }));

  return (
    <div className="da">
      <SEO
        title={t('senegal_pos.seo_title')}
        description={t('senegal_pos.seo_desc')}
        url={url}
        image="https://stockman.pro/assets/screenshots/pos-overview.jpg"
        keywords={[
          'logiciel de caisse Sénégal',
          'meilleur logiciel de caisse au Sénégal',
          'meilleure application de caisse',
          'application de gestion de stock Sénégal',
          'logiciel de gestion de commerce Sénégal',
          'caisse Wave Orange Money',
          'dettes clients',
          'hors ligne',
        ]}
        structuredData={[
          {
            '@context': 'https://schema.org',
            '@type': 'SoftwareApplication',
            name: 'Stockman',
            alternateName: 'Stockman Pro',
            downloadUrl: [
              'https://play.google.com/store/apps/details?id=com.youssouphasba.stockman',
              'https://apps.apple.com/app/stockman/id6760587628',
            ],
            sameAs: [
              'https://play.google.com/store/apps/details?id=com.youssouphasba.stockman',
              'https://apps.apple.com/app/stockman/id6760587628',
              'https://www.instagram.com/stockmanpro',
            ],
            applicationCategory: 'BusinessApplication',
            operatingSystem: 'iOS, Android, Web',
            url,
            description: t('senegal_pos.seo_desc'),
            inLanguage: 'fr',
            offers: [
              { '@type': 'Offer', name: 'Starter Sénégal', price: '2500', priceCurrency: 'XOF' },
              { '@type': 'Offer', name: 'Pro Sénégal', price: '4900', priceCurrency: 'XOF' },
              { '@type': 'Offer', name: 'Enterprise Sénégal', price: '9900', priceCurrency: 'XOF' },
            ],
          },
          {
            '@context': 'https://schema.org',
            '@type': 'FAQPage',
            url,
            inLanguage: 'fr',
            mainEntity: faq.map(({ q, a }) => ({
              '@type': 'Question',
              name: q,
              acceptedAnswer: { '@type': 'Answer', text: a },
            })),
          },
        ]}
      />
      <SiteHeader />
      <main>
        <section className="da-hero">
          <div>
            <p className="da-eyebrow">{t('senegal_pos.eyebrow')}</p>
            <h1>{t('senegal_pos.h1')}</h1>
            <p>{t('senegal_pos.subtitle')}</p>
            <div className="da-actions">
              <a className="da-btn" href={ENTERPRISE_SIGNUP_URL}>{t('senegal_pos.cta_trial')}</a>
              <a href={MOBILE_APP_URL}>{t('senegal_pos.cta_app')}</a>
            </div>
            <p>{t('senegal_pos.trial_note')}</p>
          </div>
          <img
            src="/assets/screenshots/senegal-caisse.svg"
            alt={t('senegal_pos.shot_pos')}
            loading="eager"
          />
        </section>

        <section className="da-section">
          <h2>{t('senegal_pos.utility_title')}</h2>
          <p>{t('senegal_pos.utility_intro')}</p>
          <div className="da-grid" style={{ padding: '24px 0' }}>
            {[1, 2, 3, 4].map((i) => (
              <article key={i}>
                <h3>{t(`senegal_pos.u${i}_title`)}</h3>
                <p>{t(`senegal_pos.u${i}_desc`)}</p>
              </article>
            ))}
          </div>
        </section>

        <section className="da-section">
          <h2>{t('senegal_pos.criteria_title')}</h2>
          <p>{t('senegal_pos.criteria_intro')}</p>
          <div className="da-grid" style={{ padding: '24px 0' }}>
            {criteria.map((c) => (
              <article key={c.title}>
                <h3>{c.title}</h3>
                <p>{c.desc}</p>
              </article>
            ))}
          </div>
          <div className="da-shots">
            <figure>
              <img src="/assets/screenshots/senegal-produits.svg" alt={t('senegal_pos.shot_products')} loading="lazy" />
              <figcaption>{t('senegal_pos.shot_products')}</figcaption>
            </figure>
            <figure>
              <img src="/assets/screenshots/senegal-clients.svg" alt={t('senegal_pos.shot_clients')} loading="lazy" />
              <figcaption>{t('senegal_pos.shot_clients')}</figcaption>
            </figure>
            <figure>
              <img src="/assets/screenshots/senegal-accueil.svg" alt={t('senegal_pos.shot_home')} loading="lazy" />
              <figcaption>{t('senegal_pos.shot_home')}</figcaption>
            </figure>
            <figure>
              <img src="/assets/screenshots/senegal-compta.svg" alt={t('senegal_pos.shot_accounting')} loading="lazy" />
              <figcaption>{t('senegal_pos.shot_accounting')}</figcaption>
            </figure>
          </div>
        </section>

        <section className="da-section da-dark">
          <h2>{t('senegal_pos.best_title')}</h2>
          <p>{t('senegal_pos.best_text')}</p>
          <h2>{t('senegal_pos.pricing_title')}</h2>
          <p>{t('senegal_pos.pricing_text')}</p>
        </section>

        <section className="da-section">
          <h2>{t('senegal_pos.faq_title')}</h2>
          <div className="da-faq">
            {faq.map(({ q, a }) => (
              <details key={q}>
                <summary>{q}</summary>
                <p>{a}</p>
              </details>
            ))}
          </div>
          <h2>{t('senegal_pos.related_title')}</h2>
          <p>
            <Link to="/pos">{t('senegal_pos.related_pos')}</Link>
            {' · '}
            <Link to="/products">{t('senegal_pos.related_products')}</Link>
            {' · '}
            <Link to="/clients">{t('senegal_pos.related_clients')}</Link>
            {' · '}
            <Link to="/blog">{t('senegal_pos.related_blog')}</Link>
          </p>
        </section>

        <section className="da-section da-final">
          <h2>{t('senegal_pos.final_title')}</h2>
          <p>{t('senegal_pos.final_text')}</p>
          <div className="da-actions">
            <a className="da-btn" href={ENTERPRISE_SIGNUP_URL}>{t('senegal_pos.cta_trial')}</a>
          </div>
          <img
            src="/assets/screenshots/stockman_official_mascot_logo_1771205543077.png"
            alt="Stockman"
            width={64}
            height={64}
            loading="lazy"
          />
        </section>
      </main>
      <SiteFooter />
    </div>
  );
};

export default SenegalPosPage;
