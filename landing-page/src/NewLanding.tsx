import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import SEO from './components/SEO';
import { SiteFooter, SiteHeader, REGION_OPTIONS } from './components/SiteChrome';
import { detectBrowserCountryCode, fetchPublicPricing, type PublicPricingResponse } from './utils/pricing';
import { ENTERPRISE_SIGNUP_URL, LANDING_DEMO_PATH, MOBILE_APP_URL } from './data/marketing';
import './NewLanding.css';

type LandingPageKind = 'home' | 'features' | 'site' | 'domains' | 'not-found';

type PublicDomainResult = {
  domain: string;
  extension: string;
  free: boolean;
  suggestion?: boolean;
  purchasable: boolean;
  validation_required?: boolean;
  available: boolean | null;
  quote?: {
    total?: number;
    renewal_total?: number | null;
    currency?: string;
  } | null;
};

const MODELS: Record<string, [string, string][]> = {
  'Épicerie': [['Halle Verte', 'epicerie-halle'], ['Marché Soleil', 'epicerie-soleil'], ['Fine', 'epicerie-fine'], ['Quartier', 'epicerie-quartier'], ['Panier', 'epicerie-panier']],
  'Pharmacie': [['Officine Claire', 'pharmacie-officine'], ['Para Essentielle', 'pharmacie-para'], ['Bien-Être', 'pharmacie-bienetre'], ['Santé du Quotidien', 'pharmacie-quotidien'], ['Comptoir Para', 'pharmacie-comptoir']],
  'Mode': [['Podium', 'mode-podium'], ['Rue', 'mode-rue'], ['Minimal', 'mode-minimal'], ['Héritage', 'mode-heritage'], ['Capsule', 'mode-capsule']],
  'Bambinerie': [['Naissance', 'bambinerie-naissance'], ['Cocon', 'bambinerie-cocon'], ['Éveil', 'bambinerie-eveil'], ['Liste Naissance', 'bambinerie-liste'], ['Petit Marché', 'bambinerie-marche']],
  'Beauté': [['Maison de Beauté', 'cosmetiques-maison'], ['Savon et Karité', 'cosmetiques-savon'], ['Routine', 'cosmetiques-routine'], ['Galerie Beauté', 'cosmetiques-galerie'], ['Marché Beauté', 'cosmetiques-marche']],
  'Électronique': [['Volta', 'electronique-volta'], ['Labo', 'electronique-labo'], ['Galerie', 'electronique-galerie'], ['Marché Tech', 'electronique-marche'], ['Service Plus', 'electronique-service']],
  'Quincaillerie': [['Chantier', 'quincaillerie-chantier'], ['Matériaux', 'quincaillerie-materiaux'], ['Maison et Travaux', 'quincaillerie-maison'], ['Dépôt Pro', 'quincaillerie-depot'], ['Atelier Maison', 'quincaillerie-atelier']],
  'Pièces auto': [['Atelier Technique', 'automobile-atelier'], ['Garage de Quartier', 'automobile-quartier'], ['Catalogue Pro', 'automobile-catalogue'], ['Performance', 'automobile-performance'], ['Entretien Simple', 'automobile-entretien']],
  'Papeterie': [['Bureau Clair', 'papeterie-bureau'], ['Atelier d’Impression', 'papeterie-impression'], ['Créative', 'papeterie-creative'], ['Fournitures Pro', 'papeterie-pro'], ['Rentrée et Listes', 'papeterie-rentree']],
  'Artisanat': [['Atelier Signature', 'artisanat-signature'], ['Bois et Mesure', 'artisanat-bois'], ['Forge Brute', 'artisanat-forge'], ['Cave et Fermentation', 'artisanat-cave'], ['Fabrique Locale', 'artisanat-fabrique']],
  'Restaurant': [['Braise', 'restaurant-braise'], ['Table Claire', 'restaurant-table'], ['Comptoir', 'restaurant-comptoir'], ['Terrasse', 'restaurant-terrasse'], ['Menu du Chef', 'restaurant-chef']],
  'Fast-food': [['Snack Express', 'fast-food-express'], ['Burger Nuit', 'fast-food-nuit'], ['Comptoir Midi', 'fast-food-comptoir'], ['Menu Familial', 'fast-food-familial'], ['Street Food', 'fast-food-street']],
  'Boulangerie': [['Le Fournil', 'boulangerie-fournil'], ['Vitrine Dorée', 'boulangerie-vitrine'], ['Pain du Matin', 'boulangerie-matin'], ['Pâtisserie Fine', 'boulangerie-fine'], ['Fournée Express', 'boulangerie-express']],
  'Traiteur': [['Banquet', 'traiteur-banquet'], ['Événement', 'traiteur-evenement'], ['Plateaux', 'traiteur-plateaux'], ['Chef à Domicile', 'traiteur-chef'], ['Devis et Menus', 'traiteur-devis']],
};

