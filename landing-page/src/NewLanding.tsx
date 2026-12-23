import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import SEO from './components/SEO';
import { detectBrowserCountryCode } from './utils/pricing';
import { ENTERPRISE_SIGNUP_URL, MOBILE_APP_URL } from './data/marketing';
import './NewLanding.css';

type Country = 'FR' | 'SN';
const MODELS: Record<string, string[]> = {
  'Épicerie': ['Halle Verte', 'Marché Soleil', 'Fine', 'Quartier', 'Panier'],
  'Pharmacie': ['Officine Claire', 'Para Essentielle', 'Bien-Être', 'Santé du Quotidien', 'Comptoir Para'],
  'Mode': ['Podium', 'Rue', 'Minimal', 'Héritage', 'Capsule'],
  'Bambinerie': ['Naissance', 'Cocon', 'Éveil', 'Liste Naissance', 'Petit Marché'],
  'Beauté': ['Maison de Beauté', 'Savon et Karité', 'Routine', 'Galerie Beauté', 'Marché Beauté'],
  'Électronique': ['Volta', 'Labo', 'Galerie', 'Marché Tech', 'Service Plus'],
  'Quincaillerie': ['Chantier', 'Matériaux', 'Maison et Travaux', 'Dépôt Pro', 'Atelier Maison'],
  'Pièces auto': ['Atelier Technique', 'Garage de Quartier', 'Catalogue Pro', 'Performance', 'Entretien Simple'],
  'Papeterie': ['Bureau Clair', 'Atelier d’Impression', 'Créative', 'Fournitures Pro', 'Rentrée et Listes'],
  'Artisanat': ['Atelier Signature', 'Bois et Mesure', 'Forge Brute', 'Cave et Fermentation', 'Fabrique Locale'],
  'Restaurant': ['Braise', 'Table Claire', 'Comptoir', 'Terrasse', 'Menu du Chef'],
  'Fast-food': ['Snack Express', 'Burger Nuit', 'Comptoir Midi', 'Menu Familial', 'Street Food'],
  'Boulangerie': ['Le Fournil', 'Vitrine Dorée', 'Pain du Matin', 'Pâtisserie Fine', 'Fournée Express'],
  'Traiteur': ['Banquet', 'Événement', 'Plateaux', 'Chef à Domicile', 'Devis et Menus'],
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
  const slug = useMemo(() => searched.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''), [searched]);
  const fr = country === 'FR';
  const search = (e: React.FormEvent) => { e.preventDefault(); setSearched(domain); };
  const domainBox = (
    <form className="da-domain" onSubmit={search}>
      <label>Votre boutique mérite son adresse</label>
      <div><input value={domain} onChange={e => setDomain(e.target.value)} placeholder="Votre nom de domaine ici" aria-label="Votre nom de domaine ici" /><button>Chercher mon domaine</button></div>
      {slug && <p><strong>{slug}.stockman.pro</strong> est inclus avec votre boutique. {slug}.{fr ? 'fr' : 'sn'} et {slug}.com : vérifiez la disponibilité et le prix dans l’application, puis achetez à votre nom. Branchement automatique.</p>}
    </form>
  );
  const site = (
    <section className="da-section" id="site-gratuit">
      <p className="da-eyebrow">Votre site gratuit</p><h2>Choisissez votre métier. Voyez vos modèles.</h2>
      <p>Site internet inclus, modèles basiques pour tous. 70 modèles premium, 5 par type de commerce, couleurs libres, ouverts aux offres Enterprise.</p>
      <div className="da-chips">{Object.keys(MODELS).map(t => <button key={t} className={t === type ? 'on' : ''} onClick={() => setType(t)}>{t}</button>)}</div>
      <div className="da-models">{MODELS[type].map(m => <article key={m}><span>{type}</span><h3>{m}</h3><p>Modèle premium, vos produits, vos couleurs.</p></article>)}</div>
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
    <SEO title="Stockman - Gérez votre commerce, stock, ventes et boutique" description="Stockman gère stock, ventes, clients et dettes, même hors ligne, avec site boutique gratuit inclus. Essai gratuit 1 mois sans carte." url="https://stockman.pro" />
    <header className="da-nav"><Link to="/" className="da-logo"><img src="/assets/screenshots/stockman_official_mascot_logo_1771205543077.png" alt="Logo mascotte carton Stockman" />Stockman</Link>
      <nav><Link to="/fonctionnalites">Fonctionnalités</Link><Link to="/site-gratuit">Votre site gratuit</Link><Link to="/domaines">Domaines</Link><Link to="/business-types">Métiers</Link><Link to="/help">Aide</Link></nav>
      <a className="da-btn" href={ENTERPRISE_SIGNUP_URL}>Essayer gratuitement</a></header>

    {page === 'home' && <>
      <section className="da-hero"><div><p className="da-eyebrow">Gestion de commerce</p>
        <h1>Votre commerce, clair chaque soir.</h1>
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
      <article><h3>Acheter votre domaine</h3><p>Prix transparent dans l’application, domaine enregistré à votre nom, branchement et HTTPS automatiques.</p></article>
      <article><h3>Domaine existant</h3><p>Connectez le domaine que vous possédez déjà, guidé pas à pas, automatiquement quand votre fournisseur le permet.</p></article></div><div className="da-actions"><a className="da-btn" href={ENTERPRISE_SIGNUP_URL}>Créer ma boutique et chercher mon domaine</a></div></section>}

    <section className="da-section da-dark da-final"><h2>Prêt à maîtriser votre commerce ?</h2><p>Essai gratuit 1 mois, sans carte bancaire. Site de votre boutique inclus.</p>
      <div className="da-actions"><a className="da-btn da-btn-light" href={ENTERPRISE_SIGNUP_URL}>Essayer gratuitement</a><Link to="/site-gratuit">Voir les modèles</Link><Link to="/domaines">Chercher mon domaine</Link></div></section>
    <footer className="da-footer"><img src="/assets/screenshots/stockman_official_mascot_logo_1771205543077.png" alt="Logo mascotte carton Stockman" /><p>Stockman, entreprise basée en France.</p>
      <button onClick={() => setCountry(fr ? 'SN' : 'FR')}>{fr ? 'Voir la version Sénégal' : 'Voir la version France'}</button>
      <nav><Link to="/about">À propos</Link><Link to="/privacy">Confidentialité</Link><Link to="/terms">Conditions</Link><Link to="/help">Aide</Link></nav></footer>
  </div>;
}
