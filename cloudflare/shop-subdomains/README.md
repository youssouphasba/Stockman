# Sous-domaines boutique Cloudflare

Adresse visée : `https://<boutique>.stockman.pro`, servie par ce Worker qui relaie vers
l'application web `app.stockman.pro` (Vercel, inchangée) en conservant l'adresse d'origine.
Le backend reste sur Railway. Aucun coût par sous-domaine ; Workers Free couvre le test,
Workers Paid (5 $/mois minimum) prend le relais au-delà des quotas gratuits.

## État

Préparé et testé, **non basculé en production** : aucun DNS de production touché.
Tant que `STOCKMAN_SHOP_SUBDOMAINS_ENABLED` n'est pas à `true` côté application web
(Vercel) et backend (Railway), l'adresse de référence des boutiques reste
`app.stockman.pro/shop/<boutique>`, sans redirection.

## Test sans DNS de production

Le Worker publié sur `*.workers.dev` relaie une boutique par
`/__shop/<boutique>/...`, par exemple `/__shop/magasin-de-bitik-bi/` et
`/__shop/magasin-de-bitik-bi/produit/<id>`. Les noms réservés (`app`, `www`, `api`,
`admin`, `mail`, `stockman`, etc.) répondent 404.

Tests locaux : `node --test test/worker.test.mjs`.

## Bascule production (après validation explicite)

1. Ajouter la zone `stockman.pro` dans Cloudflare et copier toute la zone OVH
   (application, MX/SPF/DKIM/DMARC de contact@, TXT de vérification), TTL bas,
   DNSSEC désactivé avant bascule.
2. Remplacer les serveurs DNS chez OVH par ceux de Cloudflare.
3. Recréer `app` vers Vercel, activer la route wildcard `*.stockman.pro/*`
   (voir `wrangler.toml`), vérifier app, mail et une boutique test.
4. Poser `STOCKMAN_SHOP_SUBDOMAINS_ENABLED=true` sur Vercel et Railway :
   canonical, sitemap et adresse affichée passent au sous-domaine, et
   `app.stockman.pro/shop/<boutique>` redirige en 308 vers `<boutique>.stockman.pro`.
5. Soumettre les sitemaps dans Google Search Console.
