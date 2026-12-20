# Paiement des commandes en ligne

Dans une boutique en ligne Stockman, le client paie le commerçant directement, en une seule fois : le total comprend les articles et, si le client a choisi Denkma ou Boxtal, la livraison. Stockman ne reçoit et ne garde jamais cet argent. Il affiche au client le compte sur lequel payer, puis suit l'état du paiement.

## Régler les moyens de paiement

Le bloc « Paiement des commandes » se trouve dans Paramètres > Site e-commerce (Boutique en ligne sur mobile Starter), rubrique « Paiement ». Le commerçant y indique :

- **Wave** : son numéro Wave, le nom affiché dans Wave (le client le vérifie avant de payer) et, s'il en a un, le lien de paiement fourni par Wave Business ;
- **Orange Money** : son numéro Orange Money et le nom affiché ;
- **Accepter le paiement à la livraison** : désactivé par défaut, il n'existe que si le commerçant l'active. Activé, le client peut payer à la réception à domicile ou au retrait en boutique ; jamais en point relais ni avec Denkma, où personne n'encaisse pour le commerçant : ces commandes se paient avant le départ avec les autres moyens proposés par le commerçant ;
- **Réserver le stock dès la commande** (activé par défaut) et **Délai de paiement avant annulation** (24 heures par défaut, de 1 heure à 7 jours) : voir la section « Réservation du stock et expiration des commandes impayées ».
- **Autres consignes de paiement** : un texte libre facultatif (virement, espèces au retrait en boutique, délai de paiement).
- **Paiements en ligne Stripe** (boutiques de la zone euro, en euros, tous plans) : une carte séparée, « Paiements en ligne (Stripe) », permet d'ouvrir un compte Stripe Express au nom du commerçant. La vérification d'identité et le compte bancaire se font sur les pages sécurisées de Stripe. Le commerçant choisit ensuite ses moyens de paiement (carte, portefeuilles, moyens locaux de son pays ; prélèvement SEPA et Klarna en option, avec avertissements) : Stripe affiche au client les moyens activés. Le paiement en ligne n'apparaît sur la boutique que lorsque le compte est vérifié et l'option activée par le commerçant. L'argent est versé directement sur son compte Stripe : Stockman ne le détient jamais et ne prend aucune commission ; seuls les frais Stripe du commerçant, selon le moyen utilisé, s'appliquent. Déconnecter Stripe de Stockman retire le paiement en ligne de la boutique sans fermer le compte Stripe. Tant que le paiement en ligne n'est pas ouvert à tous, une boutique autorisée en pilote Stripe test depuis l'admin Stockman (fiche du compte, carte « Pilote Stripe (test) », superadmin uniquement) peut connecter Stripe en mode test uniquement : l'écran affiche « Mode pilote », aucun vrai paiement ne peut être encaissé, et les autres boutiques continuent de voir « bientôt disponible ». À l'ouverture réelle, le compte de test est archivé côté Stockman et l'inscription repart sur un compte Stripe réel.

Un moyen de paiement est proposé aux clients dès que son numéro est renseigné et enregistré avec « Enregistrer », bouton qui apparaît dès qu'une modification est en attente. Le commerçant peut renseigner Wave, Orange Money ou les deux. Sans aucun numéro, la boutique fonctionne comme avant : le client lit seulement les consignes écrites.

## Ce que voit le client

Dans le panier, le client choisit « Payer en ligne (Stripe) » (boutique de la zone euro ayant activé Stripe, proposé en premier), « Payer avec Wave », « Payer avec Orange Money » ou « Payer à la livraison », selon ce que la boutique propose. Pour le paiement en ligne, il paie sur la page sécurisée Stripe avec un moyen activé par la boutique, puis revient sur la boutique : la commande n'est envoyée au commerçant que lorsque Stripe confirme le paiement à Stockman par webhook, le retour sur la boutique ne suffit pas. Avant ce paiement, elle reste « en attente de paiement » : stock réservé, mais aucune notification au commerçant, aucun e-mail de commande, aucune expédition Denkma ou Boxtal. S'il abandonne le paiement, il peut réessayer depuis sa page de suivi, ou toucher « Modifier mon panier » : la commande impayée est annulée, le stock réservé et la promotion sont libérés, et ses articles reviennent dans le panier (quantités +/−, retirer un article et « Vider le panier » sont aussi possibles avant de commander). Une commande déjà payée, déclarée « J'ai payé » ou prise en charge par la boutique ne peut plus être modifiée ainsi ; sans paiement dans le délai, la commande expire, le stock est libéré et seul le client est prévenu de l'annulation. Après « Commander et payer », la page de paiement de sa commande s'affiche :

