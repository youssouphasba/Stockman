# Marketing & suivi de la boutique

Rubrique **Marketing & suivi** des réglages du site (mobile et web ; écriture
web réservée à Enterprise, comme les autres réglages du site).

## Écran Marketing

Choix de canaux, niveau Shopify : le commerçant ne doit même pas réfléchir. Une carte par compte à connecter (Facebook et Instagram, Google et YouTube, TikTok, Snapchat, WhatsApp) : un seul compte Meta connecte Facebook et Instagram, un seul compte Google connecte Google et YouTube, mais le commerçant choisit ensuite la plateforme où il paraît, état clair, un seul bouton. Parcours en une ligne : « 1. Connecter · 2. Mesure automatique · 3. Publicité » — comme Shopify (Facebook & Instagram, Google & YouTube, TikTok) : on connecte le compte, on choisit parmi les comptes retrouvés (un seul compte de chaque type = présélectionné), le pixel et le catalogue s'installent tout seuls, puis on crée la publicité. Aucun champ technique visible. Si la connexion en un clic n'est pas encore ouverte par Stockman, aucun bouton grisé sans issue : l'écran le dit et propose le repli guidé ou WhatsApp/partage. La saisie manuelle (« Je préfère saisir le code moi-même ») est un repli seulement : format expliqué en langage clair (« ce n'est pas votre pseudo »), où trouver le code pas à pas, validation immédiate mobile, web et serveur — un pseudo ne peut ni s'activer ni s'enregistrer. Pays ciblés en choix évidents (Sénégal / France), pays de la boutique présélectionné, jamais de codes à taper, y compris dans les campagnes guidées. Compte connecté : bouton « Préparer une publicité » direct. Paniers abandonnés et campagnes guidées sont des cartes séparées repliées. Les statistiques sont dans E-com → Statistiques ; Marketing ne garde qu'un lien « Voir mes statistiques ».

## Principes

- Les pixels, catalogues, audiences et relances appartiennent au commerçant.
  Stockman n'injecte **aucun pixel plateforme** dans les boutiques, ne facture
  ni la publicité ni les pixels, et l'admin ne voit que des agrégats.
- Aucun script libre : seuls des identifiants typés et validés (pixel Meta,
  GA4 `G-…` ou Google Ads `AW-…`, pixel TikTok, pixel Snapchat).
- Consentement par finalité sur la vitrine (Basic et thèmes) : mesure
  d'audience et publicité séparées, refuser aussi facile qu'accepter, choix
  mémorisé par boutique. Aucun script de pixel et aucun événement pixel avant
  le choix ni après un refus. Le suivi interne anonyme du commerçant (visites,
  panier, commande) reste compté sans identifiant publicitaire.

## Disponibilités par pays (vérifiées le 18 décembre 2026)

| Canal | Sénégal | France |
| --- | --- | --- |
| Meta | Publicité ciblée et clic vers WhatsApp ; boutiques Facebook/Instagram et étiquetage produits non pris en charge | Publicité, catalogue et boutiques (bêta ouverte) |
| Google | Ads et YouTube possibles selon le paiement du compte ; Shopping et Merchant Center absents, donc pas de flux Google | Ads, GA4, Shopping et Merchant Center |
| TikTok | Promote uniquement, pas d'Ads Manager complet ni TikTok Shop | Ads Manager, pixel et catalogue |
| Snapchat | Absent : canal masqué | Ads et catalogue |
| WhatsApp | Prioritaire : catalogue du commerçant, liens wa.me, partage, relances consenties | Catalogue, wa.me, relances consenties |

La disponibilité tient compte du pays de la boutique **et** des pays ciblés
saisis par le commerçant. L'admin Stockman peut couper un canal pour toute la
plateforme (Suivi & stats, interrupteurs marketing, superadmin) : il disparaît
alors des boutiques et des réglages.

Au Sénégal, l'ordre conseillé est WhatsApp, catalogue, partage et
référencement ; en France, Meta, Google, TikTok et Snapchat complets.

## Événements et provenance

