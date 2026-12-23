import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import SEO from './components/SEO';
import { detectBrowserCountryCode } from './utils/pricing';
import { APP_LOGIN_URL, ENTERPRISE_SIGNUP_URL, LANDING_DEMO_PATH, MOBILE_APP_URL } from './data/marketing';
import './NewLanding.css';

type Country = 'FR' | 'SN';
type LandingPageKind = 'home' | 'features' | 'site' | 'domains' | 'not-found';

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

const PRICES = {
  FR: [
    {
      name: 'Starter',
      price: '6,99 €',
      summary: '1 boutique, 1 utilisateur, caisse hors ligne et site gratuit inclus.',
      perks: ['Stock, caisse & dettes clients (hors ligne)', 'Site boutique gratuit + modèles basiques', 'Application mobile Android & iOS'],
      href: '/app',
      external: false,
      cta: 'Démarrer sur mobile',
    },
    {
      name: 'Pro',
      price: '9,99 €',
      summary: 'Pour travailler en équipe et suivre vos marges au quotidien.',
      perks: ['Multi-employés avec rôles et permissions', 'Site boutique gratuit + alertes stock', 'Comptabilité simplifiée, factures et relances'],
      href: '/app',
      external: false,
      cta: 'Essayer Pro sur mobile',
    },
    {
      name: 'Enterprise',
      price: '14,99 €',
      summary: 'Web app complet, multi-boutiques, IA et Studio de modèles premium.',
      perks: ['Accès complet Web App + multi-boutiques', 'Site personnalisable + modèles premium & IA', 'Mode Restaurant / Fast-food / Boulangerie complet'],
      href: ENTERPRISE_SIGNUP_URL,
      external: true,
      cta: 'Essayer Enterprise gratuitement',
    },
  ],
  SN: [
    {
      name: 'Starter',
      price: '2 500 FCFA',
      summary: '1 boutique, 1 utilisateur, caisse hors ligne et site gratuit inclus.',
      perks: ['Stock, caisse & dettes clients (hors ligne)', 'Site boutique gratuit + modèles basiques', 'Application mobile Android & iOS'],
      href: '/app',
      external: false,
      cta: 'Démarrer sur mobile',
    },
    {
      name: 'Pro',
      price: '4 900 FCFA',
      summary: 'Pour travailler en équipe et suivre vos marges au quotidien.',
      perks: ['Multi-employés avec rôles et permissions', 'Site boutique gratuit + alertes stock', 'Comptabilité simplifiée, factures et relances'],
      href: '/app',
      external: false,
      cta: 'Essayer Pro sur mobile',
    },
    {
      name: 'Enterprise',
      price: '9 900 FCFA',
      summary: 'Web app complet, multi-boutiques, IA et Studio de modèles premium.',
      perks: ['Accès complet Web App + multi-boutiques', 'Site personnalisable + modèles premium & IA', 'Mode Restaurant / Fast-food / Boulangerie complet'],
      href: ENTERPRISE_SIGNUP_URL,
      external: true,
      cta: 'Essayer Enterprise gratuitement',
    },
  ],
} as const;

const PAGE_SEO: Record<LandingPageKind, { title: string; description: string; url: string }> = {
  home: {
    title: 'Stockman - Maîtrisez votre commerce, stock, ventes et boutique',
    description: 'Stockman gère stock, ventes, clients et dettes, même hors ligne, avec site boutique gratuit inclus. Essai gratuit sans carte bancaire.',
    url: 'https://stockman.pro',
  },
  features: {
    title: 'Fonctionnalités Stockman - Stock, Caisse, Factures, Restaurant & IA',
    description: 'Découvrez toutes les fonctionnalités de Stockman : gestion de stock, caisse hors ligne, dettes clients, comptabilité, mode restaurant et boutique en ligne.',
    url: 'https://stockman.pro/fonctionnalites',
  },
  site: {
    title: 'Votre site e-commerce gratuit inclus - Modèles Stockman par métier',
    description: 'Explorez nos modèles de boutique en ligne par métier (épicerie, mode, pharmacie, restaurant, électronique, bambinerie) synchronisés avec votre stock.',
    url: 'https://stockman.pro/site-gratuit',
  },
  domains: {
    title: 'Votre nom de domaine à votre nom - Stockman',
    description: 'Adresse stockman.pro gratuite incluse, connexion de votre domaine existant et achat de domaine .com, .fr ou .sn avec branchement et HTTPS automatiques.',
    url: 'https://stockman.pro/domaines',
  },
  'not-found': {
    title: 'Page introuvable - Stockman',
    description: 'La page demandée est introuvable. Revenez à l’accueil de Stockman.',
    url: 'https://stockman.pro',
  },
};