1. le total à payer, livraison comprise ;
2. le numéro Wave ou Orange Money de la boutique, avec « Copier le numéro », le nom du compte à vérifier et, si la boutique a donné un lien Wave, « Ouvrir Wave » ;
3. le bouton « J'ai payé », à toucher une fois le paiement envoyé.

La boutique est alors prévenue. Dès qu'elle confirme, la page du client affiche « Paiement confirmé par la boutique » toute seule. Si le client quitte la page pour payer dans l'application de son opérateur, il la retrouve en revenant sur la boutique, sur le même appareil. Un client qui a choisi le paiement à la livraison peut quand même payer tout de suite depuis cette page.

## Confirmer un paiement dans Stockman

Chaque commande en ligne affiche l'état de son paiement :

- « Paiement Wave attendu » ou « Paiement Orange Money attendu » : le client a vu le numéro et le montant ;
- « Le client dit avoir payé » : il a touché « J'ai payé » ; le commerçant reçoit une notification « Paiement à vérifier » ;
- « Paiement à la livraison » : le client paiera à la réception ;
- « Payée » : le commerçant a confirmé avoir reçu l'argent.
- « Paiement en ligne attendu » : le client n'a pas encore payé en ligne, ou son moyen (prélèvement SEPA notamment) est en attente de confirmation par Stripe ; « Payée en ligne » : Stripe a confirmé le paiement, la commande est confirmée automatiquement, sans bouton « Paiement reçu ».
- Une commande payée en ligne peut être remboursée en partie ou en totalité depuis Stockman ; le remboursement part du compte Stripe du commerçant et les frais Stripe du paiement d'origine ne sont pas automatiquement rendus. Pour annuler une commande payée en ligne, il faut d'abord la rembourser intégralement. En cas de litige du client auprès de sa banque, la commande l'indique et les justificatifs se déposent dans l'espace Stripe du commerçant.

Le commerçant vérifie sur son compte Wave ou Orange Money que l'argent est arrivé, puis touche « Paiement reçu ». Une commande nouvelle est confirmée du même geste, et le client qui a laissé son e-mail est prévenu. Si le client a choisi la livraison Denkma, le transport est réservé à ce moment ; l'enlèvement n'est demandé qu'au geste « Prête ». Une confirmation faite par erreur s'annule avec « Paiement confirmé par erreur », tant que la commande n'est pas livrée.

La commande suit les étapes dans l'ordre et ne propose qu'un seul geste à la fois : confirmer le paiement, confirmer la commande, la mettre « En préparation », la marquer « Prête », puis la livrer. Seules restent à côté les corrections (« Paiement confirmé par erreur ») et l'annulation. Si le client devait payer avant la livraison et ne l'a pas fait, Stockman le signale au moment de marquer la commande « Prête ».

## Questions fréquentes

- **Stockman prélève-t-il une commission sur ces paiements ?** Non. L'argent va directement du client au compte Wave ou Orange Money du commerçant, ou à son compte Stripe pour le paiement en ligne. Les frais éventuels sont ceux de l'opérateur ou de Stripe.
- **Le livreur Denkma encaisse-t-il la commande ?** Non. Le livreur transporte le colis ; le paiement des articles se fait toujours entre le client et le commerçant.
- **Le client dit avoir payé, mais rien n'est arrivé.** Ne confirmez pas le paiement. Contactez le client avec le numéro de la commande et vérifiez avec lui le numéro et le montant envoyés.
- **« Ce numéro Wave (ou Orange Money) n'est pas reconnu »** : saisissez le numéro comme dans l'application de l'opérateur, par exemple 77 123 45 67, ou au format international avec l'indicatif.
- **« Le lien de paiement doit être un lien Wave »** : seul un lien https du domaine wave.com est accepté ; laissez le champ vide si vous n'en avez pas.

## Règles par pays et par livraison

