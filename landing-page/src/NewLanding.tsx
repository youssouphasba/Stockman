import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import SEO from './components/SEO';
import { detectBrowserCountryCode } from './utils/pricing';
import { APP_WEB_URL, ENTERPRISE_SIGNUP_URL, MOBILE_APP_URL } from './data/marketing';
import './NewLanding.css';

type Country = 'FR' | 'SN';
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
  FR: [['Starter', '6,99 €'], ['Pro', '9,99 €'], ['Enterprise', '14,99 €']],
  SN: [['Starter', '2 500 FCFA'], ['Pro', '4 900 FCFA'], ['Enterprise', '9 900 FCFA']],
} as const;

export default function NewLanding({ page = 'home' }: { page?: string }) {
  const [country, setCountry] = useState<Country>(() => detectBrowserCountryCode() === 'SN' ? 'SN' : 'FR');
  const [domain, setDomain] = useState('');
  const [searched, setSearched] = useState('');
  const [type, setType] = useState('Épicerie');
  const [modelImgs, setModelImgs] = useState<Record<string, string>>({});
  const [openModel, setOpenModel] = useState<number | null>(null);
  const [fullImgs, setFullImgs] = useState<Record<string, string>>({});
  const [domainResults, setDomainResults] = useState<any[]>([]);
  const [domainState, setDomainState] = useState<'idle' | 'loading' | 'closed' | 'error' | 'done'>('idle');
  const [cart, setCart] = useState<any[]>([]);
  useEffect(() => {
    if (openModel === null) return;
    const slug = type.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-');
    import(`./modeles-full/${slug}.json`).then(m => setFullImgs(m.default)).catch(() => setFullImgs({}));
  }, [openModel, type]);
  useEffect(() => { const slug = type.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-'); import(`./modeles/${slug}.json`).then(m => setModelImgs(m.default)).catch(() => setModelImgs({})); }, [type]);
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
  const slug = useMemo(() => searched.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''), [searched]);
  const fr = country === 'FR';
  const eur = (v: number) => new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' }).format(v);
  const search = async (e: React.FormEvent) => {
    e.preventDefault(); setSearched(domain); setDomainState('loading'); setDomainResults([]);
    try {
      const res = await fetch(`${APP_WEB_URL}/api/public/domains/search`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: domain, country }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || 'Recherche impossible');
      setDomainResults(data.results || []);
      setDomainState(data.enabled ? 'done' : 'closed');
    } catch { setDomainState('error'); }
  };
  const buyUrl = (d: string) => `${APP_WEB_URL}/?signup=true&domain_purchase=${encodeURIComponent(d)}`;
  const toggleCart = (r: any) => setCart(c => c.some(x => x.domain === r.domain) ? c.filter(x => x.domain !== r.domain) : [...c, r]);
  const domainBox = (
    <form className="da-domain" onSubmit={search}>
      <label>Votre boutique mérite son adresse</label>
      <div><input value={domain} onChange={e => setDomain(e.target.value)} placeholder="Votre nom de domaine ici" aria-label="Votre nom de domaine ici" /><button disabled={domainState === 'loading'}>{domainState === 'loading' ? 'Recherche...' : 'Chercher mon domaine'}</button></div>
      {slug && <p><strong>{slug}.stockman.pro</strong> est inclus avec votre boutique.</p>}
      {domainState === 'closed' && <p>{slug}.{fr ? 'fr' : 'sn'} et {slug}.com seront bientôt achetables ici, à votre nom, prix affiché avant paiement. Branchement automatique.</p>}
      {domainState === 'error' && <p>La recherche ne répond pas pour le moment. Réessayez dans quelques minutes.</p>}
      {domainResults.length > 0 && <div className="da-domain-results">{domainResults.map(r => (
        <article key={r.domain}><strong>{r.domain}</strong>
          {r.available && r.quote ? <><span>Coût registrar {eur(r.quote.registrar_cost)} + frais de service {eur(r.quote.service_fee)} = <b>{eur(r.quote.total)} / an</b>{r.quote.renewal_total != null ? `, renouvellement ${eur(r.quote.renewal_total)} / an` : ''}</span>
          <button type="button" className="da-domain-buy" onClick={() => toggleCart(r)}>{cart.some(x => x.domain === r.domain) ? 'Retirer du panier' : 'Ajouter au panier'}</button>
          <small>Créez votre compte ou connectez-vous, puis payez : le domaine est enregistré à votre nom et branché à votre boutique.</small></>
          : <span>Déjà pris</span>}
        </article>))}</div>}
      {cart.length > 0 && <div className="da-domain-cart"><strong>Votre panier : {cart.map(x => x.domain).join(', ')}</strong>
        <span>Total première année : <b>{eur(cart.reduce((sum, x) => sum + (x.quote?.total || 0), 0))}</b>, renouvellement {eur(cart.reduce((sum, x) => sum + (x.quote?.renewal_total || x.quote?.total || 0), 0))} / an</span>
        <a className="da-domain-buy" href={buyUrl(cart.map(x => x.domain).join(','))}>Créer mon compte et payer</a>
        <small>Déjà client ? <a href={`${APP_WEB_URL}/?domain_purchase=${encodeURIComponent(cart.map(x => x.domain).join(','))}`}>Connectez-vous pour payer</a>. Domaines à votre nom, branchement automatique à votre boutique.</small></div>}
    </form>
  );
  const site = (
    <section className="da-section" id="site-gratuit">
      <p className="da-eyebrow">Votre site gratuit</p><h2>Choisissez votre métier. Voyez vos modèles.</h2>
      <p>Obtenez gratuitement un site pour recevoir des commandes en ligne.</p>
      <div className="da-chips">{Object.keys(MODELS).map(t => <button key={t} className={t === type ? 'on' : ''} onClick={() => { setType(t); setOpenModel(null); }}>{t}</button>)}</div>
      <div className="da-models">{MODELS[type].map(([m, img], i) => <article key={img}><button type="button" className="da-model-open" onClick={() => setOpenModel(i)} aria-label={`Voir le modèle ${m} en grand`}><img src={modelImgs[img]} alt={`Modèle ${m} pour ${type}`} loading="lazy" /><h3>{m}</h3><span>Voir en grand</span></button></article>)}</div>
      {openModel !== null && (
        <div className="da-lightbox" role="dialog" aria-modal="true" aria-label={`Modèle ${MODELS[type][openModel][0]}`} onClick={() => setOpenModel(null)}>
          <figure onClick={e => e.stopPropagation()}>
            <div className="da-lightbox-scroll" tabIndex={0} aria-label={`Page complète du modèle ${MODELS[type][openModel][0]}, faites défiler`}>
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
    <section className="da-section da-dark"><h2>Paiements intégrés. Livraison automatisée.</h2>
      <p>Encaissez par carte avec votre compte Stripe, commission Stockman 0 %. Expédiez avec votre compte Boxtal : étiquettes, suivi client par e-mail et retours, selon votre pays et votre offre.</p><div className="da-actions"><a className="da-btn da-btn-light" href={ENTERPRISE_SIGNUP_URL}>Commencer mon essai gratuit</a></div></section>
  ) : (
    <section className="da-section da-dark"><h2>Paiements intégrés. Livraison automatisée.</h2>
      <p>Wave et Orange Money sur vos propres comptes, si vous les avez configurés. Livraison Denkma avec suivi client par e-mail et WhatsApp, selon votre pays et votre offre.</p><div className="da-actions"><a className="da-btn da-btn-light" href={ENTERPRISE_SIGNUP_URL}>Commencer mon essai gratuit</a></div></section>
  );
  return <div className="da">
    <SEO title="Stockman - Maîtrisez votre commerce, stock, ventes et boutique" description="Stockman gère stock, ventes, clients et dettes, même hors ligne, avec site boutique gratuit inclus. Essai gratuit 1 mois sans carte." url="https://stockman.pro" />
    <header className="da-nav"><Link to="/" className="da-logo"><img src="/assets/screenshots/stockman_official_mascot_logo_1771205543077.png" alt="Logo mascotte carton Stockman" />Stockman</Link>
      <nav><Link to="/fonctionnalites">Fonctionnalités</Link><Link to="/site-gratuit">Votre site gratuit</Link><Link to="/domaines">Domaines</Link><Link to="/business-types">Métiers</Link><Link to="/help">Aide</Link></nav>
      <a className="da-btn" href={ENTERPRISE_SIGNUP_URL}>Essayer gratuitement</a></header>

    {page === 'home' && <>
      <section className="da-hero"><div><p className="da-eyebrow">Gestion de commerce</p>
        <h1>Maîtrisez votre commerce.</h1>
        <p>Stock, ventes, clients et dettes, même sans connexion. Le site de votre boutique est inclus, en plus.</p>
        <div className="da-actions"><a className="da-btn" href={ENTERPRISE_SIGNUP_URL}>Essai gratuit 1 mois, sans carte</a><a href={MOBILE_APP_URL}>Télécharger l’application</a></div>
        {domainBox}</div>
        <figure className="da-shot"><span className="crop crop-wide"><img src="/assets/screenshots/enterprise-executive-dashboard.png" alt="Capture réelle du tableau de bord Stockman sur le web" /></span><figcaption>Le web app Stockman, en vrai.</figcaption></figure></section>
      <section className="da-three">
        <article><h3>Votre stock, maîtrisé</h3><p>Alertes avant la rupture, inventaires simples.</p></article>
        <article><h3>Vos dettes, suivies</h3><p>Chaque client, chaque franc, relances WhatsApp et e-mail.</p></article>
        <article><h3>Même sans connexion</h3><p>Vendez hors ligne, tout se synchronise ensuite.</p></article>
      </section>
      <section className="da-section"><p className="da-eyebrow">Le web app</p><h2>Voyez Stockman en vrai.</h2>
        <div className="da-shots">
          <figure><span className="crop crop-pos"><img src="/assets/screenshots/enterprise-pos-overview.png" alt="Capture réelle de l’écran de vente Stockman sur le web" loading="lazy" /></span><figcaption>Vendre, vite et clair.</figcaption></figure>
          <figure><span className="crop crop-wide"><img src="/assets/screenshots/enterprise-stock-overview.png" alt="Capture réelle de l’écran de stock Stockman sur le web" loading="lazy" /></span><figcaption>Le stock, sous contrôle.</figcaption></figure>
          <figure><span className="crop crop-clients"><img src="/assets/screenshots/enterprise-crm-overview.png" alt="Capture réelle de l’écran clients Stockman sur le web" loading="lazy" /></span><figcaption>Clients et dettes suivis.</figcaption></figure>
        </div>
        <div className="da-actions"><a className="da-btn" href={ENTERPRISE_SIGNUP_URL}>Créer ma boutique gratuitement</a><Link to="/fonctionnalites">Voir toutes les fonctionnalités</Link></div>
      </section>
      {site}{payments}
      <section className="da-section"><h2>Des offres claires</h2><div className="da-prices">
        {PRICES[country].map(([n, p]) => <article key={n}><h3>{n}</h3><strong>{p}</strong><span>par mois</span><p>{n === 'Enterprise' ? 'Site internet personnalisable et modèles premium inclus.' : 'Site internet inclus, modèles basiques.'}</p><a className="da-btn" href={ENTERPRISE_SIGNUP_URL}>Essayer {n} gratuitement</a></article>)}
      </div><p>Essai gratuit 1 mois, sans carte bancaire.</p></section>
    </>}

    {page === 'features' && <section className="da-section"><h1>Tout ce que Stockman fait pour votre commerce</h1>
      <div className="da-grid">
        {[['Stock et produits', 'Variantes, seuils d’alerte, inventaires.'], ['Vente', 'Encaissement rapide, tickets, remises.'], ['Clients et dettes', 'Historique, relances WhatsApp et e-mail adaptées à votre métier.'], ['Achats et fournisseurs', fr ? 'Commandes et réceptions suivies.' : 'Approvisionnement et fournisseurs au Sénégal.'], ['Comptabilité simplifiée', 'Vos chiffres prêts chaque soir.'], ['Factures conformes', 'Réglées selon votre pays, numérotées dans l’ordre.'], ['Hors ligne complet', 'Le commerce continue sans connexion.'], ['Accompagnement', 'Un réseau d’experts vous accompagne à grandir.'], ['Intelligence artificielle', 'Assistant intégré et connexions Claude ou ChatGPT, selon votre offre.'], ['Campagnes guidées', 'Facebook, Instagram, WhatsApp, Google et YouTube, chacun à sa place.']].map(([t, d]) => <article key={t}><h3>{t}</h3><p>{d}</p></article>)}
      </div>{payments}</section>}
    {page === 'site' && <>{site}{payments}</>}
    {page === 'domains' && <section className="da-section"><h1>Votre nom de domaine, à votre nom</h1>{domainBox}
      <div className="da-grid"><article><h3>Adresse incluse</h3><p>Votre boutique sur son adresse stockman.pro, gratuite, toujours active.</p></article>
      <article><h3>Acheter votre domaine</h3><p>Achetable ici, prix transparent affiché avant paiement, domaine enregistré à votre nom, branchement et HTTPS automatiques.</p></article>
      <article><h3>Domaine existant</h3><p>Connectez le domaine que vous possédez déjà, guidé pas à pas, automatiquement quand votre fournisseur le permet.</p></article></div><div className="da-actions"><a className="da-btn" href={ENTERPRISE_SIGNUP_URL}>Créer ma boutique et chercher mon domaine</a></div></section>}

    <section className="da-section da-dark da-final"><h2>Prêt à maîtriser votre commerce ?</h2><p>Essai gratuit 1 mois, sans carte bancaire. Site de votre boutique inclus.</p>
      <div className="da-actions"><a className="da-btn da-btn-light" href={ENTERPRISE_SIGNUP_URL}>Essayer gratuitement</a><Link to="/site-gratuit">Voir les modèles</Link><Link to="/domaines">Chercher mon domaine</Link></div></section>
    <footer className="da-footer"><img src="/assets/screenshots/stockman_official_mascot_logo_1771205543077.png" alt="Logo mascotte carton Stockman" /><p>Stockman, entreprise basée en France.</p>
      <button onClick={() => setCountry(fr ? 'SN' : 'FR')}>{fr ? 'Voir la version Sénégal' : 'Voir la version France'}</button>
      <nav><Link to="/about">À propos</Link><Link to="/privacy">Confidentialité</Link><Link to="/terms">Conditions</Link><Link to="/help">Aide</Link></nav></footer>
  </div>;
}
