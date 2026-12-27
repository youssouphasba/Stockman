# Adresse et nom de domaine du site e-commerce

## Adresse Stockman

Chaque boutique dispose d'un site public à l'adresse `https://app.stockman.pro/shop/` suivie d'une fin d'adresse tirée du nom de la boutique, au moment de la création du site. Les lettres accentuées sont converties et les espaces deviennent des tirets : une boutique « Senlab » a l'adresse `https://app.stockman.pro/shop/senlab`, une boutique « Épicerie Senlab » `https://app.stockman.pro/shop/epicerie-senlab`. Si l'adresse est déjà prise par une autre boutique, un numéro est ajouté (`senlab-2`). Renommer la boutique ensuite ne change pas l'adresse. L'adresse exacte est affichée dans Paramètres > Boutique en ligne.
L'adresse de référence d'une boutique sans domaine propre est du type `senlab.stockman.pro` (Worker Cloudflare, voir `cloudflare/shop-subdomains/`), ouverte le 19 décembre 2026. L'ancienne adresse `app.stockman.pro/shop/senlab` redirige vers le sous-domaine et le référencement Google suit le sous-domaine. Les noms réservés à Stockman (`app`, `www`, `api`, `admin`, `mail`, etc.) ne peuvent pas être l'adresse d'une boutique.

Le commerçant peut modifier le préfixe de son adresse Stockman dans la rubrique « Nom de domaine » (mobile et web) : par exemple passer de `senlab` à `senlab-dakar`. Le préfixe doit être libre, contenir au moins 3 caractères et ne pas être un nom réservé à Stockman ; les accents et espaces sont convertis. Un seul changement tous les 30 jours. Après un changement, l'ancienne adresse redirige vers la nouvelle pendant 90 jours (vitrine et pages produit) et reste réservée à la boutique pendant ce délai : aucune autre boutique ne peut la reprendre. Le thème, les médias, les commandes et l'historique de la boutique ne sont pas affectés.

L'adresse Stockman reste toujours active, même quand un nom de domaine est connecté.

## Connecter son propre nom de domaine

Le commerçant peut connecter un domaine qu'il possède déjà (acheté chez OVHcloud, GoDaddy, Namecheap, Cloudflare ou autre). La carte du domaine se trouve dans **Réglages > Boutique en ligne > Nom de domaine** (sur l'application mobile et sur `app.stockman.pro`). Tous les abonnements actifs (**Starter**, **Pro** et **Enterprise**) peuvent acheter, connecter, vérifier et retirer leur nom de domaine depuis l'application mobile **et** depuis le web.