- Wave et Orange Money sont proposés aux boutiques du Sénégal (compte en XOF). Le paiement en ligne Stripe est proposé aux boutiques de la zone euro (compte en euros), quel que soit leur plan, une fois leur compte Stripe vérifié et l'option activée. Une boutique d'un autre pays garde sa boutique en ligne : le réglage n'affiche que les consignes de paiement écrites, que le client lit avant de commander.
- Une commande livrée par Denkma ne propose pas « Payer à la livraison » : le livreur Denkma n'encaisse jamais pour la boutique, le client paie donc avant le départ du colis.
- Une commande livrée par Boxtal à domicile (boutiques de France, en euros) conserve le paiement à la livraison si le commerçant l'a activé. En point relais, il est retiré et refusé par le serveur : personne n'encaisse pour le commerçant au point relais, le client paie avant le départ avec les moyens proposés par le commerçant (par exemple Stripe). Les frais de livraison payés par le client suivent les grilles du commerçant ; l'étiquette Boxtal est payée par le commerçant sur son compte Boxtal, Stockman ne supporte rien.
- Si le commerçant fait partir une commande dont le paiement n'est pas confirmé, la commande affiche « Expédiée sans paiement confirmé » jusqu'à « Paiement reçu ».
- À la livraison, la vente enregistrée reprend le moyen de paiement de la commande : Wave et Orange Money sont classés en paiement mobile, le paiement en ligne Stripe en carte, pas en espèces.
- Dès la création d'une commande, ses articles sont réservés : ils sortent du stock disponible tout de suite, pour qu'une vente en caisse ou une autre commande ne les prenne pas avant la livraison. La vitrine affiche donc le stock réellement disponible. La confirmation du paiement lève l'échéance ; la livraison convertit la réservation en vente sans seconde sortie. Si la commande est annulée, refusée ou expirée avant la livraison, les articles reviennent en stock.

## Réservation du stock et expiration des commandes impayées

Le stock est réservé dès la commande, par produit et par variante, de façon atomique : si deux clients commandent le dernier article en même temps, un seul obtient la commande, l'autre voit un message de stock insuffisant. Chaque commande affiche « Stock réservé », « Stock réservé jusqu'au … » ou « Expirée sans paiement ».

Une commande à payer avant la livraison (Wave, Orange Money, Stripe ou consignes du commerçant) qui reste impayée et non confirmée au-delà du délai réglé (24 heures par défaut) est annulée automatiquement : le stock est remis en vente, les limites de promotion consommées sont rendues, la livraison Denkma ou Boxtal éventuelle est annulée, et le commerçant comme le client (s'il a laissé son e-mail) sont prévenus. Par Stripe, le délai est de 2 heures maximum ; un paiement Stripe reçu après l'annulation est remboursé automatiquement au client.

N'expirent jamais automatiquement : le paiement à la livraison (le client paie à la réception), un paiement annoncé par le client avec « J'ai payé » (la réservation tient pendant la vérification du commerçant), une commande que le commerçant a confirmée ou mise en préparation, et un paiement Stripe en cours de confirmation différée (prélèvement SEPA). Pour garder une commande impayée plus longtemps, le commerçant la confirme. Le réglage se coupe dans « Paiement des commandes » : le stock ne sort alors qu'à la confirmation du paiement, comme avant, et les commandes affichent « Stock non réservé ».
- Livrer une commande dont le paiement n'est pas confirmé fait apparaître une question : « Le client a payé » enregistre la vente comme payée ; « Pas encore payé : vente à crédit » enregistre une vente à crédit, et le montant s'ajoute à la dette du client. Un « Paiement reçu » ultérieur solde cette dette, une seule fois.
- Dans Finances, la vue E-com affiche ces commandes dans « À encaisser » ; la vue Trésorerie les compte dans les créances clients.

- **Le commerçant ouvre sa boutique depuis Stockman (`preview=1`)** : cette visite est exclue des statistiques, mais la boutique reste réelle. Une commande passée depuis ce lien est une vraie commande, et « Commander et payer » ouvre automatiquement la page Stripe. Seul l’aperçu privé de l’éditeur d’apparence désactive commandes et paiements.

Retours Orange Money : le client boutique revient sur le site de la boutique, sur sa commande, avec le statut affiché ; le commerçant revient dans Stockman web sur l'écran d'origine (abonnement ou caisse) avec le statut. Le retour seul ne prouve pas le paiement : seul le webhook Orange Money confirme.
