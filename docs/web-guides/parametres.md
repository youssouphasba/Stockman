# Guide - Parametres

## 1. Role du module

Le module Parametres permet de gerer le compte, la boutique active, les canaux d'alerte, les documents, les options de securite et certains reglages avances de l'organisation.

Profils concernes : administrateurs et utilisateurs autorises selon la section.

## 2. Acces

Barre laterale -> **Compte** -> **Parametres**.

## 3. Ce qui a change

Les reglages ont ete harmonises avec plusieurs ajustements recents :

- les sauvegardes importantes affichent un retour visuel explicite ;
- certains ecrans juridiques et pages annexes reviennent proprement vers Parametres ;
- les alertes et rappels ont ete regroupes dans une logique plus claire ;
- la synchronisation offline est mieux expliquee et plus fiable ;
- le test des notifications push remonte l'erreur reelle quand la configuration n'est pas correcte.

## 4. Sections principales

### Compte et application

Permet de regler :

- langue ;
- preferences generales ;
- informations du compte ;
- certains comportements de l'application.

Dans le selecteur de langue mobile, les langues sont maintenant affichees avec des pastilles texte stables comme `FR`, `EN` ou `AR`, afin d'eviter les caracteres corrompus ou les drapeaux mal rendus selon l'appareil.

Quand un compte a ete cree via Google sans passer par le parcours complet, l'application peut demander une etape de completion avant de rendre l'experience normale.

### Boutique active

Cette section regroupe les informations de la boutique actuellement selectionnee :

- identite ;
- caisse et materiel ;
- documents ;
- fiscalite ;
- connexions IA (Claude, ChatGPT, autre IA) ;
- informations pratiques ;
- contexte de travail courant.

### Organisation et pilotage

On y retrouve les reglages transverses :

- equipe ;
- modules visibles ;
- options de gestion plus avancees.

### Alertes et rappels

Cette zone centralise :

- canaux in-app ;
- push ;
- email ;
- destinataires utiles ;
- regles d'alerte par famille.

Les alertes tres proches sur le meme sujet sont desormais mieux regroupees pour reduire le bruit.

### Paiement en ligne Stripe (boutiques de la zone euro, en euros)

Les boutiques de la zone euro peuvent accepter le paiement en ligne sur leur boutique, quel que soit leur plan Stockman. L'activation crée un compte Stripe Express au nom du commerçant : c'est lui le vendeur, l'argent des commandes est versé directement sur son compte Stripe puis sur son compte bancaire. Stockman ne détient jamais ces fonds et ne prend aucune commission ; seuls les frais Stripe du commerçant s'appliquent.

- La vérification d'identité et les informations bancaires se font sur les pages sécurisées de Stripe, jamais dans Stockman.
- Le paiement en ligne n'apparaît sur la boutique que lorsque le compte Stripe est vérifié et que le commerçant a activé l'option.
- Le commerçant choisit ses moyens de paiement dans les paramètres (carte, portefeuilles, moyens locaux de son pays ; prélèvement SEPA et paiement différé Klarna en option, avec leurs avertissements : confirmation différée pour SEPA, frais plus élevés pour Klarna). Les frais de chaque moyen sont prélevés par Stripe ; Stockman prend 0 %. Stockman peut désactiver un moyen au niveau de la plateforme : il apparaît alors « Désactivé par Stockman » dans les paramètres, verrouillé, et n'est plus proposé aux clients, même si le commerçant l'avait choisi.
- L'espace Stripe (versements, remboursements, litiges) s'ouvre depuis les paramètres ; les remboursements partiels ou totaux peuvent aussi partir de la commande dans Stockman.
- Déconnecter Stripe de Stockman retire le paiement en ligne de la boutique, mais ne ferme pas le compte Stripe du commerçant.
- Au Sénégal, les paiements en ligne restent Wave et Orange Money : Stripe n'y est pas proposé. Stockman peut couper Wave ou Orange Money pour tous les commerçants depuis Admin → Modules → Wave et Orange Money : le moyen coupé disparaît partout (caisse, boutique, partage, addition), sans effacer la configuration du commerçant, qui réapparaît à la réactivation.

### Abonnement et facturation

Cette section permet de :

- consulter le plan ;
- verifier la devise et le pays de facturation ;
- relancer une recuperation d'abonnement si necessaire ;
- comprendre les limites liees au plan actif.

### Synchronisation

Le bloc de synchronisation aide a comprendre :

- si l'appareil est connecte ou non ;
- quelles actions restent en attente ;
- quels modules compatibles hors ligne seront renvoyes automatiquement.

Les actions offline deja en attente ne sont plus perdues lors d'un simple changement de boutique.

### Securite et donnees

On y trouve notamment :

- mot de passe ;
- biometrie ;
- export ;
- suppression de compte ;
- options sensibles de protection des acces.

## 5. Questions frequentes

| Question | Reponse |
|---|---|
| Pourquoi certains reglages sont en lecture seule ? | Selon le role, le plan ou la permission, certaines sections restent reservees aux administrateurs. |
| Comment savoir si une sauvegarde a bien fonctionne ? | Les reglages importants affichent maintenant une confirmation visuelle apres enregistrement. |
| Pourquoi le test push echoue parfois ? | Si Expo, FCM ou la configuration du terminal ne sont pas corrects, l'application affiche maintenant l'erreur reelle. |
| Est-ce qu'un changement de boutique efface mes actions offline ? | Non, la file locale deja en attente est preservee. |

### Livraison de la boutique et promotions

Dans l'étape « Livraison » de la boutique en ligne, la section « Livraison de
la boutique (zones, retrait, local) » règle vos propres zones (pays, régions,
villes, préfixes de code postal ; la plus précise gagne), vos tarifs (forfait,
poids, montant du panier), le franco de port saisi, le retrait et la livraison
locale, en plus de Boxtal et Denkma. La section « Promotions et codes promo »
règle codes et remises automatiques (dates, limites, minimum, produits ou
catégories, cumul explicite) et affiche le suivi : usage, remises, panier
moyen et modes de livraison. Le serveur recalcule tout à la commande.

### Comptes clients et avis produits

Dans l'étape « Comptes clients et avis » de la boutique en ligne : vos clients
se connectent par code e-mail sans mot de passe (compte créé à la première
connexion, historique des commandes passées avec cet e-mail, adresses,
favoris). Les avis produits (1 à 5 étoiles) sont modérés par vous avant
publication, sauf achats vérifiés si vous activez leur publication
automatique ; vous pouvez aussi réserver les avis aux achats vérifiés et
répondre publiquement à un avis.