1. Saisir le domaine, sans `https://`, puis cliquer sur **« Connecter ce domaine »**. Avec `senlab.com` (ou `www.senlab.com`), le site s'ouvrira sur `www.senlab.com` et `senlab.com` y redirigera. Un sous-domaine comme `boutique.senlab.com` est aussi accepté : il est alors connecté seul. Si le fournisseur DNS du domaine sert le modèle Stockman Domain Connect, un bouton **« Configurer en 1 clic »** apparaît ensuite : le commerçant approuve les réglages chez son fournisseur, revient dans Stockman et la vérification part immédiatement, sans rien copier. Ce bouton ne concerne que le domaine nu et `www` ; un sous-domaine, ou un domaine dont la preuve de propriété est demandée, se connecte toujours à la main avec les enregistrements affichés.
2. Si la connexion manuelle est utilisée, Stockman détecte automatiquement l'hébergeur DNS du domaine via ses serveurs de noms (`NS`), affiche un guide ciblé et propose un bouton direct **« Ouvrir ma zone DNS [Hébergeur] »** lorsque l'hébergeur est reconnu (OVHcloud, Cloudflare, GoDaddy, Namecheap, IONOS, Hostinger, Gandi, LWS, Netim, Infomaniak, o2switch). Le lien discret **« Autre hébergeur ? »** permet de changer de guide si besoin. Créer chez le fournisseur DNS les enregistrements affichés par Stockman : pour `senlab.com`, il y en a deux (un CNAME nommé `www` vers la valeur indiquée, et un enregistrement A nommé `@` vers l'adresse IP indiquée). Chaque valeur se copie avec le bouton « Copier », et les boutons **« Envoyer par WhatsApp »** / **« Copier pour mon technicien »** permettent de transmettre en 1 clic l'ensemble des réglages à un informaticien. Il faut supprimer les anciens enregistrements A, AAAA ou CNAME sur ces mêmes noms. Certains fournisseurs demandent le nom complet (`www.senlab.com`) au lieu du nom court (`www`).
3. Revenir dans Stockman et toucher **« Vérifier maintenant »**. La prise en compte des enregistrements prend en général quelques minutes, parfois jusqu'à 48 heures. Tant que le domaine attend, une vérification se fait aussi à chaque ouverture de la carte.

Dès qu'un domaine personnalisé est en cours de connexion ou connecté, il apparaît en tête de la rubrique (suivi immédiatement des réglages DNS tant qu'il n'est pas actif). L'adresse `.stockman.pro` et la modification du préfixe restent accessibles tout en bas dans un bloc replié **« Adresse Stockman de secours »**, toujours actif en arrière-plan.

Le site ne passe sur le domaine qu'une fois tout prêt ; jusque-là, il reste servi à l'adresse Stockman.

## Importer les produits de votre site existant avant le transfert

Si votre domaine héberge déjà une boutique (Shopify, WooCommerce ou site structuré Schema.org), l'encart **« Vous avez déjà des produits sur ce site ? »** apparaît dans **Réglages > Boutique en ligne > Nom de domaine** tant que le domaine n'est pas encore connecté (pour le propriétaire du compte). Le bouton **« Importer les produits de ce site »** ouvre l'assistant prérempli avec l'adresse saisie : Stockman importe vos produits directement dans votre stock unique (catégories, variantes jusqu'à 3 options / 100 variantes, galeries jusqu'à 10 photos rapatriées durablement en WebP dans la bibliothèque Stockman, prix barré, poids et collections e-commerce). Rapatrier les photos avant de basculer les DNS évite tout lien cassé après le transfert. Vous pouvez aussi accéder à cet import depuis **Produits > Ajouter > Ajouter à partir de mon site** (mobile) ou **Stock > Créer / importer > Ajouter à partir de mon site** (web). Si le site bloque l'analyse automatique par une protection anti-robot, exportez votre catalogue en CSV ou Excel puis importez le fichier dans le même assistant.

## Acheter un nom de domaine directement dans Stockman

Depuis `stockman.pro` (barre de recherche de domaine) ou directement dans **Réglages > Boutique en ligne > Nom de domaine** (mobile et web, pour Starter, Pro et Enterprise) :

1. Rechercher un nom de domaine : Stockman affiche en temps réel l'adresse gratuite `.stockman.pro`, la disponibilité des extensions (`.com`, `.fr`, `.sn`, `.com.sn`, `.net`, `.org`, `.shop`) et des suggestions libres si le nom est déjà pris.
2. Sur `stockman.pro`, un clic sur un domaine ouvre une fenêtre de choix : **« Oui, me connecter »** (pour un compte Starter, Pro ou Enterprise existant) ou **« Non, créer ma boutique »** (essai gratuit sans carte). Le domaine choisi est conservé automatiquement jusqu'à l'écran **Nom de domaine**.
3. Lorsque la vente est ouverte pour le pays et l'extension, le prix transparent s'affiche dans la devise locale (FCFA au Sénégal et en zone UEMOA/CEMAC, EUR en Europe, USD aux États-Unis, etc.). Après confirmation des coordonnées du titulaire et paiement, Stockman enregistre le domaine au nom du commerçant, configure les DNS et active le certificat HTTPS automatiquement. Pour les extensions `.sn`, une validation de conformité est effectuée avant facturation.

## États affichés

- « En attente de vos réglages DNS » : les enregistrements ne sont pas encore visibles ou ne sont pas corrects.
- « Preuve de propriété demandée » : le domaine a déjà servi pour un autre site ; un enregistrement TXT supplémentaire (nommé `_vercel`) est affiché et doit être ajouté.
- « Sécurisation en cours » : le DNS est correct et le certificat HTTPS est en cours de création, en général en quelques minutes.
- « Activation par Stockman » : le DNS est correct, mais l'équipe Stockman doit encore activer le domaine sur ses serveurs. Si cela dure plus d'une journée, contacter le support.
- « Domaine connecté » : le site est en ligne sur `https://www.senlab.com`. La carte indique aussi si `senlab.com` redirige bien vers `www.senlab.com` ; sinon, vérifier l'enregistrement A sur `@`.

« Retirer ce domaine » déconnecte le domaine : le site reste en ligne à son adresse Stockman. Un domaine ne peut être connecté qu'à une seule boutique Stockman.

## Conseils par fournisseur

- Cloudflare : DNS > Records > Add record. Régler le proxy sur « DNS only » (nuage gris) pour ces enregistrements.
- OVHcloud : Noms de domaine > le domaine > Zone DNS > Ajouter une entrée. Modifier une entrée existante sur le même nom plutôt que d'en créer une seconde.
- GoDaddy : Portefeuille de domaines > DNS > Ajouter un nouvel enregistrement. Les enregistrements A sur `@` et CNAME sur `www` existent souvent déjà : les modifier.
- Namecheap : Domain List > Manage > Advanced DNS > Add new record, avec `@` ou `www` dans le champ Host.
- Autre fournisseur : chercher « Zone DNS », « Gestion DNS » ou « DNS records » dans l'espace client.

## Questions fréquentes

- Le site ne s'ouvre pas encore sur le domaine : vérifier que les anciens enregistrements ont été supprimés, puis relancer la vérification. Sur Cloudflare, désactiver le proxy (nuage gris).
- `senlab.com` ne redirige pas vers `www.senlab.com` : l'enregistrement A sur `@` manque ou pointe ailleurs.
- Le domaine est « déjà connecté à une autre boutique Stockman » : le retirer d'abord de l'autre boutique.
- Le domaine est « déjà utilisé par un autre site chez notre hébergeur » : le retirer de cet autre site (par exemple un ancien site créé avec un autre service), puis réessayer.
