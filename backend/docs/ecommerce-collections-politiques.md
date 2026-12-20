# Collections et pages politiques de la boutique en ligne

Backend : `backend/ecommerce_collections.py` (normalisation, sélection,
vues publiques) et sélection paginée dans `backend/ecommerce_catalog.py`
(`PublicCatalog.list_selection_page` / `count_selection`).

## Stockage (compte commercial)

- `ecommerce_collections` : liste de collections.
- `ecommerce_policies` : dictionnaire des cinq pages politiques.

### Collection

```json
{
  "id": "col_…",
  "title": "Soldes d'été",
  "slug": "soldes-d-ete",
  "description": null,
  "image_url": null,
  "seo_title": null,
  "seo_description": null,
  "product_ids": ["…"],
  "category_ids": ["…"],
  "sort_order": 0,
  "enabled": true,
  "template": "default",
  "updated_at": "2026-12-19T10:00:00+00:00"
}
```

- `slug` : dérivé du titre si absent ; accents et ligatures retirés
  (« Épicerie fine & Cie » → `epicerie-fine-cie`), 80 caractères au maximum,
  unique dans la boutique, jamais un mot réservé de la vitrine (`cart`,
  `checkout`, `collections`, `policies`, `products`, `search`, …). Un doublon
  ou un mot réservé est refusé en 422 avec un message clair.
- Sélection : `product_ids` (500 au maximum, ordre manuel du commerçant)
  puis les produits des `category_ids` choisies (100 au maximum), sans
  doublon. Sans produit ni catégorie, la collection est vide : elle ne
  devient jamais « tout le catalogue ».
- `image_url` : adresse web `https://…` ou image de la bibliothèque de
  médias Stockman (chemin `/…`) ; jamais une image intégrée en texte.
- `template` : nom de modèle d'affichage (`default` par défaut), lettres,
  chiffres, tirets et tirets bas.
- Limites : 100 collections, titre 120 caractères, description 5 000,
  `seo_title` 160, `seo_description` 320.
- `updated_at` est posé par le serveur quand le contenu change ; un
  enregistrement inchangé garde la date précédente.

### Pages politiques

Clés fixes : `terms`, `privacy`, `returns`, `shipping`, `legal`. Chacune :

```json
{ "title": "Retours et remboursements", "body": "…", "enabled": true, "updated_at": "…" }
```

- Aucun texte n'est pré-rempli : `body` vient uniquement du commerçant
  (50 000 caractères au maximum). Le titre par défaut est un simple libellé.
- Une page activée sans texte est refusée en 422 : la vitrine ne publie
  jamais une page politique vide.
- Une clé inconnue est refusée en 422.
- `updated_at` suit la même règle que les collections ; une page jamais
  touchée n'a pas de date (`null`).

## Endpoints commerçant (authentifiés)

Même pattern que les promotions : propriétaire ou administrateur de la
boutique, écriture web réservée à Enterprise (`restrict_web_write`).

- `GET /api/ecommerce/collections` → `{ "collections": [...] }`
- `PUT /api/ecommerce/collections` avec `{ "collections": [...] }`
  (remplace la liste entière) → liste normalisée et triée
  (`sort_order`, puis titre).
- `GET /api/ecommerce/policies` → `{ "policies": { terms, privacy, returns, shipping, legal } }`
  (les cinq pages, toujours présentes).
- `PUT /api/ecommerce/policies` avec `{ "policies": { ... } }`.

## Endpoints publics

- `GET /api/public/ecommerce/{slug}/collections/{collection_slug}`
- `GET /api/public/ecommerce/_by-domain/collections/{collection_slug}`
  (`?domain=` ou en-tête Host, comme les autres routes `_by-domain`).

Paramètres : `sort` (`manual` par défaut, `name`, `price_asc`, `price_desc`,
`newest`), `offset`, `limit` (48 par défaut, 60 au maximum, comme le
catalogue public).

Réponse : `{ site: {slug, name, currency, base_url}, collection, products,
total, offset, limit, has_more }`. Les produits sont les produits publiés
(même visibilité que le catalogue : actifs, avec prix, en stock sauf réglage
contraire), avec leur résumé d'avis. Tri `manual` : produits choisis un par
un dans l'ordre du commerçant, puis produits des catégories par nom.

Collection inconnue ou désactivée : **404** « Collection introuvable ».

## Payload public de la boutique

`GET /api/public/ecommerce/{slug}` (et `by-domain`) contient en plus, au
premier niveau :

- `collections` : collections activées, triées, **sans** `product_ids` ni
  `category_ids` bruts, avec `product_count` (nombre de produits publiés de
  la collection) ;
- `policies` : pages activées avec leur texte, par clé
  (`{ key, title, body, updated_at }`), pour le pied de page. Les pages
  désactivées ou vides n'y figurent pas.

## Plan du site

`GET /api/public/ecommerce/_sitemap` contient en plus :

- `collections` : `[{ slug, updated_at }]` (activées seulement) ;
- `policies` : `[{ key, slug, updated_at }]` (activées seulement,
  `slug` = clé, par exemple `legal`).

- UX réglages (mobile et web) : « Ajouter une collection » ouvre un éditeur en brouillon hors liste ; rien n'est créé tant que le commerçant n'a pas nommé puis confirmé « Créer la collection » (annulation sans trace). Une collection regroupe des produits pour les clients dans le menu de la boutique ; une catégorie classe un produit dans le stock, et une collection peut reprendre des produits choisis ou des catégories entières.
