# Guide - Commandes clients

## 1. Rôle du module

Le module Commandes regroupe les commandes passées par vos clients sur votre boutique en ligne. Les commandes et les retours fournisseurs se trouvent dans le module Fournisseurs, onglet **Bons de commande** (voir `fournisseurs.md`).

Profils concernés : utilisateurs autorisés sur le périmètre stock.

## 2. Accès

Barre latérale -> **Commandes**.

## 3. Ce que l'écran permet

- suivre les commandes en ligne, avec leur statut et l'état de leur paiement ;
- voir pour chaque commande une seule « Prochaine étape » ;
- confirmer le paiement reçu, préparer, marquer la commande prête, puis la livrer ;
- expédier avec Denkma quand la livraison Denkma est active ;
- créer et imprimer l'étiquette Boxtal, suivre le colis, annuler l'expédition avant dépôt ou créer une étiquette retour quand la livraison Boxtal est active ;
- annuler une commande.

## 4. Paiement et livraison

- Le stock est réservé dès la commande : les articles sortent du disponible en caisse et sur la boutique, et la commande affiche « Stock réservé jusqu'au … » tant que le paiement n'est pas confirmé.
- Une commande à payer avant la livraison qui reste impayée au-delà du délai réglé dans Paramètres > Paiement des commandes (24 heures par défaut, 2 heures maximum par Stripe) est annulée automatiquement : le stock est remis en vente et vous êtes prévenu. Le paiement à la livraison, un paiement annoncé par le client et une commande que vous avez confirmée n'expirent pas ; confirmez une commande pour la garder plus longtemps.
- « Paiement reçu » confirme la commande et lève l'échéance de la réservation.
- À la livraison d'une commande dont le paiement n'est pas confirmé, l'écran demande si le client a payé. Sinon, la vente est enregistrée à crédit et sera soldée au paiement.
- L'annulation et le refus libèrent le stock réservé.

### Paiement en ligne Stripe (boutiques de la zone euro)

Quand la boutique a activé Stripe dans ses paramètres, le client peut payer en ligne sur la page sécurisée Stripe, avec les moyens que vous avez activés (carte et autres moyens proposés par Stripe dans votre pays). L'argent est versé directement sur le compte Stripe du commerçant : Stockman ne le détient jamais et ne prend aucune commission sur ce paiement ; seuls les frais Stripe du commerçant s'appliquent.

- Une commande payée en ligne est confirmée automatiquement dès que Stripe confirme le paiement. Le retour du client sur la boutique ne suffit pas : tant que Stripe n'a pas confirmé, la commande reste « paiement en ligne attendu ». Certains moyens, comme le prélèvement SEPA, confirment avec plusieurs jours de délai et peuvent encore être rejetés ensuite : n'expédiez pas avant la confirmation de Stripe.
- Il n'y a pas de bouton « Paiement reçu » pour une commande payée en ligne : la confirmation ne se fait pas à la main.
- Remboursement : depuis la commande payée en ligne, vous pouvez rembourser tout ou partie du montant. Le remboursement part de votre compte Stripe vers le client ; les frais Stripe du paiement d'origine ne sont pas automatiquement rendus.
- Pour annuler une commande payée en ligne, remboursez-la d'abord intégralement, puis annulez-la.
- En cas de litige (contestation du client auprès de sa banque), la commande l'indique et les justificatifs se déposent dans votre espace Stripe.

## 5. Questions fréquentes

| Question | Réponse |
|---|---|
| Où sont passées les commandes fournisseurs ? | Dans Fournisseurs, onglet Bons de commande, avec les retours, les avoirs et le scan de facture. |
| Pourquoi une action n'apparaît pas sur une commande ? | Cela dépend du statut courant, du paiement et des permissions. |
| Une commande livrée compte-t-elle dans le chiffre d'affaires ? | Oui, elle devient une vente E-com, payée ou à crédit. |

## Livraison et remises sur la commande

Une commande en ligne affiche le mode choisi (votre livraison, retrait,
livraison locale, Boxtal ou Denkma), ses frais après remise éventuelle, et
chaque promotion appliquée avec son code. Le total est celui recalculé par le
serveur ; à la livraison, la remise articles est tracée dans la vente
comptable.
