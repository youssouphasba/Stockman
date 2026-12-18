# Guide - Fournisseurs et commandes

## 1. Role du module

Le module Fournisseurs centralise les relations fournisseurs : annuaire manuel, bons de commande, suggestions de reapprovisionnement et marketplace B2B.

**Profils concernes** : `shopkeeper`, `staff`, `admin`, avec permission `suppliers`.

## 2. Acces

Barre laterale -> **Fournisseurs** -> **Mes fournisseurs**

## 3. Lecture de l'ecran

### Onglets

| Onglet | Contenu |
|--------|---------|
| Mes fournisseurs | Liste des fournisseurs enregistres manuellement |
| Bons de commande | Création et suivi des commandes fournisseurs, retours et avoirs, scan de facture. C'est le seul endroit des commandes fournisseurs : l'écran Commandes ne montre que les commandes clients en ligne. |
| Reapprovisionnement | Suggestions de reapprovisionnement |
| Pilotage | Analyse fournisseurs et classement |
| Marketplace | Recherche de fournisseurs B2B connectes |

### Onglet Mes fournisseurs
- Recherche par nom ou contact
- Cartes fournisseur avec nom, telephone, email et adresse
- Actions principales : ouvrir la fiche, modifier ou supprimer

### Fiche fournisseur

Trois sous-onglets principaux :
- **Performance** : score, produits lies, historique commandes, historique prix
- **Journal** : notes d'echange
- **Factures** : factures fournisseur et statut de paiement

### Onglet Bons de commande
- Formulaire de creation avec selection fournisseur, articles, quantites et prix
- PDF de commande telechargeable
- Detail commande avec actions de statut
- Reception partielle avec quantites recues et prix reel facture si necessaire

### Onglet Reapprovisionnement
- Suggestions basees sur l'historique de ventes et le stock
- Indication des ventes moyennes par jour pour aider a prioriser

## 4. Boutons et actions

| Bouton | Action | Effet |
|--------|--------|-------|
| Nouveau fournisseur | Ouvre le modal | Cree une fiche fournisseur |
| Nouvelle commande | Ouvre le modal | Cree un bon de commande |
| Export Excel | Onglet Pilotage | Exporte le classement fournisseur |
| Benchmark | Marketplace | Compare les prix d'un produit |
| Commander | Marketplace | Cree un bon de commande marketplace |

## 5. Mode hors ligne et synchronisation

Le comportement offline a ete fiabilise sur cet ecran.

- Les fournisseurs deja charges restent consultables depuis le cache local.
- Un fournisseur cree hors ligne apparait tout de suite dans la liste avec un badge **En attente**.
- La synchronisation evite maintenant de rejouer plusieurs fois la meme creation fournisseur au retour du reseau.
- Un changement de boutique ne supprime plus la file locale des fournisseurs deja en attente de synchronisation.
- Un bon de commande cree hors ligne apparait dans la liste des commandes avec un badge **En attente**.
- Un bandeau de synchronisation resume le nombre total d'elements encore a envoyer au serveur.
- Des modifications locales compatibles restent visibles jusqu'au retour du reseau.

### Limites a connaitre
- Le mode hors ligne n'est pas complet sur toute l'experience fournisseur.
- Les actions dependantes d'un service distant, d'une verification immediate ou d'un contenu non encore charge restent limitees sans connexion.

## 6. Filtres et recherche

- **Recherche** : nom, contact ou fournisseur
- **Region** : filtre marketplace
- **Periode** : 30j, 60j, 90j dans les vues de pilotage

## 7. Etats de l'interface

| Etat | Description |
|------|-------------|
| Chargement | Squelette anime |
| Liste vide | Message d'invitation a creer un premier fournisseur |
| Element en attente | Badge **En attente** sur une carte ou une ligne |
| Synchronisation en attente | Bandeau resumant les actions locales non encore envoyees |

## 8. Cas d'usage typiques

- **Ajouter un fournisseur** : cliquer sur **Nouveau fournisseur**, saisir les informations puis enregistrer.
- **Creer une commande** : cliquer sur **Nouvelle commande**, ajouter les articles et valider.
- **Continuer hors ligne** : creer une fiche fournisseur ou un bon de commande, puis laisser la synchronisation automatique finaliser l'envoi.
- **Comparer des prix** : ouvrir Marketplace puis lancer un benchmark.

## 9. Liens avec les autres modules

| Depuis | Vers | Action |
|--------|------|--------|
| Fournisseurs | Commandes | Les bons de commande structurent l'approvisionnement |
| Fournisseurs | Comptabilite | Les factures et achats influencent les charges |
| Fournisseurs | Stock | Les receptions mettent a jour les quantites et peuvent recalculer le CMP si le prix reel facture est renseigne |

## 10. Questions frequentes

| Question | Reponse |
|----------|---------|
| Quelle difference entre fournisseur manuel et marketplace ? | Manuel : vous creez la fiche vous-meme. Marketplace : le fournisseur vient du reseau B2B Stockman. |
| Comment savoir si une commande n'est pas encore envoyee au serveur ? | Elle porte un badge **En attente** et un bandeau de synchronisation peut apparaitre dans l'ecran. |
| Pourquoi un fournisseur ne se duplique plus apres la reconnexion ? | La synchronisation offline a ete verrouillee pour eviter de rejouer plusieurs fois la meme creation locale. |
| Le score fiabilite est-il automatique ? | Oui, il depend des donnees disponibles sur les delais, livraisons et completude. |
| Pourquoi la detection de doublons peut etre suspendue ? | Quand le quota IA mensuel est atteint, la detection de doublons se met en pause et un message d'information apparait dans l'ecran. |
| A quoi sert le prix reel facture dans une reception partielle ? | Il permet d'enregistrer un prix final different de celui de la commande pour que le stock et le CMP restent justes. |

