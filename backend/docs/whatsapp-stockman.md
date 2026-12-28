# WhatsApp Stockman Pro

WhatsApp Stockman utilise un numéro Stockman dédié, distinct de Denkma, avec
le nom affiché « Stockman Pro ». Le modèle technique reprend celui de Denkma :
API WhatsApp Cloud de Meta en direct, modèles approuvés hors fenêtre de
24 heures, réponses libres dans la fenêtre ouverte par le commerçant, webhook
pour les messages entrants et les statuts, boîte support dans l'admin Stockman.

L'interrupteur plateforme admin est ouvert par défaut dès que le numéro Meta
est configuré ; le superadmin peut le couper explicitement dans l'admin, et
cette coupure est alors conservée. Une ancienne valeur fermée jamais
manipulée par un admin ne vaut pas coupure volontaire. Aucun message ne part
sans consentement enregistré, sans numéro Meta configuré, ou si un plafond
est atteint.

## Consentement

Texte version `2026-12-18-v1`. Aucune case à l'inscription : une mention
claire sous le bouton de création indique que les messages WhatsApp liés au
compte et à l'aide au démarrage seront envoyés, avec STOP à tout moment. Le
consentement est enregistré à la création du compte et la bienvenue part
automatiquement si le numéro Meta est configuré. L'interrupteur
Réglages → Support, mobile et web, permet le retrait.

> J'accepte de recevoir sur WhatsApp les messages de Stockman Pro liés à mon
> compte et à l'aide au démarrage. Je peux répondre STOP à tout moment.

Le consentement est conservé sur le compte (`whatsapp_consent`) avec le numéro,
la source (`mobile_register_auto`, `web_register_auto`, `mobile_settings_support` ou `web_settings_support`), le texte
exact, sa version et l'horodatage. Chaque changement est journalisé dans
`whatsapp_consent_events`. Les comptes existants ne sont jamais inscrits rétroactivement. Réactiver
l'interrupteur après un retrait programme la bienvenue une seule fois ; le
couper ou répondre STOP arrête les envois futurs.

Répondre `STOP`, `ARRET`, `désinscription` ou une formule claire équivalente
bloque les envois futurs. Répondre `AIDE` fait remonter la conversation dans
l'admin avec le marqueur « aide demandée ».

## Séquence d'activation

Une action par message, bouton deeplink quand c'est utile :

Par type de compte, jamais le vocabulaire d'un autre métier :

- Boutique : bienvenue, vérification H+1/J+1, premiers produits à J+2,
  première vente à J+5 si produits sans vente, félicitations première vente.
- Boulangerie : bienvenue pains/viennoiseries/pâtisseries, vérification, produits à J+2, première vente à J+5, félicitations première vente.
- Restaurant : bienvenue carte, vérification, plats et boissons à J+2,
  première commande à J+5 si carte sans commande, félicitations première commande.
- Fournisseur (Sénégal, FCFA) : bienvenue vente aux commerçants, vérification,
  catalogue non visible à J+2, catalogue visible sans commande reçue à J+5,
  félicitations première commande de commerçant reçue.
- Support : reprise hors fenêtre de 24 heures, depuis l'admin, tous comptes.

Maximum trois messages marketing d'activation par commerçant au total. La
séquence s'arrête dès que l'action visée est faite. Anti-doublon par scénario
et par palier : un message envoyé n'est jamais renvoyé.

