// Prérendu SEO du site public stockman.pro.
//
// Le site est une SPA Vite : sans ce script, Vercel sert le même index.html
// (même titre, même description, canonical vers l'accueil) pour toutes les
// routes. Après `vite build`, ce script génère un HTML statique par page
// publique dans dist/<route>/index.html, avec titre, meta description,
// canonical vers la page elle-même, Open Graph, données structurées et le
// contenu réel de la page (textes français de public/locales/fr.json, les
// mêmes que ceux affichés par React) lisible sans JavaScript.
//
// React remplace ce contenu au montage (createRoot), donc l'expérience
// interactive ne change pas. Les routes privées (admin, invitation,
// suppression de compte) reçoivent un shell noindex, jamais indexable.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');
const fr = JSON.parse(readFileSync(join(root, 'public', 'locales', 'fr.json'), 'utf8'));
const template = readFileSync(join(dist, 'index.html'), 'utf8');

const SITE = 'https://stockman.pro';
const DEFAULT_IMAGE = `${SITE}/stockman_landing_hero.png`;

const esc = (value) =>
  String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

// Contenu HTML de confiance issu des locales (blog, mentions légales) :
// on retire les styles inline et tout script éventuel, comme le rendu React
// qui passe ce contenu par DOMPurify.
const cleanHtml = (html) =>
  String(html)
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/\sstyle='[^']*'/gi, '')
    .replace(/\sstyle="[^"]*"/gi, '');

const breadcrumb = (name, path) => ({
  '@type': 'BreadcrumbList',
  itemListElement: [
    { '@type': 'ListItem', position: 1, name: 'Accueil', item: `${SITE}/` },
    { '@type': 'ListItem', position: 2, name, item: `${SITE}${path}` },
  ],
});

const webPage = (name, path, description, type = 'WebPage') => ({
  '@context': 'https://schema.org',
  '@graph': [
    { '@type': type, name, url: `${SITE}${path}`, description, inLanguage: 'fr',
      isPartOf: { '@type': 'WebSite', name: 'Stockman Pro', url: `${SITE}/` } },
    breadcrumb(name, path),
  ],
});

const faqPage = (pairs, path) => ({
  '@context': 'https://schema.org',
  '@graph': [
    { '@type': 'FAQPage', url: `${SITE}${path}`, inLanguage: 'fr',
      mainEntity: pairs.map(([q, a]) => ({
        '@type': 'Question', name: q,
        acceptedAnswer: { '@type': 'Answer', text: a },
      })) },
    breadcrumb('Aide Stockman', path),
  ],
});

// Description meta : phrase complète d'au plus 155 caractères. On garde les
// phrases entières qui tiennent ; à défaut, on coupe au dernier mot entier.
const metaDescription = (text, max = 155) => {
  const clean = String(text).replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  const sentences = clean.match(/[^.!?]+[.!?]+/g) || [];
  let kept = '';
  for (const sentence of sentences) {
    const next = kept ? `${kept} ${sentence.trim()}` : sentence.trim();
    if (next.length > max) break;
    kept = next;
  }
  if (kept.length >= 120) return kept;
  if (kept) {
    const rest = clean.slice(kept.length).trim();
    const room = max - kept.length - 2;
    if (room > 20) {
      const cut = rest.slice(0, room);
      return `${kept} ${cut.slice(0, cut.lastIndexOf(' ')).trimEnd().replace(/[,;:]+$/, '')}…`;
    }
    return kept;
  }
  const cut = clean.slice(0, max - 1);
  return `${cut.slice(0, cut.lastIndexOf(' ')).trimEnd().replace(/[,;:]+$/, '')}…`;
};

const section = (title, body) => `<section><h2>${esc(title)}</h2>${body}</section>`;
const para = (text) => `<p>${esc(text)}</p>`;
const list = (items) => `<ul>${items.map((item) => `<li>${esc(item)}</li>`).join('')}</ul>`;