## 11. Guide rapide integre

1. **Mes fournisseurs** : creez et retrouvez vos partenaires.
2. **Bons de commande** : preparez, partagez et suivez vos commandes.
3. **Reapprovisionnement** : utilisez les suggestions pour agir plus vite.
4. **Mode hors ligne** : reperez les badges **En attente** pour savoir ce qui reste a synchroniser.

## 8. Fiabilité des commandes fournisseurs

- Le prix d'une commande passée chez un fournisseur connecté vient de son catalogue publié, relu par le serveur au moment de la commande. Un produit en brouillon, masqué, supprimé ou appartenant à un autre fournisseur n'est pas commandable. Le minimum de commande et le stock disponible du fournisseur sont vérifiés.
- Une fiche fournisseur supprimée n'est plus commandable.
- Les statuts suivent un ordre strict, sans retour en arrière : en attente, confirmée, expédiée, puis réceptionnée par le commerçant. Chez un fournisseur connecté, c'est le fournisseur qui confirme et expédie ; le commerçant valide la réception.
- À l'expédition, le stock du catalogue fournisseur baisse des quantités expédiées, une seule fois.
- La réception n'ajoute le stock qu'une seule fois, même en cas de double appui ou de rejeu après une coupure réseau. En réception partielle puis finale, seul le reliquat entre en stock à la fin.
- Pour un nouveau produit créé à la réception, le commerçant saisit lui-même le prix de vente : aucun prix n'est inventé ni pré-rempli.
- Le profil public d'un fournisseur dans le marketplace ne montre que les informations nécessaires (nom, ville, catégories, zones de livraison, délais, note) : ni téléphone, ni adresse précise, ni mentions légales de facture.
- La messagerie n'est possible qu'entre un commerçant et un fournisseur en relation vérifiée (fiche liée active ou commande connectée).
- Si un fournisseur supprime son compte, son catalogue et son profil public sont retirés : ses produits ne sont plus commandables.

## 12. Relation et invitation du fournisseur

- Il n'y a qu'une seule invitation par fiche fournisseur. Son état est visible sur la fiche, sur mobile comme sur web : pas encore invité, invitation envoyée (avec la date limite du lien), invitation acceptée, invitation expirée, ou acceptée avec un compte en cours de vérification. Renvoyer une invitation remplace l'ancien lien, qui cesse de fonctionner.
- Aucun rattachement automatique : s'inscrire avec l'email ou le téléphone d'un fournisseur ne suffit pas. Le fournisseur doit d'abord vérifier son email ou son téléphone, puis accepter explicitement la demande de rattachement dans son tableau de bord. Il peut aussi la refuser ; elle ne lui sera plus proposée.
- Quand la fiche est rattachée, elle et le compte fournisseur ne font qu'un : une commande passée sur la fiche arrive directement dans le compte du fournisseur connecté, qui l'accepte ou la refuse avant de l'expédier. Connecter un fournisseur du marketplace rattache la fiche manuelle existante au lieu de créer un doublon.
- Les deux côtés sont prévenus à chaque étape : nouvelle commande, acceptation, expédition, livraison confirmée, annulation, nouveau message et nouvelle facture. Les notifications sont lisibles dans l'application et envoyées en notification push quand l'appareil est enregistré.

## 13. Clarté d'usage au Sénégal (FCFA)

- Le module fournisseurs est proposé au Sénégal, avec des prix en FCFA : aucun écran ne demande de SIREN, de SIRET ou de numéro de TVA.
- Le fournisseur démarre avec une checklist « Pour bien démarrer » : fiche, catalogue publié, photo des produits, Wave ou Orange Money seulement s'il le souhaite, rattachement à un commerçant, première commande. Chaque étape mène à l'écran utile.
- Le tableau de bord fournisseur montre des actions cliquables : commandes en attente depuis plus de 48 h, commandes à confirmer ou à expédier, messages non lus, factures non payées, prochaine étape de démarrage.
- Le catalogue et les réglages sont simplifiés : l'essentiel d'abord (nom, prix en FCFA, stock, unité, photo pour un produit ; nom de l'entreprise, téléphone, ville et zones de livraison pour la fiche), le reste est optionnel.
- Le détail d'une commande montre l'adresse et le téléphone de livraison figés à la commande, et la suite concrète après chaque statut, notamment après l'expédition : le fournisseur prévient de l'heure d'arrivée, le commerçant réceptionne et saisit ses prix de vente.
- Une ancienne commande en attente reste toujours visible, en tête de liste avec son âge, même avec un filtre de période de 30 jours.
- Le commerçant peut envoyer le bon de commande en texte depuis l'écran de la commande (partage, WhatsApp, email), en plus du PDF.
- Si deux fiches semblent être le même fournisseur (même email, même téléphone, même nom ou même compte connecté), une alerte explique pourquoi et propose de les fusionner en une seule fiche : commandes, produits liés, factures et historique suivent.
- Sur le web, le fournisseur retrouve les mêmes écrans que sur le mobile : catalogue, import du catalogue, commandes, messages, factures et réglages, avec le même vocabulaire. Le commerçant peut aussi modifier une fiche fournisseur sur le web.