Événements dédupliqués par `event_id` : visite, fiche produit, ajout panier,
commande commencée, achat, avec valeurs exactes et devise de la boutique,
équivalents par plateforme (Meta, GA4/Google Ads, TikTok, Snapchat).

Les paramètres UTM et le site référent de la session sont attachés aux
événements et à la commande, visibles dans le suivi. Les liens de partage
produit (WhatsApp, copie, partage natif) portent des UTM de partage.

## Flux catalogue

Flux XML (format Meta/Google) et CSV par boutique et par canal disponible
dans le pays, protégés par un jeton. Régénérer le flux change le jeton et
invalide l'ancien lien. L'état (à jour, à corriger, en erreur), le nombre de
produits et les incidents (photo ou prix manquant) sont visibles par le
commerçant ; l'admin ne voit que le nombre de flux à corriger.

## Paniers abandonnés

Capture seulement si le client laisse un contact **et** coche la relance par
e-mail ou par WhatsApp (consentements séparés). Délai et nombre maximum de
relances réglables (plafond 3), fenêtre de 7 jours, au moins 24 heures entre
deux relances, arrêt dès la commande, désinscription e-mail en un clic et
réponse STOP respectée. L'e-mail part automatiquement au nom de la boutique ;
WhatsApp part du numéro du commerçant via un lien préparé dans son suivi,
compté quand il le marque envoyé. Le lien de reprise du panier est signé.

## Suivi commerçant