const FAQ_ITEMS = [
  ['Est-ce que Stockman fonctionne vraiment sans connexion ?', 'Oui. Vous pouvez encaisser, gérer votre stock et enregistrer vos ventes hors ligne sur mobile ; tout se synchronise automatiquement dès que le réseau revient.'],
  ['Le site de ma boutique est-il vraiment inclus ?', 'Oui. Chaque boutique dispose gratuitement de son adresse nom.stockman.pro synchronisée en temps réel avec son stock réel.'],
  ['Puis-je utiliser mon propre nom de domaine ?', 'Oui. Vous pouvez brancher un domaine que vous possédez déjà (avec guide pas à pas) et bientôt acheter directement votre .com, .fr ou .sn à votre nom.'],
  ['Faut-il une carte bancaire pour l’essai gratuit ?', 'Non. Vous testez librement sans carte bancaire et vous choisissez votre formule uniquement si Stockman vous convient.'],
] as const;

export default function NewLanding({ page = 'home' }: { page?: LandingPageKind }) {
  const [country, setCountry] = useState<Country>(() => detectBrowserCountryCode() === 'SN' ? 'SN' : 'FR');
  const [domain, setDomain] = useState('');
  const [searched, setSearched] = useState('');
  const [type, setType] = useState('Épicerie');
  const [modelImgs, setModelImgs] = useState<Record<string, string>>({});
  const [openModel, setOpenModel] = useState<number | null>(null);
  const [fullImgs, setFullImgs] = useState<Record<string, string>>({});
  const [menuOpen, setMenuOpen] = useState(false);
  const lightboxScrollRef = useRef<HTMLDivElement>(null);
  const [trialMonths, setTrialMonths] = useState<number>(1);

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
    if (openModel !== null && lightboxScrollRef.current) {
      lightboxScrollRef.current.scrollTop = 0;
      lightboxScrollRef.current.scrollLeft = 0;
    }
  }, [openModel, type, fullImgs]);

  const slug = useMemo(() => {
    const cleaned = searched
      .trim()
      .toLowerCase()
      .replace(/^https?:\/\//, '')
      .replace(/^www\./, '')
      .replace(/\.(com\.sn|stockman\.pro|com|fr|sn|net|org|shop|store|pro)$/i, '');
    return cleaned
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
  }, [searched]);

  const fr = country === 'FR';
  const trialLabel = trialMonths === 1 ? '1 mois' : `${trialMonths} mois`;
  const seo = PAGE_SEO[page] || PAGE_SEO.home;
  const search = (e: React.FormEvent) => { e.preventDefault(); setSearched(domain); };

  const domainBox = (
    <form className="da-domain" onSubmit={search}>
      <label htmlFor="da-domain-input">Votre boutique mérite son adresse</label>
      <div>
        <input
          id="da-domain-input"
          value={domain}
          onChange={e => setDomain(e.target.value)}
          placeholder="Ex. maboutique ou maboutique.fr"
          aria-label="Votre nom de domaine ici"
        />
        <button type="submit">Chercher mon domaine</button>
      </div>
      {slug && (
        <p>
          <strong>{slug}.stockman.pro</strong> est inclus gratuitement avec votre boutique.{' '}
          <strong>{slug}.{fr ? 'fr' : 'sn'}</strong> et <strong>{slug}.com</strong> seront bientôt achetables ici, à votre nom, prix affiché avant paiement, branchement et HTTPS automatiques.
        </p>
      )}
    </form>
  );

  const site = (
    <section className="da-section" id="site-gratuit">
      <p className="da-eyebrow">Votre site gratuit</p>
      {page === 'site' ? <h1>Choisissez votre métier. Voyez vos modèles.</h1> : <h2>Choisissez votre métier. Voyez vos modèles.</h2>}
      <p>Obtenez gratuitement un site synchronisé avec votre stock réel pour recevoir des commandes en ligne.</p>
      <div className="da-chips">
        {Object.keys(MODELS).map(t => (
          <button key={t} type="button" className={t === type ? 'on' : ''} onClick={() => { setType(t); setOpenModel(null); }}>
            {t}
          </button>
        ))}
      </div>
      <div className="da-models">
        {MODELS[type].map(([m, img], i) => (
          <article key={img}>
            <button type="button" className="da-model-open" onClick={() => setOpenModel(i)} aria-label={`Voir le modèle ${m} en grand`}>
              {modelImgs[img] ? (
                <img src={modelImgs[img]} alt={`Modèle ${m} pour ${type}`} loading="lazy" />
              ) : (
                <div className="da-model-skeleton" aria-hidden="true" />
              )}
              <h3>{m}</h3>
              <span>Voir en grand</span>
            </button>
          </article>
        ))}
      </div>
      {openModel !== null && (
        <div className="da-lightbox" role="dialog" aria-modal="true" aria-label={`Modèle ${MODELS[type][openModel][0]}`} onClick={() => setOpenModel(null)}>
          <figure onClick={e => e.stopPropagation()}>
            <div key={`${type}-${openModel}`} ref={lightboxScrollRef} className="da-lightbox-scroll" tabIndex={0} aria-label={`Page complète du modèle ${MODELS[type][openModel][0]}, faites défiler`}>
              <img src={fullImgs[MODELS[type][openModel][1]] || modelImgs[MODELS[type][openModel][1]]} alt={`Page complète du modèle ${MODELS[type][openModel][0]} pour ${type}`} />
            </div>
            <figcaption><strong>{MODELS[type][openModel][0]}</strong><span>{type} · {openModel + 1} sur {MODELS[type].length}</span></figcaption>
            <button type="button" className="da-lightbox-close" onClick={() => setOpenModel(null)} aria-label="Fermer">×</button>
            <button type="button" className="da-lightbox-prev" onClick={() => setOpenModel((openModel + MODELS[type].length - 1) % MODELS[type].length)} aria-label="Modèle précédent">‹</button>
            <button type="button" className="da-lightbox-next" onClick={() => setOpenModel((openModel + 1) % MODELS[type].length)} aria-label="Modèle suivant">›</button>
          </figure>
        </div>
      )}
    </section>
  );

  const payments = fr ? (
    <section className="da-section da-dark">
      <h2>Paiements intégrés. Livraison automatisée.</h2>
      <p>Encaissez par carte avec votre compte Stripe, commission Stockman 0 %. Expédiez avec votre compte Boxtal : étiquettes, suivi client par e-mail et retours, selon votre pays et votre offre.</p>
      <div className="da-actions"><a className="da-btn da-btn-light" href={ENTERPRISE_SIGNUP_URL}>Commencer mon essai gratuit</a></div>
    </section>
  ) : (
    <section className="da-section da-dark">
      <h2>Paiements intégrés. Livraison automatisée.</h2>
      <p>Wave et Orange Money sur vos propres comptes, si vous les avez configurés. Livraison Denkma avec suivi client par e-mail et WhatsApp, selon votre pays et votre offre.</p>
      <div className="da-actions"><a className="da-btn da-btn-light" href={ENTERPRISE_SIGNUP_URL}>Commencer mon essai gratuit</a></div>
    </section>
  );

  return (
    <div className="da">
      <SEO title={seo.title} description={seo.description} url={seo.url} />
      <header className="da-nav">
        <Link to="/" className="da-logo" onClick={() => setMenuOpen(false)}>
          <img src="/assets/screenshots/stockman_official_mascot_logo_1771205543077.png" alt="Logo mascotte carton Stockman" />
          Stockman
        </Link>
        <button
          type="button"
          className="da-burger"
          aria-expanded={menuOpen}
          aria-label="Ouvrir le menu"
          onClick={() => setMenuOpen((prev) => !prev)}
        >
          {menuOpen ? '✕' : '☰'}
        </button>
        <nav className={menuOpen ? 'open' : ''}>
          <Link to="/fonctionnalites" onClick={() => setMenuOpen(false)}>Fonctionnalités</Link>
          <Link to="/site-gratuit" onClick={() => setMenuOpen(false)}>Votre site gratuit</Link>
          <Link to="/domaines" onClick={() => setMenuOpen(false)}>Domaines</Link>
          <Link to="/business-types" onClick={() => setMenuOpen(false)}>Métiers</Link>
          <Link to={LANDING_DEMO_PATH} onClick={() => setMenuOpen(false)}>Démo</Link>
          <Link to="/help" onClick={() => setMenuOpen(false)}>Aide</Link>
        </nav>
        <div className={`da-nav-actions ${menuOpen ? 'open' : ''}`}>
          <a className="da-login-link" href={APP_LOGIN_URL}>Se connecter</a>
          <a className="da-btn" href={ENTERPRISE_SIGNUP_URL}>Essayer gratuitement</a>
        </div>
      </header>

      {page === 'home' && (
        <>
          <section className="da-hero">
            <div>
              <p className="da-eyebrow">Gestion de commerce &amp; restauration</p>
              <h1>Maîtrisez votre commerce.</h1>
              <p>Stock, ventes, clients et dettes, même sans connexion. Le site de votre boutique est inclus, en plus.</p>
              <div className="da-actions">
                <a className="da-btn" href={ENTERPRISE_SIGNUP_URL}>Essai gratuit {trialLabel}, sans carte</a>
                <a href={MOBILE_APP_URL}>Télécharger l’application</a>
                <Link to={LANDING_DEMO_PATH}>Tester la démo</Link>
              </div>
              {domainBox}
            </div>
            <figure className="da-shot">
              <span className="crop crop-wide">
                <img src="/assets/screenshots/enterprise-executive-dashboard.png" alt="Capture réelle du tableau de bord Stockman sur le web" />
              </span>
              <figcaption>Le web app Stockman, en vrai.</figcaption>
            </figure>
          </section>

          <section className="da-three">
            <article><h3>Votre stock, maîtrisé</h3><p>Alertes avant la rupture, inventaires simples et suivi des marges.</p></article>
            <article><h3>Vos dettes, suivies</h3><p>Chaque client, chaque {fr ? 'euro' : 'franc'}, relances WhatsApp et e-mail.</p></article>
            <article><h3>Même sans connexion</h3><p>Vendez hors ligne, tout se synchronise ensuite automatiquement.</p></article>
          </section>

          <section className="da-section">
            <p className="da-eyebrow">Le web app</p>
            <h2>Voyez Stockman en vrai.</h2>
            <div className="da-shots">
              <figure><span className="crop crop-pos"><img src="/assets/screenshots/enterprise-pos-overview.png" alt="Capture réelle de l’écran de vente Stockman sur le web" loading="lazy" /></span><figcaption>Vendre, vite et clair.</figcaption></figure>
              <figure><span className="crop crop-wide"><img src="/assets/screenshots/enterprise-stock-overview.png" alt="Capture réelle de l’écran de stock Stockman sur le web" loading="lazy" /></span><figcaption>Le stock, sous contrôle.</figcaption></figure>
              <figure><span className="crop crop-clients"><img src="/assets/screenshots/enterprise-crm-overview.png" alt="Capture réelle de l’écran clients Stockman sur le web" loading="lazy" /></span><figcaption>Clients et dettes suivis.</figcaption></figure>
            </div>
            <div className="da-actions">
              <a className="da-btn" href={ENTERPRISE_SIGNUP_URL}>Créer ma boutique gratuitement</a>
              <Link to="/fonctionnalites">Voir toutes les fonctionnalités</Link>
            </div>
          </section>

          {site}
          {payments}

          <section className="da-section" id="offres">
            <h2>Des offres claires</h2>
            <div className="da-prices">
              {PRICES[country].map((plan) => (
                <article key={plan.name} className={plan.name === 'Enterprise' ? 'da-price-featured' : ''}>
                  <h3>{plan.name}</h3>
                  <strong>{plan.price}</strong>
                  <span>par mois</span>
                  <p>{plan.summary}</p>
                  <ul className="da-perks">
                    {plan.perks.map((perk) => <li key={perk}>{perk}</li>)}
                  </ul>
                  {plan.external ? (
                    <a className="da-btn" href={plan.href}>{plan.cta}</a>
                  ) : (
                    <Link className="da-btn" to={plan.href}>{plan.cta}</Link>
                  )}
                </article>
              ))}
            </div>
            <p>Essai gratuit {trialLabel}, sans carte bancaire.</p>
          </section>

          <section className="da-section" id="faq">
            <p className="da-eyebrow">Questions fréquentes</p>
            <h2>Tout savoir en 30 secondes.</h2>
            <div className="da-faq">
              {FAQ_ITEMS.map(([q, a]) => (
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
          <h1>Tout ce que Stockman fait pour votre commerce</h1>
          <div className="da-grid">
            {[
              ['Stock et produits', 'Variantes, seuils d’alerte, inventaires et calcul de marge.'],
              ['Vente', 'Encaissement rapide, tickets, remises et retours produits.'],
              ['Restaurant & Fast-food', 'Tables, écran cuisine KDS, fiches techniques et service comptoir.'],
              ['Clients et dettes', 'Historique, relances WhatsApp et e-mail adaptées à votre métier.'],
              ['Achats et fournisseurs', fr ? 'Commandes et réceptions suivies.' : 'Approvisionnement et fournisseurs au Sénégal.'],
              ['Comptabilité simplifiée', 'Vos chiffres et clôtures de caisse prêts chaque soir.'],
              ['Factures conformes', 'Réglées selon votre pays, numérotées dans l’ordre avec avoirs.'],
              ['Hors ligne complet', 'Le commerce continue sans connexion.'],
              ['Intelligence artificielle', 'Assistant intégré et connexions Claude ou ChatGPT, selon votre offre.'],
              ['Campagnes guidées', 'Facebook, Instagram, WhatsApp, Google et YouTube, chacun à sa place.'],
            ].map(([t, d]) => <article key={t}><h3>{t}</h3><p>{d}</p></article>)}
          </div>
          {payments}
        </section>
      )}

      {page === 'site' && <>{site}{payments}</>}

      {page === 'domains' && (
        <section className="da-section">
          <h1>Votre nom de domaine, à votre nom</h1>
          {domainBox}
          <div className="da-grid">
            <article><h3>Adresse incluse</h3><p>Votre boutique sur son adresse stockman.pro, gratuite, toujours active.</p></article>
            <article><h3>Acheter votre domaine</h3><p>Bientôt achetable ici, prix transparent affiché avant paiement, domaine enregistré à votre nom, branchement et HTTPS automatiques.</p></article>
            <article><h3>Domaine existant</h3><p>Connectez le domaine que vous possédez déjà, guidé pas à pas, automatiquement quand votre fournisseur le permet.</p></article>
          </div>
          <div className="da-actions"><a className="da-btn" href={ENTERPRISE_SIGNUP_URL}>Créer ma boutique et chercher mon domaine</a></div>
        </section>
      )}

      {page === 'not-found' && (
        <section className="da-section">
          <p className="da-eyebrow">Erreur 404</p>
          <h1>Cette page est introuvable.</h1>
          <p>Le lien que vous avez suivi n’existe pas ou a été déplacé.</p>
          <div className="da-actions">
            <Link className="da-btn" to="/">Retour à l’accueil</Link>
            <Link to="/fonctionnalites">Voir les fonctionnalités</Link>
          </div>
        </section>
      )}

      <section className="da-section da-dark da-final">
        <h2>Prêt à maîtriser votre commerce ?</h2>
        <p>Essai gratuit {trialLabel}, sans carte bancaire. Site de votre boutique inclus.</p>
        <div className="da-actions">
          <a className="da-btn da-btn-light" href={ENTERPRISE_SIGNUP_URL}>Essayer gratuitement</a>
          <Link to="/site-gratuit">Voir les modèles</Link>
          <Link to="/domaines">Chercher mon domaine</Link>
        </div>
      </section>

      <footer className="da-footer">
        <img src="/assets/screenshots/stockman_official_mascot_logo_1771205543077.png" alt="Logo mascotte carton Stockman" />
        <p>Stockman, entreprise basée en France.</p>
        <button type="button" onClick={() => setCountry(fr ? 'SN' : 'FR')}>
          {fr ? 'Voir la version Sénégal' : 'Voir la version France'}
        </button>
        <nav>
          <Link to="/about">À propos</Link>
          <Link to="/blog">Blog</Link>
          <Link to={LANDING_DEMO_PATH}>Démo</Link>
          <Link to="/privacy">Confidentialité</Link>
          <Link to="/terms">Conditions</Link>
          <Link to="/help">Aide</Link>
        </nav>
      </footer>
    </div>
  );
}
