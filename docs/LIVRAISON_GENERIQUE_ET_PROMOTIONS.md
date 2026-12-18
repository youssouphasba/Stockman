# Livraison générique et promotions

La boutique en ligne propose, en plus de Boxtal (France) et de Denkma
(Sénégal), la livraison propre du commerçant et des promotions jugées par le
serveur. Les trois modes coexistent : le client choisit dans le panier.

## Livraison générique

Réglages : boutique en ligne, étape « Livraison », section « Livraison de la
boutique (zones, retrait, local) », sur mobile et sur le web (Enterprise pour
écrire depuis le web, comme le reste des réglages boutique).

- **Zones** : pays (codes FR, SN…), régions, villes et préfixes de code
  postal. Chaque dimension renseignée doit correspondre, et la zone la plus
  précise qui couvre la destination propose ses tarifs : un préfixe postal ou
  une ville passe avant le pays entier. Exemple : une zone « Paris » (FR,
  ville Paris, préfixe 75) passe avant la zone « France » (FR).
- **Tarifs** : forfait, selon le poids (minimum et/ou maximum en kg) ou selon
  le montant du panier (minimum et/ou maximum). Un tarif au poids n'est
  proposé que si chaque article du panier a un poids saisi sur sa fiche
  produit ou sa variante : aucun poids n'est estimé.
- **Franco de port** : seuil saisi par le commerçant sur chaque tarif ou sur
  la livraison locale. Vide : jamais de livraison offerte par ce tarif. Le
  panier affiche « Plus que X pour la livraison offerte ».
- **Retrait en boutique** : mode distinct, nom, adresse, consignes et frais
  saisis (0 si gratuit).
- **Livraison locale** : mode distinct, villes ou préfixes de code postal,
  prix saisi, franco et panier minimum éventuels. Au Sénégal, la ville suffit ;
  en France, le préfixe de code postal suffit.
- Aucun montant n'est pré-rempli : prix, frais et seuils viennent toujours de
  la saisie du commerçant.

Le client indique ville, code postal, région et pays ; le serveur devis les
modes proposés et leurs prix. À la commande, le serveur recalcule tout et
refuse un mode qui n'est pas proposé pour la destination. Si la livraison
générique est activée, le client doit choisir un mode proposé (le sien,
Boxtal ou Denkma).

## Promotions

Réglages : même étape, section « Promotions et codes promo ».

- **Codes** : pourcentage, montant fixe ou livraison offerte, saisis par le
  client dans le panier. Un code invalide, terminé ou inéligible affiche un
  message clair et la commande ne part pas avec un code ignoré en silence.
- **Automatiques** : mêmes remises, déclenchées par un montant minimum du
  panier et/ou une quantité minimum, annoncées dans le panier.
- **Conditions** : dates de début et de fin, limite totale d'utilisation,
  limite par client (identifié par e-mail ou téléphone), panier minimum,
  quantité minimum, produits ou catégories concernés (identifiants ; vide :
  tout le panier). Le minimum porte sur les articles concernés.
- **Cumul** : par défaut, une promotion ne se cumule pas avec les autres. Le
  commerçant coche « Cumulable » pour l'autoriser ; le client garde toujours
  l'ensemble le plus avantageux, et un code éligible mais moins avantageux
  qu'une automatique non cumulable n'est pas consommé.
- **Prix barré** : saisi sur la fiche produit ou la variante, affiché barré à
  côté du prix de vente quand il le dépasse. C'est un affichage, pas une
  remise au panier.
- **Suivi** : usage de chaque promotion, remises totales, panier moyen, panier
  moyen avec promotion et commandes par mode de livraison, calculés depuis les
  commandes réelles. La remise est tracée sur la commande et dans la vente
  comptable à la livraison ; la livraison offerte ne réduit pas la vente.

Tous les calculs du serveur sont en centimes entiers. Wave et Orange Money
restent réservés au Sénégal et aux comptes configurés par le propriétaire,
inchangés par ce chantier.