const NAV = `<nav><a href="/">Stockman Pro</a> · <a href="/enterprise">Enterprise</a> · <a href="/business-types">Types de commerce</a> · <a href="/demo">Démo</a> · <a href="/app">Application mobile</a> · <a href="/blog">Blog</a> · <a href="/help">Aide</a></nav>`;
const FOOTER = `<footer><p><a href="/about">À propos</a> · <a href="/privacy">Confidentialité</a> · <a href="/terms">Conditions d'utilisation</a> · <a href="https://apps.apple.com/app/stockman/id6760587628">App Store</a> · <a href="https://play.google.com/store/apps/details?id=com.youssouphasba.stockman">Google Play</a></p></footer>`;

const featureKeys = ['dashboard', 'products', 'pos', 'suppliers', 'orders', 'accounting', 'clients', 'settings'];
const featureScreenshots = {
  products: '/assets/screenshots/products-list.jpg',
  pos: '/assets/screenshots/pos-overview.jpg',
  suppliers: '/assets/screenshots/suppliers-marketplace.jpg',
  orders: '/assets/screenshots/orders-tracking.jpg',
  accounting: '/assets/screenshots/accounting-overview.jpg',
  clients: '/assets/screenshots/clients-details.jpg',
  settings: '/assets/screenshots/settings-support-security.jpg',
};
const blogSlugs = ['abandonner-cahier-stock', 'eviter-ruptures-fetes', 'augmenter-marge-2026'];
const monthNumbers = { Jan: '01', 'Fév': '02', Mar: '03', Avr: '04', Mai: '05', Juin: '06', Juil: '07', 'Aoû': '08', Sep: '09', Oct: '10', Nov: '11', 'Déc': '12' };
const isoDate = (label) => {
  const match = String(label).match(/(\d{1,2})\s+(\S+)\s+(\d{4})/);
  if (!match || !monthNumbers[match[2]]) return undefined;
  return `${match[3]}-${monthNumbers[match[2]]}-${match[1].padStart(2, '0')}`;
};

const helpPairs = ['getting_started', 'account_billing', 'technical_support'].flatMap((cat) =>
  [1, 2].map((i) => [fr.help[cat][`q${i}`], fr.help[cat][`a${i}`]]),
);

