# Variantes produit et galerie de photos

Bloc B de la couche commerciale : options (taille, couleur…), variantes avec
prix, stock, SKU, code-barres et photo, et galerie de photos par produit,
de la fiche commerçant (web et mobile) à la caisse et à la boutique en ligne.

## Comparaison officielle (consultée le 18 décembre 2026)

| Sujet | Shopify | WooCommerce | Wix Stores | Stockman |
| --- | --- | --- | --- | --- |
| Options par produit | 3 | Attributs globaux ou personnalisés, sans plafond comparable affiché | 6, 100 choix par option | **3** |
| Variantes par produit | 2 048 | Combinaisons des attributs | Combinaisons des options | **100** |
| Prix, stock, SKU, code-barres par variante | Oui, réglés par variante dès qu'il y a des variantes | Prix régulier requis par variation ; SKU propre ou repli sur le SKU produit ; stock par variation ou partagé au niveau produit | Oui, par variante (poids compris) | Oui ; prix ou coût laissé vide reprend celui du produit |
| Photos du produit | 250 médias | Image produit + galerie | 50 médias | **10 photos** |
| Photo de variante | 1 média par variante, choisi parmi les médias du produit | Image par variation | Médias liés à un choix d'option, pas à la combinaison | **1 photo par variante**, choisie dans la galerie du produit |

Sources officielles :

- Shopify, « Adding variants » : https://help.shopify.com/en/manual/products/variants/add-variants
- WooCommerce, « Variable products » : https://woocommerce.com/document/variable-product/
- Wix, « Adding product options » : https://support.wix.com/en/article/wix-stores-adding-product-options
- Wix, « Adding a physical product » : https://support.wix.com/en/article/wix-stores-adding-a-physical-product
- Wix, « About product options » : https://support.wix.com/en/article/wix-stores-about-product-options

## Choix Stockman et raisons des plafonds

- **3 options** comme Shopify : assez pour taille / couleur / matière, sans
  rendre la fiche illisible sur téléphone.
- **100 variantes** au lieu de 2 048 : la caisse et le mobile doivent rester
  rapides, et un commerçant de proximité dépasse rarement quelques dizaines
  de combinaisons. Le plafond est annoncé dans l'éditeur avant génération.
- **10 photos** au lieu de 250 ou 50 : les photos sont enregistrées dans la
  fiche produit (compressées, environ 800 px), pas dans un stockage média
  séparé. Dix photos couvrent une galerie de boutique sans alourdir chaque
  chargement de catalogue. Un stockage média dédié permettrait de relever ce
  plafond plus tard.
- **Photo de variante dans la galerie** (modèle Shopify) : pas de copie de
  photo par variante, la variante pointe vers une photo du produit. Si cette
  photo est retirée, la variante retombe sur la photo principale.
- **Stock du produit = somme des variantes**, toujours recalculé par le
  serveur. Le prix affiché du produit reste celui saisi par le commerçant ;
  s'il est à 0 et que des variantes ont un prix, le prix d'appel est le plus
  petit prix de variante. Aucun montant n'est inventé.
- **SKU et code-barres uniques** dans le produit et dans la boutique, comme
  le SKU produit, pour que le scan en caisse trouve la bonne variante.

## Compatibilité ascendante

- Un produit sans options ni galerie garde exactement son comportement :
  `image` reste la photo unique, les anciens clients lisent et écrivent
  comme avant.
- Les anciennes variantes « plates » (un nom libre, sans options) restent
  valables, vendables en caisse et en boutique, et peuvent être converties
  en options : une variante dont le nom correspond à une combinaison
  (« M / Rouge ») conserve prix, stock et codes lors de la génération.
- Un ancien client qui renvoie les variantes sans leurs valeurs d'options
  ne casse pas la fiche : le serveur retrouve les valeurs par identifiant.
  Un ancien client qui ne connaît que la photo unique remplace la galerie
  par cette photo, comme il le faisait avant.
- Le panier de boutique gardé sur l'appareil reste valable : un produit
  simple garde sa clé, une variante ajoute la sienne. Une ancienne ligne
  sans variante pour un produit qui en a désormais est abandonnée plutôt
  que devinée.
- La commande publique exige la variante quand le produit en a : refuser
  avec un message clair vaut mieux que vendre la mauvaise taille. Le prix
  et le stock de la variante sont revérifiés par le serveur à la commande,
  à la réservation et à la conversion en vente.

## Où c'est visible

- **Fiche produit web et mobile** : galerie (ajout, photo principale,
  retrait), éditeur d'options avec génération des combinaisons en conservant
  prix, stock, codes, photo et état « en vente » de chaque combinaison
  connue, tableau des variantes (stock, prix de vente et d'achat, SKU,
  code-barres, photo, en vente ou non).
- **Boutique en ligne** (Stockman Basic et modèles à sections) : prix
  « à partir de » quand les variantes ont des prix différents, bouton
  « Choisir » qui ouvre la fiche, choix des options avec valeurs
  indisponibles barrées, galerie en miniatures, prix, stock et photo de la
  variante choisie, ligne de panier par variante.
- **Caisse web et mobile** : toucher un produit à variantes ouvre le choix
  de la variante (prix et stock de chacune), ligne de panier séparée par
  variante, scan du SKU ou du code-barres d'une variante qui l'ajoute
  directement, `variant_id` envoyé à la vente. Le serveur revérifie prix,
  coût et stock de la variante et décrémente son stock.
- **Tableau de bord commerçant** (web et mobile) : produits à variantes,
  nombre de variantes, ruptures, variantes en stock faible et variantes les
  plus vendues sur 30 jours, quand le produit a des variantes.
- **Admin plateforme** : agrégats seulement (produits avec variantes,
  variantes au total, produits avec options, produits avec galerie), aucun
  détail par commerçant ou par produit.
- **Commandes et ventes** : la variante s'affiche sur les lignes de commande
  en ligne, le détail de vente, le reçu et les retours.

## Limites connues et restant

- Modifier la quantité d'une variante dans la fiche ou par les endpoints
  variantes ne crée pas de mouvement de stock tracé (comportement
  préexistant des variantes plates). Les entrées et sorties tracées par
  variante existent dans les mouvements de stock ; les brancher sur
  l'éditeur de fiche est un chantier séparé.
- Un ancien client de caisse qui n'envoie pas `variant_id` vend le produit
  parent comme avant : le total baisse sans décrémenter de variante, jusqu'à
  la mise à jour de l'application. La nouvelle caisse exige le choix.
- Pas de poids ni de dimensions par variante (Wix les propose) : la
  livraison Boxtal continue de travailler au niveau produit.
- Pas d'attributs globaux réutilisables entre produits (WooCommerce) ni de
  médias liés à un choix d'option (Wix) : les options sont déclarées par
  produit.
- Les produits au poids ou au volume gardent leur vente fractionnée au
  niveau produit ; combiner vente au poids et variantes n'est pas proposé
  dans l'éditeur.
