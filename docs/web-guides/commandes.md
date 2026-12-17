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
- annuler une commande.

## 4. Paiement et livraison

- « Paiement reçu » confirme la commande et réserve son stock.
- À la livraison d'une commande dont le paiement n'est pas confirmé, l'écran demande si le client a payé. Sinon, la vente est enregistrée à crédit et sera soldée au paiement.
- L'annulation libère le stock réservé.

### Paiement par carte Stripe (boutiques en France)

Quand la boutique a activé Stripe dans ses paramètres, le client peut payer par carte sur la page sécurisée Stripe. L'argent est versé directement sur le compte Stripe du commerçant : Stockman ne le détient jamais et ne prend aucune commission sur ce paiement ; seuls les frais Stripe du commerçant s'appliquent.

- Une commande payée par carte est confirmée automatiquement dès que Stripe confirme le paiement. Le retour du client sur la boutique ne suffit pas : tant que Stripe n'a pas confirmé, la commande reste « paiement par carte attendu ».
- Il n'y a pas de bouton « Paiement reçu » pour une commande par carte : la confirmation ne se fait pas à la main.
- Remboursement : depuis la commande payée par carte, vous pouvez rembourser tout ou partie du montant. Le remboursement part de votre compte Stripe vers le client ; les frais Stripe du paiement d'origine ne sont pas automatiquement rendus.
- Pour annuler une commande payée par carte, remboursez-la d'abord intégralement, puis annulez-la.
- En cas de litige (contestation du client auprès de sa banque), la commande l'indique et les justificatifs se déposent dans votre espace Stripe.

## 5. Questions fréquentes

| Question | Réponse |
|---|---|
| Où sont passées les commandes fournisseurs ? | Dans Fournisseurs, onglet Bons de commande, avec les retours, les avoirs et le scan de facture. |
| Pourquoi une action n'apparaît pas sur une commande ? | Cela dépend du statut courant, du paiement et des permissions. |
| Une commande livrée compte-t-elle dans le chiffre d'affaires ? | Oui, elle devient une vente E-com, payée ou à crédit. |