const routes = [
  {
    path: '/',
    title: 'Stockman - Maîtrisez votre commerce, stock, ventes et boutique',
    description: "Stockman relie application mobile terrain, vente et back-office web Enterprise pour le commerce, la restauration, la boulangerie et la production légère.",
    h1: 'Maîtrisez votre commerce.',
    keepGraph: true, // Organization + SoftwareApplication + WebSite + FAQPage déjà dans index.html
    body:
      para(fr.marketing_hero.merchant_subtitle) +
      section(fr.business_preview?.title || 'Types de commerce', list(
        ['commerce', 'restauration', 'production'].map(
          (slug) => `${fr.business_types[slug].title} : ${fr.business_types[slug].overview}`,
        ),
      )) +
      section(fr.faq.title, [1, 2].map((i) =>
        `<h3>${esc(fr.faq[`q${i}`])}</h3>${para(fr.faq[`a${i}`])}`).join('')) +
      para("Essai gratuit sans carte bancaire. Stock, ventes, clients, dettes, fournisseurs, comptabilité simplifiée et boutique en ligne, sur mobile même hors ligne et sur le web."),
  },
  { path: '/fonctionnalites', title: 'Fonctionnalités - Stockman', description: 'Stock, ventes, clients, dettes, factures, paiements intégrés et livraison automatisée, selon votre pays et votre offre.', h1: 'Tout ce que Stockman fait pour votre commerce', jsonLd: webPage('Fonctionnalités Stockman', '/fonctionnalites', 'Stock, ventes, clients, dettes et hors ligne.'), body: para('Stock, ventes, clients et dettes, même sans connexion. Paiements intégrés et livraison automatisée selon votre pays et votre offre.') },
  { path: '/site-gratuit', title: 'Votre site gratuit - Stockman', description: 'Site internet inclus, modèles basiques et 70 modèles premium par type de commerce pour les offres Enterprise.', h1: 'Votre site gratuit', jsonLd: webPage('Votre site gratuit Stockman', '/site-gratuit', 'Modèles par type de commerce.'), body: para('Choisissez votre type de commerce, puis vos modèles. Couleurs libres, vos produits, votre boutique.') },
  { path: '/domaines', title: 'Nom de domaine - Stockman', description: 'Adresse stockman.pro incluse, achat de domaine bientôt disponible ici, à votre nom, prix affiché avant paiement, et connexion de votre domaine existant.', h1: 'Votre nom de domaine, à votre nom', jsonLd: webPage('Domaines Stockman', '/domaines', 'Votre boutique mérite son adresse.'), body: para('Votre nom de domaine ici : adresse incluse, achat bientôt disponible ici, à votre nom, prix affiché avant paiement, branchement automatique.') },
  {
    path: '/enterprise',
    title: "L'application web Enterprise - Stockman",
    description: fr.enterprise_page.subtitle,
    h1: `${fr.enterprise_page.h1_pre} ${fr.enterprise_page.h1_gradient} ${fr.enterprise_page.h1_post}`,
    image: `${SITE}/assets/screenshots/enterprise-executive-dashboard.png`,
    jsonLd: webPage('Stockman Enterprise', '/enterprise', fr.enterprise_page.subtitle),
    body:
      para(fr.enterprise_page.subtitle) +
      section(fr.enterprise_page.showcase_title, para(fr.enterprise_page.showcase_subtitle) +
        fr.enterprise_page.showcase_cards.map((card) =>
          `<h3>${esc(card.title)}</h3>${para(card.desc)}${list(card.points)}`).join('')) +
      section(fr.enterprise_page.highlights_title, para(fr.enterprise_page.highlights_subtitle)),
  },
  {
    path: '/business-types',
    title: `${fr.business_types_page.h1} | Stockman`,
    description: fr.business_types_page.subtitle,
    h1: fr.business_types_page.h1,
    jsonLd: webPage('Types de commerce Stockman', '/business-types', fr.business_types_page.subtitle, 'CollectionPage'),
    body:
      para(fr.business_types_page.subtitle) +
      ['commerce', 'restauration', 'production'].map((slug) =>
        section(fr.business_types[slug].title,
          para(fr.business_types[slug].overview) +
          (Array.isArray(fr.business_types[slug].use_cases) ? list(fr.business_types[slug].use_cases) : '')),
      ).join('') +
      section(fr.business_types_page.choose_path,
        `<h3>${esc(fr.business_types_page.starter_h3)}</h3>${para(fr.business_types_page.starter_desc)}` +
        `<h3>${esc(fr.business_types_page.enterprise_h3)}</h3>${para(fr.business_types_page.enterprise_desc)}`),
  },
  {
    path: '/demo',
    title: `${fr.demo_page.badge} - Stockman`,
    description: fr.demo_page.subtitle,
    h1: fr.demo_page.h1,
    jsonLd: webPage('Démo Stockman', '/demo', fr.demo_page.subtitle),
    body:
      para(fr.demo_page.subtitle) +
      section(fr.demo_page.instant_title,
        `<h3>${esc(fr.demo_page.instant_step1_title)}</h3>${para(fr.demo_page.instant_step1_desc)}` +
        `<h3>${esc(fr.demo_page.instant_step2_title)}</h3>${para(fr.demo_page.instant_step2_desc)}`),
  },
  {
    path: '/app',
    title: 'Application mobile Stockman - Télécharger sur iOS et Android',
    description: "Téléchargez l'application mobile Stockman sur l'App Store ou Google Play pour gérer stock, ventes, clients et dettes, même hors ligne. Essai gratuit sans carte bancaire.",
    h1: 'Application mobile Stockman',
    jsonLd: webPage('Application mobile Stockman', '/app',
      "Téléchargez l'application mobile Stockman sur l'App Store ou Google Play pour gérer stock, ventes, clients et dettes, même hors ligne."),
    body:
      para("Gérez votre stock, vos ventes, vos clients et vos dettes depuis votre téléphone, même hors ligne. Vos données sont synchronisées dès que la connexion revient.") +
      `<p><a href="https://apps.apple.com/app/stockman/id6760587628">Télécharger sur l'App Store</a> · <a href="https://play.google.com/store/apps/details?id=com.youssouphasba.stockman">Télécharger sur Google Play</a> · <a href="https://app.stockman.pro">Ouvrir l'application web</a></p>`,
  },
  ...featureKeys.map((key) => {
    const feature = fr.feature_pages[key];
    return {
      path: `/${key}`,
      title: `${feature.title} | Stockman`,
      description: metaDescription(`${feature.subtitle}. ${feature.description}`),
      h1: feature.title,
      image: featureScreenshots[key] ? `${SITE}${featureScreenshots[key]}` : undefined,
      jsonLd: webPage(`${feature.title} - Stockman`, `/${key}`, feature.description),
      body:
        para(feature.subtitle) + para(feature.description) +
        [1, 2, 3].map((i) =>
          `<h3>${esc(feature[`f${i}_title`])}</h3>${para(feature[`f${i}_desc`])}`).join(''),
    };
  }),
  {
    // Page Sénégal indexable à son URL ; son lien dans le site n'apparaît
    // que pour un visiteur détecté au Sénégal (SiteChrome, détection pays).
    path: '/logiciel-de-caisse-senegal',
    title: `${fr.senegal_pos.seo_title} | Stockman`,
    description: fr.senegal_pos.seo_desc,
    h1: fr.senegal_pos.h1,
    image: `${SITE}/assets/screenshots/senegal-caisse.jpg`,
    jsonLd: {
      '@context': 'https://schema.org',
      '@graph': [
        { '@type': 'SoftwareApplication', name: 'Stockman', alternateName: 'Stockman Pro',
          downloadUrl: [
            'https://play.google.com/store/apps/details?id=com.youssouphasba.stockman',
            'https://apps.apple.com/app/stockman/id6760587628',
          ],
          sameAs: [
            'https://play.google.com/store/apps/details?id=com.youssouphasba.stockman',
            'https://apps.apple.com/app/stockman/id6760587628',
            'https://www.instagram.com/stockmanpro',
          ],
          applicationCategory: 'BusinessApplication', operatingSystem: 'iOS, Android, Web',
          url: `${SITE}/logiciel-de-caisse-senegal`, description: fr.senegal_pos.seo_desc,
          inLanguage: 'fr',
          offers: [
            { '@type': 'Offer', name: 'Starter Sénégal', price: '2500', priceCurrency: 'XOF' },
            { '@type': 'Offer', name: 'Pro Sénégal', price: '4900', priceCurrency: 'XOF' },
            { '@type': 'Offer', name: 'Enterprise Sénégal', price: '9900', priceCurrency: 'XOF' },
          ] },
        { '@type': 'FAQPage', url: `${SITE}/logiciel-de-caisse-senegal`, inLanguage: 'fr',
          mainEntity: [1, 2, 3, 4, 5, 6, 7, 8].map((i) => ({
            '@type': 'Question', name: fr.senegal_pos[`q${i}`],
            acceptedAnswer: { '@type': 'Answer', text: fr.senegal_pos[`a${i}`] },
          })) },
        breadcrumb(fr.senegal_pos.nav_label, '/logiciel-de-caisse-senegal'),
      ],
    },
    body:
      para(fr.senegal_pos.subtitle) + para(fr.senegal_pos.trial_note) +
      section(fr.senegal_pos.utility_title, para(fr.senegal_pos.utility_intro) +
        [1, 2, 3, 4].map((i) =>
          `<h3>${esc(fr.senegal_pos[`u${i}_title`])}</h3>${para(fr.senegal_pos[`u${i}_desc`])}`).join('')) +
      section(fr.senegal_pos.criteria_title, para(fr.senegal_pos.criteria_intro) +
        [1, 2, 3, 4, 5, 6, 7, 8].map((i) =>
          `<h3>${esc(fr.senegal_pos[`c${i}_title`])}</h3>${para(fr.senegal_pos[`c${i}_desc`])}`).join('')) +
      section(fr.senegal_pos.best_title, para(fr.senegal_pos.best_text)) +
      section(fr.senegal_pos.pricing_title, para(fr.senegal_pos.pricing_text)) +
      section(fr.senegal_pos.faq_title, [1, 2, 3, 4, 5, 6, 7, 8].map((i) =>
        `<h3>${esc(fr.senegal_pos[`q${i}`])}</h3>${para(fr.senegal_pos[`a${i}`])}`).join('')) +
      `<p><a href="/pos">${esc(fr.senegal_pos.related_pos)}</a> · <a href="/products">${esc(fr.senegal_pos.related_products)}</a> · <a href="/clients">${esc(fr.senegal_pos.related_clients)}</a> · <a href="/blog">${esc(fr.senegal_pos.related_blog)}</a></p>`,
  },
  {
    path: '/about',
    title: `${fr.about.seo_title} | Stockman`,
    description: fr.about.seo_desc,
    h1: `${fr.about.mission_start} ${fr.about.mission_highlight}`,
    jsonLd: webPage('À propos de Stockman', '/about', fr.about.seo_desc, 'AboutPage'),
    body:
      para(fr.about.mission_desc) +
      section(fr.about.values_title, [1, 2, 3].map((i) =>
        `<h3>${esc(fr.about[`value${i}_title`])}</h3>${para(fr.about[`value${i}_desc`])}`).join('')),
  },
  {
    path: '/blog',
    title: `${fr.blog.seo_title} | Stockman`,
    description: fr.blog.seo_desc,
    h1: fr.blog.page_title,
    jsonLd: webPage('Blog Stockman', '/blog', fr.blog.seo_desc, 'Blog'),
    body:
      para(fr.blog.page_subtitle) +
      blogSlugs.map((slug) => {
        const post = fr.blog.posts[slug];
        return `<article><h2><a href="/blog/${slug}">${esc(post.title)}</a></h2><p>${esc(post.date)}</p>${para(post.excerpt)}</article>`;
      }).join(''),
  },
  ...blogSlugs.map((slug) => {
    const post = fr.blog.posts[slug];
    return {
      path: `/blog/${slug}`,
      title: `${post.title} | Stockman`,
      description: post.excerpt,
      h1: post.title,
      type: 'article',
      jsonLd: {
        '@context': 'https://schema.org',
        '@graph': [
          { '@type': 'BlogPosting', headline: post.title, description: post.excerpt,
            url: `${SITE}/blog/${slug}`, mainEntityOfPage: `${SITE}/blog/${slug}`,
            datePublished: isoDate(post.date), inLanguage: 'fr',
            author: { '@type': 'Organization', name: 'Stockman Pro', url: `${SITE}/` },
            publisher: { '@type': 'Organization', name: 'Stockman Pro', url: `${SITE}/` } },
          { '@type': 'BreadcrumbList', itemListElement: [
            { '@type': 'ListItem', position: 1, name: 'Accueil', item: `${SITE}/` },
            { '@type': 'ListItem', position: 2, name: 'Blog', item: `${SITE}/blog` },
            { '@type': 'ListItem', position: 3, name: post.title, item: `${SITE}/blog/${slug}` },
          ] },
        ],
      },
      body: para(post.date) + cleanHtml(post.content),
    };
  }),
  {
    path: '/help',
    title: "Centre d'aide Stockman - Questions fréquentes | Stockman",
    description: "Centre d'aide Stockman : démarrage, compte et facturation, essai gratuit, support technique et réponses aux questions fréquentes des commerçants.",
    h1: `${fr.help.hero_start} ${fr.help.hero_highlight} ?`,
    jsonLd: faqPage(helpPairs, '/help'),
    body: ['getting_started', 'account_billing', 'technical_support'].map((cat) =>
      section(fr.help[cat].title, [1, 2].map((i) =>
        `<h3>${esc(fr.help[cat][`q${i}`])}</h3>${para(fr.help[cat][`a${i}`])}`).join('')),
    ).join(''),
  },
  {
    path: '/privacy',
    title: `${fr.privacy.title} | Stockman`,
    description: "Politique de confidentialité de Stockman Pro : données collectées, finalités, sécurité, vos droits et contact de l'entreprise individuelle Youssoupha Saer Ba.",
    h1: fr.privacy.title,
    jsonLd: webPage(fr.privacy.title, '/privacy',
      "Politique de confidentialité de Stockman Pro : données collectées, finalités, sécurité et vos droits."),
    body: para(fr.privacy.version) + cleanHtml(fr.privacy.content),
  },
  {
    path: '/terms',
    title: `${fr.terms.title} | Stockman`,
    description: "Conditions générales d'utilisation de Stockman Pro : accès au service, abonnements, obligations de l'utilisateur et de l'éditeur, entreprise individuelle Youssoupha Saer Ba.",
    h1: fr.terms.title,
    jsonLd: webPage(fr.terms.title, '/terms',
      "Conditions générales d'utilisation de Stockman Pro : accès au service, abonnements et obligations des parties."),
    body: para(fr.terms.version) + cleanHtml(fr.terms.content),
  },
  // Routes privées : shell noindex, jamais dans le sitemap.
  { path: '/admin-leads', title: 'Stockman', description: 'Page interne Stockman.', h1: 'Stockman', robots: 'noindex, nofollow', body: para('Page interne.') },
  { path: '/invite/supplier', title: 'Invitation fournisseur Stockman', description: 'Invitation fournisseur Stockman.', h1: 'Invitation fournisseur', robots: 'noindex, nofollow', body: para('Invitation fournisseur Stockman.') },
  { path: '/delete-account', title: 'Supprimer mon compte Stockman', description: 'Suppression de compte Stockman.', h1: 'Supprimer mon compte', robots: 'noindex, nofollow', body: para('Suppression de compte Stockman.') },
];