Les chiffres vivent dans **E-com → Statistiques** (mobile et web), pas dans
les réglages : la rubrique Marketing & suivi ne garde que la configuration
(comptes, pixels, flux, relances) et un bouton « Voir mes statistiques ».
Sections : Vue d’ensemble, À traiter, Trafic, Produits, Clients et sources,
période 7/30/90 jours. Entonnoir visites → fiches → panier → commande
commencée → commandes, chiffre des commandes (total reçu, hors annulées et
refusées), panier moyen sur la même base, CA livré séparé (à 0 tant que rien
n'est livré), encaissé, conversion, produits les plus commandés, clients
nouveaux et récurrents, provenance UTM et campagnes, paniers abandonnés et
récupérés, avis en attente. Données réelles seulement : sans événement
enregistré, les visites et la conversion sont affichées « Inconnu », jamais
zéro inventé.

## Admin Stockman

Suivi & stats ajoute les segments plateforme : boutiques en ligne, sans pixel,
sans produit publié, trafic sans commande, paniers abandonnés en attente, flux
à corriger, avec l'action conseillée par segment et les interrupteurs de
canaux. Ni identifiants de pixels ni audiences des commerçants.

## Connexions publicitaires en un clic (Meta, Google, TikTok)

Préparées dans le code, **fermées par défaut**. Le commerçant connecte son
propre compte, choisit explicitement le compte publicitaire, le pixel ou
dataset, le catalogue, la propriété GA4 ou le compte Merchant Center parmi
ceux découverts, puis le pixel choisi est branché sur sa vitrine. La saisie
manuelle d'identifiant reste le repli. Aucune campagne n'est créée par
Stockman dans cette première phase, aucun pixel Stockman n'est injecté, et le
consentement du visiteur reste requis avant tout événement.

Sécurité : état OAuth aléatoire expirant à usage unique, PKCE pour Google,
jetons commerçants chiffrés au repos avec clé dédiée
`ADS_CONNECTIONS_ENCRYPTION_KEY` (obligatoire, sinon refus), secrets
d'application uniquement en variables serveur, déconnexion avec révocation
quand la plateforme le permet puis effacement des jetons. L'admin ne voit que
des agrégats connectés / à choisir / à reconnecter par plateforme et pays.

Pays : Meta Sénégal possible sans boutiques Facebook/Instagram ; Google
Sénégal limité à GA4 et Google Ads, sans Merchant Center ni Shopping ;
TikTok Sénégal fermé en ouverture directe (Promote seulement, identifiant
manuel seulement avec un compte légitime existant) ; France complète selon
validation des applications.

Variables serveur à poser par Stockman, jamais dans le code ni dans le chat :
`ADS_CONNECTIONS_ENCRYPTION_KEY`, `META_ADS_APP_ID`, `META_ADS_APP_SECRET`,
`META_ADS_LOGIN_CONFIG_ID` si Facebook Login for Business est retenu,
`GOOGLE_ADS_OAUTH_CLIENT_ID`, `GOOGLE_ADS_OAUTH_CLIENT_SECRET`,
`GOOGLE_ADS_DEVELOPER_TOKEN` pour lister les comptes Google Ads,
`TIKTOK_ADS_APP_ID`, `TIKTOK_ADS_APP_SECRET`. Adresses de retour exactes à
déclarer chez chaque plateforme :
`/api/public/ecommerce/marketing/connections/meta/callback`,
`/api/public/ecommerce/marketing/connections/google/callback` et
`/api/public/ecommerce/marketing/connections/tiktok/callback` sur le domaine
API public de production.

Validations à obtenir avant ouverture dans Suivi & stats, une plateforme à la
fois : Meta, vérification d'entreprise Stockman et revue des permissions
`ads_read`, `business_management`, `catalog_management` ; Google, écran de
consentement et vérification des portées Analytics, Google Ads et, pour la
France, Merchant Center ; TikTok, profil développeur et revue de
l'application pour le pilote France. Ne pas demander la gestion de campagnes
(`ads_management` Meta, Ads Management TikTok) avant une phase dédiée.

## Campagnes publicitaires guidées (phase permissions)

Dans **Marketing & suivi** (mobile et web), « Préparer une campagne » guide le
commerçant : plateforme, objectif, produit publié, **budget saisi par lui**
(par jour ou total, aucun montant proposé ni pré-rempli), durée, date de début
facultative et zone (codes pays, ville facultative). Le brouillon est
enregistré dans Stockman avec le lien du produit portant les paramètres UTM ;
il s'exporte (JSON, CSV) ou s'ouvre dans la plateforme, où le commerçant crée
la campagne avec son compte et paie directement la plateforme. Rien n'est
dépensé par l'enregistrement du brouillon.

Plateformes distinctes pour le commerçant : Facebook, Instagram et WhatsApp sont trois choix séparés avec leur conséquence en une phrase, Google et YouTube aussi ; le compte de connexion (Meta, Google) reste caché derrière. Le parcours dit dès le début ce qui se passe à la fin (brouillon prêt à ouvrir sur la plateforme choisie, budget payé là-bas, rien dépensé dans Stockman), durée en choix évidents (3, 7, 14, 30 jours), total calculé sous les yeux, aucun montant proposé. WhatsApp est un partage sans budget ni durée. Disponibilités : au Sénégal, Facebook/Instagram vers WhatsApp, Google et YouTube sont possibles, sans Google Shopping ni TikTok complet (Promote seulement, campagne guidée fermée) ; en France, toutes sont possibles. Snapchat
n'est pas proposé dans cette phase.

La création de campagne par API depuis Stockman reste **fermée** tant que les
permissions d'écriture ne sont pas accordées et vérifiées : Meta exige
`ads_management` (la connexion actuelle ne demande que `ads_read`,
`business_management` et `catalog_management`), TikTok exige « Ads
Management », et Google exige en plus un accès Google Ads API de production
approuvé pour Stockman. L'écran affiche cet état fermé avec ses raisons, en
français et en anglais, plutôt qu'un bouton qui échouerait chez la plateforme.
Quand elle ouvrira, la création démarrera en pause chez la plateforme.

*In English: guided campaign drafts (product, objective, merchant-entered
budget with no suggested amount, duration, target area) can be exported or
opened on the platform, where the merchant pays directly. In Senegal, Meta to
WhatsApp and Google Ads / YouTube are available, without Google Shopping or
full TikTok. API campaign creation stays closed until write permissions are
granted and verified (Meta `ads_management`, TikTok Ads Management, approved
production Google Ads API access), with the reasons shown in French and
English.*