const WAEMU_COUNTRIES = new Set(['SN', 'CI', 'ML', 'BF', 'NE', 'TG', 'BJ', 'GW']);
const EUROPE_COUNTRIES = new Set(['AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR', 'HU', 'IE', 'IT', 'LV', 'LT', 'LU', 'MT', 'NL', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE', 'CH', 'GB']);

export default function NewLanding({ page = 'home' }: { page?: LandingPageKind }) {
  const { t, i18n } = useTranslation();
  const [countryCode, setCountryCode] = useState<string>(() => detectBrowserCountryCode());
  const [pricing, setPricing] = useState<PublicPricingResponse | null>(null);
  const [domain, setDomain] = useState('');
  const [domainResults, setDomainResults] = useState<PublicDomainResult[]>([]);
  const [domainLoading, setDomainLoading] = useState(false);
  const [domainError, setDomainError] = useState<string | null>(null);
  const [domainChoice, setDomainChoice] = useState<{ domain: string; mode: 'buy' | 'connect' } | null>(null);
  const [domainCart, setDomainCart] = useState<PublicDomainResult[]>([]);
  const [type, setType] = useState('Épicerie');
  const [featureTab, setFeatureTab] = useState<'retail' | 'restaurant'>('retail');
  const [activeShot, setActiveShot] = useState<number>(0);
  const [modelImgs, setModelImgs] = useState<Record<string, string>>({});
  const [openModel, setOpenModel] = useState<number | null>(null);
  const [fullImgs, setFullImgs] = useState<Record<string, string>>({});
  const lightboxScrollRef = useRef<HTMLDivElement>(null);
  const [trialMonths, setTrialMonths] = useState<number>(1);

  const activeLang = (i18n.resolvedLanguage || i18n.language || 'fr').split('-')[0].toLowerCase();

  useEffect(() => {
    let active = true;
    fetchPublicPricing(countryCode)
      .then((res) => {
        if (active && res) setPricing(res);
      })
      .catch(() => undefined);
    return () => { active = false; };
  }, [countryCode]);

  useEffect(() => {
    let active = true;
    fetch('https://stockman-production-149d.up.railway.app/api/public/trial-settings')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && data && typeof data.months === 'number' && data.months >= 1) {
          setTrialMonths(data.months);
        }
      })
      .catch(() => undefined);
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (openModel === null) return;
    const slug = type.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-');
    import(`./modeles-full/${slug}.json`).then(m => setFullImgs(m.default)).catch(() => setFullImgs({}));
  }, [openModel, type]);

  useEffect(() => {
    const slug = type.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-');
    setModelImgs({});
    import(`./modeles/${slug}.json`).then(m => setModelImgs(m.default)).catch(() => setModelImgs({}));
  }, [type]);

  useEffect(() => {
    if (openModel === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenModel(null);
      if (e.key === 'ArrowRight') setOpenModel(i => i === null ? i : (i + 1) % MODELS[type].length);
      if (e.key === 'ArrowLeft') setOpenModel(i => i === null ? i : (i + MODELS[type].length - 1) % MODELS[type].length);
    };
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = ''; };
  }, [openModel, type]);

  useEffect(() => {
    if (!domainChoice) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDomainChoice(null);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [domainChoice]);

  useEffect(() => {
    if (openModel !== null && lightboxScrollRef.current) {
      lightboxScrollRef.current.scrollTop = 0;
      lightboxScrollRef.current.scrollLeft = 0;
    }
  }, [openModel, type, fullImgs]);

  const normalizedCountry = (countryCode || 'FR').toUpperCase();
  const isSenegal = normalizedCountry === 'SN';
  const isWaemu = WAEMU_COUNTRIES.has(normalizedCountry);
  const isEurope = EUROPE_COUNTRIES.has(normalizedCountry);
  const trialLabel = trialMonths === 1
    ? t('new_landing.trial_one_month', '1 mois')
    : t('new_landing.trial_months', '{{count}} mois', { count: trialMonths });

  const planCatalog = useMemo(() => ([
    {
      id: 'starter' as const,
      name: 'Starter',
      price: pricing?.plans?.starter?.display_price || (isWaemu ? '2 500 FCFA' : '6,99 €'),
      summary: t('new_landing.plans.starter_summary', 'Application mobile complète pour démarrer.'),
      perks: [
        t('new_landing.plans.starter_p1', '1 point de vente'),
        t('new_landing.plans.starter_p2', '1 utilisateur'),
        t('new_landing.plans.starter_p3', 'Stock, ventes et alertes'),
        t('new_landing.plans.starter_p4', 'Site internet inclus, modèles basiques'),
      ],
      href: '/app',
      external: false,
      cta: t('new_landing.plans.starter_cta', 'Démarrer sur mobile'),
    },
    {
      id: 'pro' as const,
      name: 'Pro',
      price: pricing?.plans?.pro?.display_price || (isWaemu ? '4 900 FCFA' : '9,99 €'),
      summary: t('new_landing.plans.pro_summary', 'En plus de Starter :'),
      perks: [
        t('new_landing.plans.pro_p1', 'Jusqu’à 2 boutiques'),
        t('new_landing.plans.pro_p2', 'Site internet inclus, modèles basiques'),
        t('new_landing.plans.pro_p3', 'Jusqu’à 5 utilisateurs avec permissions par rôle'),
        t('new_landing.plans.pro_p4', 'Audit des doublons dans le catalogue existant'),
        t('new_landing.plans.pro_p5', 'Détection des anomalies de gestion'),
      ],
      href: '/app',
      external: false,
      cta: t('new_landing.plans.pro_cta', 'Essayer Pro sur mobile'),
    },
    {
      id: 'enterprise' as const,
      name: 'Enterprise',
      price: pricing?.plans?.enterprise?.display_price || (isWaemu ? '9 900 FCFA' : '14,99 €'),
      summary: t('new_landing.plans.enterprise_summary', 'Recommandé — en plus de Starter :'),
      perks: [
        t('new_landing.plans.enterprise_p1', 'Site internet personnalisable inclus'),
        t('new_landing.plans.enterprise_p2', 'Modèles premium du Studio'),
        t('new_landing.plans.enterprise_p3', 'Boutiques et points de vente illimités'),
        t('new_landing.plans.enterprise_p4', 'Utilisateurs illimités et permissions par rôle'),
        t('new_landing.plans.enterprise_p5', 'Gestion complète depuis le back-office web'),
        t('new_landing.plans.enterprise_p6', 'CRM, suivi financier et analyses sur le web'),
        t('new_landing.plans.enterprise_p7', 'Gestion des emplacements de stockage'),
        t('new_landing.plans.enterprise_p8', 'Alertes de saisonnalité et suggestions de prix'),
        t('new_landing.plans.enterprise_p9', 'Assistance prioritaire et accompagnement au déploiement'),
      ],
      href: ENTERPRISE_SIGNUP_URL,
      external: true,
      cta: t('new_landing.plans.enterprise_cta', 'Découvrir Enterprise'),
    },
  ]), [isWaemu, pricing, t]);

  const seoMap: Record<LandingPageKind, { title: string; description: string; url: string }> = {
    home: {
      title: t('new_landing.seo.home_title', 'Stockman - Maîtrisez votre commerce, stock, ventes et boutique'),
      description: t('new_landing.seo.home_desc', 'Stockman gère stock, ventes, clients et dettes, fonctionne sans internet, avec site boutique gratuit inclus. Essai gratuit sans carte bancaire.'),
      url: 'https://stockman.pro',
    },
    features: {
      title: t('new_landing.seo.features_title', 'Fonctionnalités Stockman - Stock, Caisse, Factures, Restaurant & IA'),
      description: t('new_landing.seo.features_desc', 'Découvrez toutes les fonctionnalités de Stockman : gestion de stock, caisse hors ligne, dettes clients, comptabilité, mode restaurant et boutique en ligne.'),
      url: 'https://stockman.pro/fonctionnalites',
    },
    site: {
      title: t('new_landing.seo.site_title', 'Votre site e-commerce gratuit inclus - Modèles Stockman par métier'),
      description: t('new_landing.seo.site_desc', 'Explorez nos modèles de boutique en ligne par métier synchronisés avec votre stock.'),
      url: 'https://stockman.pro/site-gratuit',
    },
    domains: {
      title: t('new_landing.seo.domains_title', 'Votre nom de domaine à votre nom - Stockman'),
      description: t('new_landing.seo.domains_desc', 'Adresse stockman.pro gratuite incluse, connexion de votre domaine existant et achat de domaine avec branchement et HTTPS automatiques.'),
      url: 'https://stockman.pro/domaines',
    },
    'not-found': {
      title: t('new_landing.seo.not_found_title', 'Page introuvable - Stockman'),
      description: t('new_landing.seo.not_found_desc', 'La page demandée est introuvable. Revenez à l’accueil de Stockman.'),
      url: 'https://stockman.pro',
    },
  };

  const faqItems: [string, string][] = [
    [
      t('new_landing.faq.q1', 'Est-ce que Stockman fonctionne vraiment sans connexion ?'),
      t('new_landing.faq.a1', 'Oui. Vous pouvez encaisser, gérer votre stock et enregistrer vos ventes hors ligne sur mobile ; tout se synchronise automatiquement dès que le réseau revient.'),
    ],
    [
      t('new_landing.faq.q2', 'Le site de ma boutique est-il vraiment inclus ?'),
      t('new_landing.faq.a2', 'Oui. Chaque boutique dispose gratuitement de son adresse nom.stockman.pro synchronisée en temps réel avec son stock réel.'),
    ],
    [
      t('new_landing.faq.q3', 'Puis-je utiliser mon propre nom de domaine ?'),
      t('new_landing.faq.a3', 'Oui. Vous pouvez brancher un domaine que vous possédez déjà (avec guide pas à pas) et acheter directement votre nom de domaine selon les extensions ouvertes dans votre pays.'),
    ],
    [
      t('new_landing.faq.q4', 'Faut-il une carte bancaire pour l’essai gratuit ?'),
      t('new_landing.faq.a4', 'Non. Vous testez librement sans carte bancaire et vous choisissez votre formule uniquement si Stockman vous convient.'),
    ],
  ];

  const seo = seoMap[page] || seoMap.home;

  const formatDomainPrice = (amount?: number | null, currency?: string) => {
    if (amount == null) return '';
    const cur = (currency || 'EUR').toUpperCase();
    if (cur === 'XOF' || cur === 'XAF') {
      return `${Math.round(amount).toLocaleString(activeLang || undefined)} FCFA`;
    }
    const zeroDec = new Set(['GNF', 'JPY', 'KRW', 'RWF', 'UGX', 'VND', 'MGA', 'BIF', 'DJF', 'KMF', 'PYG', 'VUV']);
    try {
      return new Intl.NumberFormat(activeLang || undefined, {
        style: 'currency',
        currency: cur,
        maximumFractionDigits: zeroDec.has(cur) ? 0 : 2,
      }).format(amount);
    } catch {
      return `${zeroDec.has(cur) ? Math.round(amount) : amount.toFixed(2)} ${cur}`;
    }
  };

  const search = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = domain.trim();
    if (!trimmed || domainLoading) return;
    setDomainLoading(true);
    setDomainError(null);
    try {
      const resp = await fetch('https://stockman-production-149d.up.railway.app/api/public/domains/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: trimmed, country_code: normalizedCountry }),
      });
      const data = await resp.json().catch(() => null);
      if (!resp.ok || !Array.isArray(data?.results)) {
        throw new Error(data?.detail || t('new_landing.domain.search_error', 'Recherche indisponible pour le moment.'));
      }
      setDomainResults(data.results);
    } catch (err: any) {
      setDomainError(err?.message || t('new_landing.domain.search_error', 'Recherche indisponible pour le moment.'));
      setDomainResults([]);
    } finally {
      setDomainLoading(false);
    }
  };

  const toggleDomainCart = (item: PublicDomainResult) => {
    setDomainCart((cart) => cart.some((x) => x.domain === item.domain)
      ? cart.filter((x) => x.domain !== item.domain)
      : cart.length >= 10 ? cart : [...cart, item]);
  };
  const cartCurrency = domainCart[0]?.quote?.currency;
  const cartTotal = domainCart.reduce((sum, x) => sum + (x.quote?.currency === cartCurrency ? (x.quote?.total || 0) : 0), 0);
  const cartRenewal = domainCart.reduce((sum, x) => sum + (x.quote?.currency === cartCurrency ? (x.quote?.renewal_total ?? x.quote?.total ?? 0) : 0), 0);

  const extBadge = (ext: string) => {
    if (ext === 'fr') return '🇫🇷';
    if (ext === 'sn' || ext === 'com.sn') return '🇸🇳';
    if (ext === 'stockman.pro') return '★';
    return '🌐';
  };

  const domainBox = (
    <form className="da-domain" onSubmit={(e) => void search(e)}>
      <label htmlFor="da-domain-input">{t('new_landing.domain.label', 'Votre boutique mérite son adresse')}</label>
      <div className="da-domain-bar">
        <input
          id="da-domain-input"
          value={domain}
          onChange={e => setDomain(e.target.value)}
          placeholder={t('new_landing.domain.placeholder', 'Ex. maboutique ou maboutique.com')}
          aria-label={t('new_landing.domain.aria', 'Votre nom de domaine ici')}
        />
        <button type="submit" disabled={domainLoading}>
          {domainLoading ? t('new_landing.domain.searching', 'Vérification…') : t('new_landing.domain.cta', 'Chercher mon domaine')}
        </button>
      </div>
      {domainError && <p className="da-domain-error">{domainError}</p>}
      {domainResults.length > 0 && (
        <ul className="da-domain-results" aria-live="polite">
          {domainResults.map((item) => {
            const stateClass = item.free
              ? 'is-free'
              : item.available === true
                ? 'is-available'
                : item.available === false
                  ? 'is-taken'
                  : 'is-unknown';
            return (
              <li key={item.domain} className={`da-domain-row ${stateClass}`}>
                <div className="da-domain-name">
                  <span className="da-domain-icon" aria-hidden="true">{extBadge(item.extension)}</span>
                  <strong>{item.domain}</strong>
                  {item.suggestion && (
                    <span className="da-domain-pill">{t('new_landing.domain.suggestion', 'Suggestion')}</span>
                  )}
                </div>
                <div className="da-domain-meta">
                  {item.free ? (
                    <>
                      <span className="da-domain-status">{t('new_landing.domain.free_badge', 'Inclus gratuitement')}</span>
                      <button
                        type="button"
                        className="da-domain-pick"
                        onClick={() => setDomainChoice({ domain: item.domain, mode: 'buy' })}
                      >
                        {t('new_landing.domain.pick_free', 'Utiliser')}
                      </button>
                    </>
                  ) : item.available === false ? (
                    <>
                      <span className="da-domain-status">{t('new_landing.domain.taken', 'Ce domaine n’est plus disponible.')}</span>
                      <button
                        type="button"
                        className="da-domain-connect"
                        onClick={() => setDomainChoice({ domain: item.domain, mode: 'connect' })}
                      >
                        {t('new_landing.domain.connect_mine', 'Il vous appartient ? Connecter →')}
                      </button>
                    </>
                  ) : item.available === true ? (
                    <>
                      <span className="da-domain-status">
                        {item.quote?.total != null
                          ? `${formatDomainPrice(item.quote.total, item.quote.currency)} / ${t('new_landing.domain.year', 'an')}`
                          : t('new_landing.domain.available_soon', 'Disponible · bientôt achetable')}
                      </span>
                      {item.purchasable ? (
                        <button
                          type="button"
                          className="da-domain-pick"
                          aria-pressed={domainCart.some((x) => x.domain === item.domain)}
                          onClick={() => toggleDomainCart(item)}
                        >
                          {domainCart.some((x) => x.domain === item.domain)
                            ? t('new_landing.domain.cart_remove', 'Retirer du panier')
                            : t('new_landing.domain.cart_add', 'Ajouter au panier')}
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="da-domain-pick"
                          onClick={() => setDomainChoice({ domain: item.domain, mode: 'buy' })}
                        >
                          {t('new_landing.domain.pick_reserve', 'Créer ma boutique')}
                        </button>
                      )}
                    </>
                  ) : (
                    <span className="da-domain-status">{t('new_landing.domain.check_unavailable', 'Statut indisponible')}</span>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {domainCart.length > 0 && (
        <div className="da-domain-cart" aria-live="polite">
          <strong>{t('new_landing.domain.cart_title', 'Votre panier')}</strong>
          <ul>
            {domainCart.map((item) => (
              <li key={item.domain}>
                <span>{item.domain}</span>
                <span>{formatDomainPrice(item.quote?.total, item.quote?.currency)} / {t('new_landing.domain.year', 'an')}</span>
                <button type="button" onClick={() => toggleDomainCart(item)} aria-label={`${t('new_landing.domain.cart_remove', 'Retirer du panier')} : ${item.domain}`}>×</button>
              </li>
            ))}
          </ul>
          <p>
            {t('new_landing.domain.cart_total', 'Total première année')} : <b>{formatDomainPrice(cartTotal, cartCurrency)}</b>
            {' · '}{t('new_landing.domain.cart_renewal', 'renouvellement')} {formatDomainPrice(cartRenewal, cartCurrency)} / {t('new_landing.domain.year', 'an')}
          </p>
          <small>{t('new_landing.domain.cart_note', 'Domaines à votre nom. Vous confirmerez chaque domaine dans votre compte, prix revérifié avant paiement.')}</small>
          <button
            type="button"
            className="da-domain-cart-cta"
            onClick={() => setDomainChoice({ domain: domainCart.map((x) => x.domain).join(','), mode: 'buy' })}
          >
            {t('new_landing.domain.cart_continue', 'Continuer avec mon panier')}
          </button>
        </div>
      )}
    </form>
  );

  const site = (
    <section className="da-section" id="site-gratuit">
      <p className="da-eyebrow">{t('new_landing.site.eyebrow', 'Votre site gratuit')}</p>
      {page === 'site'
        ? <h1>{t('new_landing.site.title', 'Choisissez votre métier. Voyez vos modèles.')}</h1>
        : <h2>{t('new_landing.site.title', 'Choisissez votre métier. Voyez vos modèles.')}</h2>}
      <p>{t('new_landing.site.subtitle', 'Obtenez gratuitement un site synchronisé avec votre stock réel pour recevoir des commandes en ligne.')}</p>
      <div className="da-chips">
        {Object.keys(MODELS).map(category => (
          <button key={category} type="button" className={category === type ? 'on' : ''} onClick={() => { setType(category); setOpenModel(null); }}>
            {t(`new_landing.categories.${category}`, category)}
          </button>
        ))}
      </div>
      <div className="da-models">
        {MODELS[type].map(([m, img], i) => (
          <article key={img}>
            <button type="button" className="da-model-open" onClick={() => setOpenModel(i)} aria-label={t('new_landing.site.open_model', 'Voir le modèle {{name}} en grand', { name: m })}>
              {modelImgs[img] ? (
                <img src={modelImgs[img]} alt={`${m} — ${type}`} loading="lazy" />
              ) : (
                <div className="da-model-skeleton" aria-hidden="true" />
              )}
              <h3>{m}</h3>
              <span>{t('new_landing.site.view_large', 'Voir en grand')}</span>
            </button>
          </article>
        ))}
      </div>
      {openModel !== null && (
        <div className="da-lightbox" role="dialog" aria-modal="true" aria-label={MODELS[type][openModel][0]} onClick={() => setOpenModel(null)}>
          <figure onClick={e => e.stopPropagation()}>
            <div key={`${type}-${openModel}`} ref={lightboxScrollRef} className="da-lightbox-scroll" tabIndex={0}>
              <img src={fullImgs[MODELS[type][openModel][1]] || modelImgs[MODELS[type][openModel][1]]} alt={`${MODELS[type][openModel][0]} — ${type}`} />
            </div>
            <figcaption><strong>{MODELS[type][openModel][0]}</strong><span>{t(`new_landing.categories.${type}`, type)} · {openModel + 1} / {MODELS[type].length}</span></figcaption>
            <button type="button" className="da-lightbox-close" onClick={() => setOpenModel(null)} aria-label={t('new_landing.common.close', 'Fermer')}>×</button>
            <button type="button" className="da-lightbox-prev" onClick={() => setOpenModel((openModel + MODELS[type].length - 1) % MODELS[type].length)} aria-label={t('new_landing.common.prev', 'Précédent')}>‹</button>
            <button type="button" className="da-lightbox-next" onClick={() => setOpenModel((openModel + 1) % MODELS[type].length)} aria-label={t('new_landing.common.next', 'Suivant')}>›</button>
          </figure>
        </div>
      )}
    </section>
  );

  const paymentsText = isSenegal
    ? t('new_landing.payments.sn', 'Wave et Orange Money sur vos propres comptes, si vous les avez configurés, et paiements carte Stripe. Livraison Denkma ou zones personnalisées avec suivi client par e-mail et WhatsApp.')
    : isEurope
      ? t('new_landing.payments.eu', 'Encaissez par carte avec votre compte Stripe, commission Stockman 0 %. Expédiez avec votre compte Boxtal ou vos propres zones de livraison : étiquettes, suivi client par e-mail et retours.')
      : t('new_landing.payments.intl', 'Encaissez par carte avec votre compte Stripe (0 % de commission Stockman) ou en paiement à la livraison. Configurez vos propres zones de livraison, tarifs et retrait boutique dans 234 pays.');

  const payments = (
    <section className="da-section da-dark">
      <h2>{t('new_landing.payments.title', 'Paiements intégrés. Livraison automatisée.')}</h2>
      <p>{paymentsText}</p>
      <div className="da-actions">
        <a className="da-btn da-btn-light" href={ENTERPRISE_SIGNUP_URL}>
          {t('new_landing.payments.cta', 'Commencer mon essai gratuit')}
        </a>
      </div>
    </section>
  );

  return (
    <div className="da">
      <SEO title={seo.title} description={seo.description} url={seo.url} />
      <SiteHeader />

      {page === 'home' && (
        <>
          <section className="da-hero">
            <div>
              <p className="da-eyebrow">{t('new_landing.hero.eyebrow', 'Gestion de commerce & restauration')}</p>
              <h1>{t('new_landing.hero.title', 'Maîtrisez votre commerce.')}</h1>
              <p>{t('new_landing.hero.subtitle', 'Stock, ventes, clients et dettes. Fonctionne sans internet. Le site de votre boutique est inclus, en plus.')}</p>
              <div className="da-actions">
                <a className="da-btn" href={ENTERPRISE_SIGNUP_URL}>
                  {t('new_landing.hero.cta_trial', 'Essai gratuit {{trial}}, sans carte', { trial: trialLabel })}
                </a>
                <a href={MOBILE_APP_URL}>{t('new_landing.hero.cta_app', 'Télécharger l’application')}</a>
                <Link to={LANDING_DEMO_PATH}>{t('new_landing.hero.cta_demo', 'Tester la démo')}</Link>
              </div>
              {domainBox}
            </div>
            <figure className="da-shot">
              <span className="crop crop-wide">
                <img src="/assets/screenshots/enterprise-executive-dashboard.png" alt={t('new_landing.hero.shot_alt', 'Tableau de bord Stockman sur le web')} />
              </span>
              <figcaption>{t('new_landing.hero.shot_caption', 'Le web app Stockman, en vrai.')}</figcaption>
            </figure>
          </section>

          <section className="da-three">
            <article>
              <h3>{t('new_landing.pillars.stock_title', 'Votre stock, maîtrisé')}</h3>
              <p>{t('new_landing.pillars.stock_desc', 'Alertes avant la rupture, inventaires simples et suivi des marges.')}</p>
            </article>
            <article>
              <h3>{t('new_landing.pillars.debts_title', 'Vos dettes, suivies')}</h3>
              <p>{t('new_landing.pillars.debts_desc', 'Chaque client, chaque montant suivi au centime près, relances WhatsApp et e-mail.')}</p>
            </article>
            <article>
              <h3>{t('new_landing.pillars.offline_title', 'Fonctionne sans internet')}</h3>
              <p>{t('new_landing.pillars.offline_desc', 'Vendez hors ligne, tout se synchronise ensuite automatiquement.')}</p>
            </article>
          </section>

          <section className="da-section">
            <p className="da-eyebrow">{t('new_landing.webapp.eyebrow', 'Le web app')}</p>
            <h2>{t('new_landing.webapp.title', 'Voyez Stockman en vrai.')}</h2>
            {(() => {
              const shots = [
                {
                  src: '/assets/screenshots/enterprise-pos-overview.png',
                  tab: t('new_landing.webapp.pos_caption', 'Vendre, vite et clair.'),
                  alt: t('new_landing.webapp.pos_alt', 'Écran de vente Stockman'),
                },
                {
                  src: '/assets/screenshots/enterprise-stock-overview.png',
                  tab: t('new_landing.webapp.stock_caption', 'Le stock, sous contrôle.'),
                  alt: t('new_landing.webapp.stock_alt', 'Écran de stock Stockman'),
                },
                {
                  src: '/assets/screenshots/enterprise-crm-overview.png',
                  tab: t('new_landing.webapp.crm_caption', 'Clients et dettes suivis.'),
                  alt: t('new_landing.webapp.crm_alt', 'Écran clients Stockman'),
                },
              ];
              const current = shots[activeShot] || shots[0];
              return (
                <div className="da-showcase">
                  <div className="da-chips" role="tablist" aria-label={t('new_landing.webapp.eyebrow', 'Le web app')}>
                    {shots.map((shot, idx) => (
                      <button
                        key={shot.src}
                        type="button"
                        role="tab"
                        aria-selected={activeShot === idx}
                        className={activeShot === idx ? 'on' : ''}
                        onClick={() => setActiveShot(idx)}
                      >
                        {shot.tab}
                      </button>
                    ))}
                  </div>
                  <figure className="da-showcase-frame">
                    <div className="da-showcase-bar" aria-hidden="true">
                      <span /><span /><span />
                      <em>app.stockman.pro</em>
                    </div>
                    <img src={current.src} alt={current.alt} loading="lazy" />
                  </figure>
                </div>
              );
            })()}
            <div className="da-actions">
              <a className="da-btn" href={ENTERPRISE_SIGNUP_URL}>{t('new_landing.webapp.cta_create', 'Créer ma boutique gratuitement')}</a>
              <Link to="/fonctionnalites">{t('new_landing.webapp.cta_features', 'Voir toutes les fonctionnalités')}</Link>
            </div>
          </section>

          {site}
          {payments}

          <section className="da-section" id="offres">
            <div className="da-offers-head">
              <h2>{t('new_landing.plans.title', 'Des offres claires')}</h2>
              <select
                className="da-region-select"
                value={REGION_OPTIONS.some((r) => r.code === normalizedCountry) ? normalizedCountry : 'US'}
                onChange={(e) => setCountryCode(e.target.value)}
                aria-label={t('new_landing.plans.region_aria', 'Pays et devise')}
              >
                {REGION_OPTIONS.map((r) => (
                  <option key={r.code} value={r.code}>{r.label}</option>
                ))}
              </select>
            </div>
            <div className="da-prices">
              {planCatalog.map((plan) => {
                const topPerks = plan.perks.slice(0, 5);
                const extraPerks = plan.perks.slice(5);
                return (
                  <article key={plan.id} className={plan.id === 'enterprise' ? 'da-price-featured' : ''}>
                    <h3>{plan.name}</h3>
                    <strong>{plan.price}</strong>
                    <span>{t('new_landing.plans.per_month', 'par mois')}</span>
                    <p>{plan.summary}</p>
                    <ul className="da-perks">
                      {topPerks.map((perk) => <li key={perk}>{perk}</li>)}
                    </ul>
                    {extraPerks.length > 0 && (
                      <details className="da-perks-more">
                        <summary>{t('new_landing.plans.see_more', '+ {{count}} autres avantages inclus', { count: extraPerks.length })}</summary>
                        <ul className="da-perks">
                          {extraPerks.map((perk) => <li key={perk}>{perk}</li>)}
                        </ul>
                      </details>
                    )}
                    {plan.external ? (
                      <a className="da-btn" href={plan.href}>{plan.cta}</a>
                    ) : (
                      <Link className="da-btn" to={plan.href}>{plan.cta}</Link>
                    )}
                  </article>
                );
              })}
            </div>
            <p>{t('new_landing.plans.footnote', 'Essai gratuit {{trial}}, sans carte bancaire. Commerce et restauration disponibles dès Starter sur mobile.', { trial: trialLabel })}</p>
          </section>

          <section className="da-section" id="faq">
            <p className="da-eyebrow">{t('new_landing.faq.eyebrow', 'Questions fréquentes')}</p>
            <h2>{t('new_landing.faq.title', 'Tout savoir en 30 secondes.')}</h2>
            <div className="da-faq">
              {faqItems.map(([q, a]) => (
                <details key={q}>
                  <summary>{q}</summary>
                  <p>{a}</p>
                </details>
              ))}
            </div>
          </section>
        </>
      )}

      {page === 'features' && (
        <section className="da-section">
          <p className="da-eyebrow">{t('new_landing.nav.features', 'Fonctionnalités')}</p>
          <h1>{t('new_landing.features_page.title', 'Tout ce que Stockman fait pour votre activité')}</h1>
          <div className="da-chips" role="tablist" aria-label={t('new_landing.nav.sectors', 'Métiers')}>
            <button
              type="button"
              role="tab"
              aria-selected={featureTab === 'retail'}
              className={featureTab === 'retail' ? 'on' : ''}
              onClick={() => setFeatureTab('retail')}
            >
              {t('new_landing.features_page.tab_retail', 'Boutiques & Commerces')}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={featureTab === 'restaurant'}
              className={featureTab === 'restaurant' ? 'on' : ''}
              onClick={() => setFeatureTab('restaurant')}
            >
              {t('new_landing.features_page.tab_restaurant', 'Restaurants, Fast-food, Boulangeries & Traiteurs')}
            </button>
          </div>

          {featureTab === 'retail' ? (
            <div className="da-grid">
              {[
                { title: t('new_landing.features_page.f1_t', 'Stock et produits'), desc: t('new_landing.features_page.f1_d', 'Variantes, codes-barres, seuils d’alerte, inventaires et calcul de marge.'), to: '/products' },
                { title: t('new_landing.features_page.f2_t', 'Caisse & Ventes (POS)'), desc: t('new_landing.features_page.f2_d', 'Encaissement rapide, fonctionne sans internet, tickets, remises et retours produits.'), to: '/pos' },
                { title: t('new_landing.features_page.f4_t', 'Clients, dettes et fidélité'), desc: t('new_landing.features_page.f4_d', 'Historique, crédits suivis et relances WhatsApp ou e-mail.'), to: '/clients' },
                { title: t('new_landing.features_page.f6_t', 'Comptabilité & Factures conformes'), desc: t('new_landing.features_page.f6_d', 'Clôtures de caisse, dépenses, factures numérotées et avoirs selon votre pays.'), to: '/accounting' },
                { title: t('new_landing.features_page.f5_t', 'Achats et fournisseurs'), desc: t('new_landing.features_page.f5_d', 'Bons de commande, réceptions et suivi fournisseurs adaptés à votre pays.'), to: '/suppliers' },
                { title: t('new_landing.features_page.retail_web_t', 'Site e-commerce gratuit & Campagnes'), desc: t('new_landing.features_page.retail_web_d', 'Boutique en ligne synchronisée avec votre stock réel, domaine et campagnes guidées.'), to: '/site-gratuit' },
                { title: t('new_landing.features_page.f9_t', 'Tableau de bord, Équipe & IA'), desc: t('new_landing.features_page.f9_d', 'Multi-boutiques, rôles et permissions, assistant IA intégré et connecteurs Claude / ChatGPT.'), to: '/dashboard' },
              ].map((item) => (
                <article key={item.title}>
                  <h3>{item.title}</h3>
                  <p>{item.desc}</p>
                  <Link to={item.to} style={{ display: 'inline-block', marginTop: 10 }}>
                    {t('new_landing.features_page.learn_more', 'Voir le détail →')}
                  </Link>
                </article>
              ))}
            </div>
          ) : (
            <div className="da-grid">
              {[
                { title: t('new_landing.features_page.r1_t', 'Plan de salle & Tables'), desc: t('new_landing.features_page.r1_d', 'Ouverture de table, couverts, statut « Addition demandée » et partage d’addition (parts égales, par plat ou montant libre).'), to: '/demo?type=restaurant' },
                { title: t('new_landing.features_page.r2_t', 'Écran Cuisine (KDS) & Stations'), desc: t('new_landing.features_page.r2_d', 'Tickets envoyés par station (Entrées, Plats, Grillade, Boissons), alertes de délai et bouton Rappel.'), to: '/demo?type=restaurant' },
                { title: t('new_landing.features_page.r3_t', 'Carte, Fiches techniques & Rupture 86'), desc: t('new_landing.features_page.r3_d', 'Déduction automatique des ingrédients, calcul du Food Cost % et blocage Rupture 86 en un clic.'), to: '/demo?type=restaurant' },
                { title: t('new_landing.features_page.r4_t', 'Comptoir, Sur place, À emporter & Livraison'), desc: t('new_landing.features_page.r4_d', 'Mode Salle, Comptoir ou Hybride, numéro d’appel, frais d’emballage et encaissement rapide hors ligne.'), to: '/demo?type=restaurant' },
                { title: t('new_landing.features_page.r5_t', 'Réservations & Ardoises clients'), desc: t('new_landing.features_page.r5_d', 'Carnet de réservations, suivi des habitués, ardoises et contact direct par téléphone ou WhatsApp.'), to: '/demo?type=restaurant' },
                { title: t('new_landing.features_page.r6_t', 'Clôture Z inaltérable & Food Cost'), desc: t('new_landing.features_page.r6_d', 'Ouverture de service, lecture X en direct, clôture Z chaînée, registre fiscal et charges dédiées restauration.'), to: '/accounting' },
                { title: t('new_landing.features_page.r7_t', 'Site menu & Commande en ligne'), desc: t('new_landing.features_page.r7_d', 'Modèles dédiés Restaurant, Fast-food, Boulangerie et Traiteur synchronisés avec votre carte.'), to: '/site-gratuit' },
              ].map((item) => (
                <article key={item.title}>
                  <h3>{item.title}</h3>
                  <p>{item.desc}</p>
                  <Link to={item.to} style={{ display: 'inline-block', marginTop: 10 }}>
                    {t('new_landing.features_page.learn_more', 'Voir le détail →')}
                  </Link>
                </article>
              ))}
            </div>
          )}
          {payments}
        </section>
      )}

      {page === 'site' && <>{site}{payments}</>}

      {page === 'domains' && (
        <section className="da-section">
          <h1>{t('new_landing.domains_page.title', 'Votre nom de domaine, à votre nom')}</h1>
          {domainBox}
          <div className="da-grid">
            <article><h3>{t('new_landing.domains_page.c1_t', 'Adresse incluse')}</h3><p>{t('new_landing.domains_page.c1_d', 'Votre boutique sur son adresse stockman.pro, gratuite, toujours active.')}</p></article>
            <article><h3>{t('new_landing.domains_page.c2_t', 'Acheter votre domaine')}</h3><p>{t('new_landing.domains_page.c2_d', 'Prix transparent affiché avant paiement, domaine enregistré à votre nom, branchement et HTTPS automatiques.')}</p></article>
            <article><h3>{t('new_landing.domains_page.c3_t', 'Domaine existant')}</h3><p>{t('new_landing.domains_page.c3_d', 'Connectez le domaine que vous possédez déjà, guidé pas à pas, automatiquement quand votre fournisseur le permet.')}</p></article>
          </div>
          <div className="da-actions"><a className="da-btn" href={ENTERPRISE_SIGNUP_URL}>{t('new_landing.domains_page.cta', 'Créer ma boutique et chercher mon domaine')}</a></div>
        </section>
      )}

      {page === 'not-found' && (
        <section className="da-section">
          <p className="da-eyebrow">{t('new_landing.not_found.eyebrow', 'Erreur 404')}</p>
          <h1>{t('new_landing.not_found.title', 'Cette page est introuvable.')}</h1>
          <p>{t('new_landing.not_found.desc', 'Le lien que vous avez suivi n’existe pas ou a été déplacé.')}</p>
          <div className="da-actions">
            <Link className="da-btn" to="/">{t('new_landing.not_found.home', 'Retour à l’accueil')}</Link>
            <Link to="/fonctionnalites">{t('new_landing.not_found.features', 'Voir les fonctionnalités')}</Link>
          </div>
        </section>
      )}

      <section className="da-section da-dark da-final">
        <h2>{t('new_landing.final.title', 'Prêt à maîtriser votre commerce ?')}</h2>
        <p>{t('new_landing.final.desc', 'Essai gratuit {{trial}}, sans carte bancaire. Site de votre boutique inclus.', { trial: trialLabel })}</p>
        <div className="da-actions">
          <a className="da-btn da-btn-light" href={ENTERPRISE_SIGNUP_URL}>{t('new_landing.nav.try', 'Essayer gratuitement')}</a>
          <Link to="/site-gratuit">{t('new_landing.final.models', 'Voir les modèles')}</Link>
          <Link to="/domaines">{t('new_landing.domain.cta', 'Chercher mon domaine')}</Link>
        </div>
      </section>

      <SiteFooter countryCode={normalizedCountry} onCountryChange={setCountryCode} />

      {domainChoice && (() => {
        const paramKey = domainChoice.mode === 'connect' ? 'connect_domain' : 'domain';
        const encoded = encodeURIComponent(domainChoice.domain);
        const appBase = ENTERPRISE_SIGNUP_URL.split('?')[0];
        const loginHref = `${appBase}?${paramKey}=${encoded}`;
        const signupHref = `${ENTERPRISE_SIGNUP_URL}&${paramKey}=${encoded}`;
        return (
          <div
            className="da-modal-backdrop"
            role="dialog"
            aria-modal="true"
            aria-labelledby="da-domain-modal-title"
            onClick={() => setDomainChoice(null)}
          >
            <div className="da-modal-card" onClick={(e) => e.stopPropagation()}>
              <button
                type="button"
                className="da-modal-close"
                aria-label={t('new_landing.close', 'Fermer')}
                onClick={() => setDomainChoice(null)}
              >
                ×
              </button>
              <div className="da-modal-domain">
                <span>
                  {domainChoice.mode === 'connect'
                    ? t('new_landing.domain.modal_connect_label', 'Domaine à connecter')
                    : t('new_landing.domain.modal_selected_label', 'Domaine choisi')}
                </span>
                <strong>{domainChoice.domain.split(',').join(', ')}</strong>
              </div>
              <h3 id="da-domain-modal-title">
                {t('new_landing.domain.modal_title', 'Avez-vous déjà un compte Stockman ?')}
              </h3>
              <p>
                {t(
                  'new_landing.domain.modal_desc',
                  'Choisissez comment continuer. Votre domaine sera conservé automatiquement après connexion ou inscription.'
                )}
              </p>
              <div className="da-modal-actions">
                <a className="da-modal-btn is-primary" href={loginHref}>
                  {t('new_landing.domain.modal_login', 'Oui, me connecter')}
                </a>
                <a className="da-modal-btn is-secondary" href={signupHref}>
                  {t('new_landing.domain.modal_signup', 'Non, créer ma boutique')}
                </a>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