Texte de bienvenue boutique v2, à soumettre et faire approuver chez Meta avant
mise en production (l'ancien modèle v1 reste celui approuvé jusque-là) :

> Bonjour {{1}}, bienvenue chez Stockman. Votre boutique est prête. Pour
> commencer, ajoutez vos produits comme vous voulez : collez une liste en
> texte, importez un fichier CSV ou Excel, ou reprenez les données de votre
> ancien logiciel. Stockman prépare votre catalogue, vous vérifiez, puis vous
> vendez. Notre équipe vous accompagne jusqu'à votre première vente. Touchez
> Commencer, ou répondez AIDE si vous avez besoin d'aide. Répondez STOP pour arrêter.

Même principe pour les relances produits boutique et boulangerie et la
bienvenue boulangerie : les trois voies (texte, fichier CSV/Excel, reprise de
données) sont nommées, le bouton ouvre le menu Ajouter des produits, et les
modèles passent en v2 à faire approuver chez Meta avant déploiement.

## Modèles Meta à approuver

Langues `fr` et `en` selon la langue du compte, français en repli. Le pays ne crée pas de modèle séparé, sauf le fournisseur limité au Sénégal et libellé en FCFA. Le bouton d'URL utilise la base
`https://app.stockman.pro/api/open-app?t={{1}}`, le suffixe signé étant fourni
à l'envoi et ouvrant l'import de produits, le tableau de bord ou la caisse
selon le scénario.

| Scénario | Nom du modèle | Catégorie | Bouton |
| --- | --- | --- | --- |
| Bienvenue | `stockman_bienvenue_v2` (à approuver Meta) | Marketing | Commencer |
| Rappel de vérification | `stockman_verification_v1` | Utilitaire | Reprendre |
| Premiers produits | `stockman_produits_v2` (à approuver Meta) | Marketing | Commencer |
| Première vente | `stockman_premiere_vente_v1` | Marketing | Caisse |
| Première vente faite | `stockman_premiere_vente_faite_v2` | Utilitaire | Voir la vente |
| Bienvenue restaurant | `stockman_bienvenue_restaurant_v1` | Marketing | Commencer |
| Rappel de vérification restaurant | `stockman_verification_restaurant_v1` | Utilitaire | Reprendre |
| Premiers plats (carte) | `stockman_carte_restaurant_v1` | Marketing | Commencer |
| Première commande | `stockman_premiere_commande_v1` | Marketing | Caisse |
| Première commande faite | `stockman_premiere_commande_faite_v2` | Utilitaire | Voir la commande |
| Bienvenue boulangerie | `stockman_bienvenue_boulangerie_v2` (à approuver Meta) | Marketing | Commencer |
| Vérification boulangerie | `stockman_verification_boulangerie_v1` | Utilitaire | Reprendre |
| Produits boulangerie | `stockman_produits_boulangerie_v2` (à approuver Meta) | Marketing | Commencer |
| Première vente boulangerie | `stockman_premiere_vente_boulangerie_v1` | Marketing | Caisse |
| Première vente boulangerie faite | `stockman_premiere_vente_boulangerie_faite_v1` | Utilitaire | Voir mes chiffres |
| Bienvenue fournisseur | `stockman_bienvenue_fournisseur_v1` | Marketing | Publier mon catalogue |
| Vérification fournisseur | `stockman_verification_fournisseur_v1` | Utilitaire | Reprendre |
| Catalogue fournisseur visible | `stockman_catalogue_fournisseur_v1` | Marketing | Publier mon catalogue |
| Première commande fournisseur | `stockman_premiere_commande_fournisseur_v1` | Marketing | Voir mon catalogue |
| Première commande fournisseur reçue | `stockman_premiere_commande_fournisseur_faite_v2` | Utilitaire | Voir la commande |
| Reprise du support | `stockman_support_v1` | Utilitaire | — |
| Confirmation client Denkma | `stockman_denkma_commande_recue_v1` | Utilitaire | — |
| Suivi client Denkma | `stockman_denkma_suivi_livraison_v1` | Utilitaire | — |

Les variantes restaurant (restaurant, fast-food, traiteur) parlent de carte,
de plats et boissons et de première commande ; elles ne doivent jamais être
remplacées par les modèles boutique. Les comptes fournisseurs ne reçoivent
aucun message d'activation commerçant.

Le 28 décembre 2026, les modèles v2 de première vente boutique, première
commande restaurant et première commande fournisseur ont été vérifiés actifs
en Utilitaire chez Meta, en français et en anglais ; le code utilise ces noms
par défaut. La première vente boulangerie reste sur le modèle v1 : sa version
v2 anglaise est Utilitaire, mais sa version française a été reclassée
Marketing par Meta, alors que le code utilise un seul nom pour les deux
langues. Les boutons « Voir la vente » et « Voir la commande » ouvrent les
écrans existants (tableau de bord ou commandes), sans identifiant de vente ou
de commande précis dans le deeplink actuel.

Les noms peuvent être remplacés par les variables
`WHATSAPP_STOCKMAN_TEMPLATE_WELCOME`, `WHATSAPP_STOCKMAN_TEMPLATE_VERIFICATION`,
`WHATSAPP_STOCKMAN_TEMPLATE_PRODUCTS`, `WHATSAPP_STOCKMAN_TEMPLATE_FIRST_SALE`,
`WHATSAPP_STOCKMAN_TEMPLATE_FIRST_SALE_DONE`,
`WHATSAPP_STOCKMAN_TEMPLATE_WELCOME_RESTAURANT`,
`WHATSAPP_STOCKMAN_TEMPLATE_VERIFICATION_RESTAURANT`,
`WHATSAPP_STOCKMAN_TEMPLATE_DISHES`,
`WHATSAPP_STOCKMAN_TEMPLATE_FIRST_ORDER`,
`WHATSAPP_STOCKMAN_TEMPLATE_FIRST_ORDER_DONE` et
`WHATSAPP_STOCKMAN_TEMPLATE_SUPPORT` si Meta impose un autre nom.

Le catalogue exact, avec le corps de chaque modèle, est visible dans
Admin → Support → WhatsApp Stockman Pro.

### Suivi client Denkma (Sénégal)

Deux modèles utilitaires au client final, distincts des modèles commerçant :
`stockman_denkma_commande_recue_v1` (confirmation immédiate) et
`stockman_denkma_suivi_livraison_v1` (en route, disponible au relais, livré,
échec, annulé). Paramètres, dans l'ordre : prénom ou nom du client, numéro de
commande, nom de la boutique, étape en français, code de suivi Denkma (ou
« à venir »), lien de suivi sans compte ni application (ou la mention que le
lien arrivera). Corps à soumettre, par exemple pour le suivi : « Bonjour {{1}},
votre commande {{2}} chez {{3}} : {{4}}. Code de suivi Denkma : {{5}}. Suivez
votre colis sans application : {{6}}. Répondez STOP pour arrêter. »

Aucun envoi client sans consentement explicite recueilli à la commande
(case non précochée, texte version `2026-12-21-v1`, preuve gardée sur la
commande), sans interrupteur admin ouvert, sans numéro Meta configuré et sans
approbation Meta des deux modèles. L'approbation se déclare côté serveur par
`WHATSAPP_STOCKMAN_CUSTOMER_TEMPLATES_APPROVED=1`, seulement après l'accord
réel de Meta ; les noms peuvent être remplacés par
`WHATSAPP_STOCKMAN_TEMPLATE_DENKMA_ORDER_RECEIVED` et
`WHATSAPP_STOCKMAN_TEMPLATE_DENKMA_DELIVERY_UPDATE`. Avant cela, les demandes
consenties sont mises en file (`denkma_customer_notification_queue`, 72 heures
maximum, abandonnées si périmées ou dépassées) et le commerçant garde un lien
wa.me prêt à envoyer depuis son propre WhatsApp. Répondre STOP inscrit le
numéro dans `whatsapp_customer_optouts` et bloque tout envoi automatique
ultérieur. Anti-doublon par commande, étape et code de suivi ; plafond global
quotidien respecté, plafond par commerçant non appliqué au client pour ne pas
perdre la dernière étape d'une livraison le même jour.

## Configuration serveur

Variables d'environnement du backend uniquement, jamais dans le code ni dans
un message :

- `WHATSAPP_STOCKMAN_PHONE_NUMBER_ID` : identifiant du numéro WhatsApp Stockman.
- `WHATSAPP_STOCKMAN_ACCESS_TOKEN` : jeton d'accès Meta.
- `WHATSAPP_STOCKMAN_APP_SECRET` : secret de l'application Meta, pour vérifier
  la signature `x-hub-signature-256` du webhook.
- `WHATSAPP_STOCKMAN_VERIFY_TOKEN` : jeton de vérification du webhook.
- `WHATSAPP_STOCKMAN_GRAPH_VERSION` : optionnel, `v25.0` par défaut.
- `WHATSAPP_STOCKMAN_DISPLAY_NUMBER` : optionnel, numéro affiché dans l'admin.
- `WHATSAPP_STOCKMAN_CUSTOMER_TEMPLATES_APPROVED` : `1` seulement après
  approbation Meta des deux modèles client Denkma ; absent ou autre valeur,
  aucun envoi WhatsApp client n'est tenté.
- `WHATSAPP_STOCKMAN_BUSINESS_ACCOUNT_ID` : identifiant du compte WhatsApp
  Business Stockman. Il permet à Admin → Suivi & stats de lire chez Meta la
  qualité du numéro, sa limite de messagerie et le statut d'approbation des
  modèles. Sans lui, l'admin affiche ces informations comme inconnues.

Webhook à déclarer chez Meta :
`https://app.stockman.pro/api/webhooks/whatsapp-stockman`, abonné aux messages
et aux statuts.

## Admin

Admin → Support → WhatsApp Stockman Pro :

- état activé/coupé, numéro configuré ou non, consentements, non-lus, envois du jour ;
- interrupteur global et plafonds (superadmin uniquement) : plafond global par
  jour (500 par défaut), plafond par commerçant et par jour (3), messages
  marketing d'activation au total (3) ;
- conversations avec non-lus, aide demandée, statut et fenêtre de 24 heures ;
- réponse libre seulement dans la fenêtre ; hors fenêtre, choix du modèle
  de relance manuelle selon la situation (support, vérification, produits,
  première vente, boutique en ligne, livraison, paiement en ligne, inactivité,
  avis, aide ; FR/EN, bouton deeplink vers l'écran adapté) et le type de compte, avec aperçu du texte exact
  avant envoi, validation du choix côté serveur ;
- vocaux, images, vidéos, stickers et documents reçus téléchargés immédiatement
  chez Meta, conservés en stockage privé GridFS et lisibles ou téléchargeables
  seulement depuis l'admin authentifié ; bouton de nouvelle tentative si la
  récupération échoue ;
- envoi admin, dans la fenêtre de 24 heures, de vocal enregistré dans le
  navigateur, d'image ou de fichier ; vocal, document et vidéo 16 Mo maximum,
  image 5 Mo maximum, formats WhatsApp uniquement ; les vocaux WebM ou WAV du
  navigateur sont convertis en OGG Opus côté serveur ;
- statuts Meta envoyé, livré, lu ou échoué sur chaque message, y compris média ;
- statut ouvert/en attente/fermé, notes internes, assignation ;
- catalogue des modèles à approuver.

Les administrateurs d'équipe avec le périmètre support voient les conversations
et répondent ; seuls les superadmins changent l'interrupteur et les plafonds.

## Ce qui reste côté Meta avant activation

1. Créer ou relier le numéro WhatsApp dédié Stockman, sans réutiliser celui de
   Denkma, nom affiché « Stockman Pro », profil, logo, site et email.
2. Ajouter le moyen de paiement et un plafond budgétaire. Stockman paie les
   messages, pas le commerçant.
3. Renseigner les variables serveur ci-dessus dans l'environnement du backend.
4. Déclarer le webhook et s'abonner aux messages et statuts.
5. Soumettre les onze modèles (boutique, restaurant et support) et obtenir leur approbation.
6. Tester avec un numéro sénégalais consentant : bienvenue, AIDE, réponse admin
   dans les 24 heures, STOP, modèle de reprise hors fenêtre, deeplinks d'import produits et de Carte restaurant.
7. L'interrupteur plateforme est alors ouvert par défaut ; le couper dans
   l'admin seulement si l'on veut suspendre les envois.

## Coûts de référence

Relevés le 18 décembre 2026, à revérifier chez Meta avant activation : Sénégal
environ 0,004 USD par message utilitaire et 0,0225 USD par message marketing
livré ; France environ 0,0248 EUR en utilitaire et 0,0712 EUR en marketing.
La France doit rester sélective. Les réponses de service dans la fenêtre de
24 heures bénéficient de 1 000 messages gratuits par numéro et par mois, puis
sont facturées au tarif service. Les modèles sont facturés même dans la fenêtre.


## Diagnostic des envois

Un envoi ignoré est journalisé côté serveur avec sa raison
(`whatsapp_not_configured`, `whatsapp_disabled`, `no_consent_or_phone`,
`opted_out`, plafond). Un échec Meta est conservé dans
`whatsapp_deliveries.error` et peut être réessayé dès le prochain
déclenchement après correction, sans attendre 24 heures. Sans moyen de
paiement Meta par défaut sur le compte WhatsApp Business, les modèles
marketing de bienvenue sont refusés par Meta.
