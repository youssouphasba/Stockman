# Marketing & suivi de la boutique

Rubrique **Marketing & suivi** des réglages du site (mobile et web ; écriture
web réservée à Enterprise, comme les autres réglages du site).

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

Entonnoir visites → fiches → panier → commande commencée → commandes,
chiffre des commandes, panier moyen, conversion, produits les plus commandés,
clients nouveaux et récurrents, provenance UTM et campagnes, paniers
abandonnés et récupérés, état des pixels et du flux. Données réelles
seulement : sans événement enregistré, les visites et la conversion sont
affichées « Inconnu », jamais zéro inventé.

## Admin Stockman

Suivi & stats ajoute les segments plateforme : boutiques en ligne, sans pixel,
sans produit publié, trafic sans commande, paniers abandonnés en attente, flux
à corriger, avec l'action conseillée par segment et les interrupteurs de
canaux. Ni identifiants de pixels ni audiences des commerçants.