function render(route) {
  const url = route.path === '/' ? `${SITE}/` : `${SITE}${route.path}`;
  const image = route.image || DEFAULT_IMAGE;
  let html = template;
  html = html.replace(/<title>[\s\S]*?<\/title>/, `<title>${esc(route.title)}</title>`);
  html = html.replace(
    /<link rel="canonical" href="[^"]*" \/>/,
    `<link rel="canonical" href="${url}" />`,
  );
  html = html.replace(
    /(<meta\s+name="description"\s+content=")[^"]*(")/,
    `$1${esc(route.description)}$2`,
  );
  html = html.replace(
    /<meta name="robots" content="[^"]*" \/>/,
    `<meta name="robots" content="${route.robots || 'index, follow'}" />`,
  );
  html = html.replace(/<meta property="og:type" content="[^"]*" \/>/,
    `<meta property="og:type" content="${route.type || 'website'}" />`);
  html = html.replace(/<meta property="og:title" content="[^"]*" \/>/,
    `<meta property="og:title" content="${esc(route.title)}" />`);
  html = html.replace(/<meta property="og:description" content="[^"]*" \/>/,
    `<meta property="og:description" content="${esc(route.description)}" />`);
  html = html.replace(/<meta property="og:url" content="[^"]*" \/>/,
    `<meta property="og:url" content="${url}" />`);
  html = html.replace(/<meta property="og:image" content="[^"]*" \/>/,
    `<meta property="og:image" content="${image}" />`);
  html = html.replace(/<meta name="twitter:url" content="[^"]*" \/>/,
    `<meta name="twitter:url" content="${url}" />`);
  html = html.replace(/<meta name="twitter:title" content="[^"]*" \/>/,
    `<meta name="twitter:title" content="${esc(route.title)}" />`);
  html = html.replace(/<meta name="twitter:description" content="[^"]*" \/>/,
    `<meta name="twitter:description" content="${esc(route.description)}" />`);
  html = html.replace(/<meta name="twitter:image" content="[^"]*" \/>/,
    `<meta name="twitter:image" content="${image}" />`);
  if (!route.keepGraph) {
    html = html.replace(
      /<script type="application\/ld\+json">[\s\S]*?<\/script>/,
      route.jsonLd
        ? `<script type="application/ld+json">${JSON.stringify(route.jsonLd)}</script>`
        : '',
    );
  }
  const main =
    `<main data-prerender="seo" style="max-width:880px;margin:0 auto;padding:32px 20px;font-family:sans-serif;line-height:1.6">` +
    `${NAV}<h1>${esc(route.h1)}</h1>${route.body}${FOOTER}</main>`;
  // Vite déplace le script module dans <head> : le bloc #root est le
  // dernier élément du <body>.
  if (!/<div id="root">[\s\S]*<\/div>\s*<\/body>/.test(html)) {
    throw new Error(`Bloc #root introuvable pour ${route.path}`);
  }
  html = html.replace(
    /<div id="root">[\s\S]*<\/div>(\s*<\/body>)/,
    `<div id="root">${main}</div>$1`,
  );
  return html;
}

for (const route of routes) {
  const html = render(route);
  const target = route.path === '/'
    ? join(dist, 'index.html')
    : join(dist, route.path.slice(1), 'index.html');
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, html);
  console.log(`prerender ${route.path} -> ${target.replace(dist, 'dist')} (${html.length} octets)`);
}
