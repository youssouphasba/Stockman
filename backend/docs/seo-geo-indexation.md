# Indexation SEO et GEO Stockman

Règle de Youssoupha, 19 décembre 2026 : la page publique d'app.stockman.pro est visible sur Google, les onglets et écrans du commerçant ne le sont jamais. Les boutiques e-commerce sur sous-domaine sont indexables, panier, commande et compte client bloqués.

## Surfaces

- `stockman.pro` : site public, indexable. Données structurées Organization, SoftwareApplication et WebSite dans le HTML initial de `landing-page/index.html`, repli sans JavaScript, bannières App Store et Google Play.
- `stockman.pro/llms.txt` : résumé factuel pour les moteurs de réponse IA. Aucun avis, client, chiffre ou prix inventé ; tarifs France et Sénégal repris du code de tarification.
- `app.stockman.pro` : page publique indexable, gestion fermée aux robots. Correctif robots et sitemap traité séparément, ne pas dupliquer ici.
- Boutiques `<boutique>.stockman.pro` : robots et sitemap par boutique, traités par le même correctif séparé.

## Robots IA

Le robots.txt servi par Cloudflare bloque les robots d'entraînement (GPTBot, ClaudeBot, Google-Extended) avec `Content-Signal: search=yes, ai-train=no`. Pour être cité par les moteurs de réponse, les robots de recherche IA doivent rester autorisés : OAI-SearchBot, ChatGPT-User, Claude-SearchBot, Claude-User, PerplexityBot, Perplexity-User. Réglage dans Cloudflare, zone stockman.pro, contrôle des robots IA : autoriser la recherche et la citation, garder l'entraînement bloqué si Youssoupha le souhaite.

## Search Console et Bing

Après le correctif robots et le déploiement regroupé : soumettre `https://stockman.pro/sitemap.xml`, le sitemap de la page publique app si le correctif en sert un, et un sitemap par boutique active. Propriété de domaine à vérifier par enregistrement DNS TXT chez Cloudflare si elle n'existe pas encore. Même démarche dans Bing Webmaster Tools, import depuis Search Console possible.

## Fiches stores

Textes préparés à valider par Youssoupha avant toute modification : nom, sous-titre, mots-clés et description alignés sur le site, sans promesse de canal indisponible selon le pays.

## Identité légale

Stockman Pro est le nom commercial de l’entreprise individuelle Youssoupha Saer Ba, immatriculée au RCS de Compiègne, SIREN 102 141 876, SIRET 102 141 876 00015, 19 Rue de Vez, 60800 Crépy-en-Valois. Ne jamais présenter Stockman comme une SAS.
