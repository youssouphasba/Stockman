# Livraison des commandes en ligne avec Boxtal

Boxtal permet aux boutiques de France (prix en euros) de faire livrer leurs commandes en ligne en point relais ou à domicile, avec les transporteurs proposés par Boxtal (Mondial Relay, Chronopost, Colissimo, Relais Colis, Colis Privé, UPS, DHL, FedEx, TNT, La Poste). Le commerçant expédie depuis son propre compte Boxtal : Stockman ne supporte rien et ne paie aucune étiquette, chaque étiquette est payée par le commerçant sur son compte Boxtal. La livraison Boxtal est ouverte à tous les plans Stockman, sans blocage d'écriture sur le web pour les plans Starter et Pro. Elle n'apparaît dans la boutique que si le commerçant l'a connectée, activée et entièrement configurée.

## Créer son compte Boxtal et le connecter

Il n'existe pas de création de compte Boxtal depuis Stockman. Le commerçant, guidé depuis Paramètres > Site e-commerce, rubrique « Livraison » :

1. crée son compte Boxtal sur boxtal.com ;
2. active le paiement différé sur son compte Boxtal, pour que les étiquettes soient débitées sur son compte ;
3. crée une application API v3 dans son espace Boxtal et récupère sa clé d'accès et sa clé secrète ;
4. colle ces deux clés dans Stockman et connecte Boxtal. Stockman teste la connexion, puis conserve les clés chiffrées ; elles ne sont jamais réaffichées, seul un indice des derniers caractères de la clé d'accès est visible.

La déconnexion efface les clés ; les réglages non secrets (adresse d'expédition, offres, grilles) sont conservés pour une reconnexion ultérieure.

## Configurer la livraison

Avant d'activer Boxtal, le commerçant renseigne :

- **l'adresse d'expédition** : nom, entreprise éventuelle, e-mail, téléphone, numéro et rue, code postal et ville, en France ;
- **le colis habituel** : poids et dimensions, qui servent au calcul des frais affichés au client, et sa catégorie de contenu, choisie dans la liste fournie par Boxtal ;
- **les offres proposées** : le catalogue compte 32 offres France (point relais et domicile : Mondial Relay, Chronopost, Colissimo, Relais Colis, Colis Privé, UPS, DHL, FedEx, TNT, La Poste). Le commerçant ne peut choisir que les offres activées par Stockman dans l'admin (section Modules, panneau « Offres de livraison Boxtal ») ; par défaut, seules les 7 offres initiales sont activées (relais Mondial Relay, Chrono Relais, Colissimo point de retrait, Relais Colis ; domicile Colissimo, Chrono 18, Mondial Relay). Une offre non activée est verrouillée dans ses réglages (« Non activée par Stockman ») et absente de sa vitrine, même s'il l'avait choisie ; son choix est conservé et ressert si Stockman la réactive. Les commandes déjà passées avec une offre ensuite coupée peuvent toujours être expédiées ;
- **ses grilles de prix** par mode de livraison (point relais, domicile) et par tranche de poids : ce sont les frais que le client paie à la boutique. Le prix réel de l'étiquette, payé par le commerçant chez Boxtal, peut différer de ces frais ;
- **un seuil de livraison offerte éventuel** : à partir de ce montant d'articles, les frais de livraison passent à zéro pour le client ;
- **le format d'étiquette** : A4 ou 10 × 15 cm.

## Ce que voit le client

Quand Boxtal est activé et configuré, le client choisit au panier une des offres du commerçant, avec ses frais calculés par Stockman d'après la grille et le colis habituel ; si le total des articles atteint le seuil de livraison offerte, les frais affichés à la commande passent à zéro. En point relais, il cherche un point proche de son code postal et le sélectionne ; à domicile, il saisit son adresse complète en France, avec son téléphone. Le paiement à la livraison reste proposé avec Boxtal, selon le réglage du commerçant : c'est lui qui expédie et qui encaisse, contrairement à Denkma dont le livreur n'encaisse jamais.

## Expédier, suivre, annuler, retourner

Dans le détail d'une commande livrée par Boxtal, une fois la commande confirmée, « Créer l'étiquette Boxtal » achète l'expédition sur le compte Boxtal du commerçant, avec le poids et les dimensions du colis habituel ou ceux saisis pour cette commande. L'étiquette est récupérée dès qu'elle est prête ; un second geste ne crée jamais une deuxième étiquette. Le suivi se met à jour par les événements Boxtal et par « Actualiser le suivi » ; quand le colis est livré, la commande passe à « livrée » et devient une vente, une seule fois. Avant le dépôt du colis, l'expédition peut être annulée ; annuler ou refuser la commande annule aussi son étiquette Boxtal. « Créer une étiquette de retour » génère une étiquette prépayée sur le compte du commerçant pour que le client lui renvoie le colis à son adresse, même si la commande avait été livrée en point relais.

## Messages fréquents

- « Boxtal refuse ces clés » : vérifiez la clé d'accès et la clé secrète de l'application API v3, puis reconnectez Boxtal.
- « Complétez l'adresse d'expédition et le colis habituel » : ces réglages sont obligatoires avant la première expédition.
- « Choisissez un point relais avant d'envoyer la commande » : le client n'a pas sélectionné de point relais.
- Étiquette pas encore prête : elle arrive par l'événement Boxtal ou en rouvrant l'étiquette depuis la commande quelques instants plus tard.

## Mode pilote sandbox (avant ouverture)

Tant que l'interrupteur serveur `BOXTAL_ENABLED` est fermé, Boxtal n'est proposé à aucun commerçant. Seule exception : la boutique test autorisée depuis l'admin (fiche du compte, carte « Pilote Boxtal (sandbox) », réservée au superadmin), la boutique du superadmin, ou une boutique inscrite dans la liste blanche serveur `BOXTAL_SANDBOX_PILOT_ACCOUNT_IDS`, peut connecter Boxtal en environnement **Test (sandbox)** uniquement, pour valider point relais, étiquette, suivi et webhook sans étiquette réelle. Les clés de production sont refusées dans ce mode, et aucun autre commerçant ne voit Boxtal. Le statut renvoie alors `sandbox_pilot: true` avec `platform_enabled: false`. La boutique test se connectant avec son compte propriétaire et non avec le compte superadmin, c'est la marque posée depuis l'admin sur son compte qui la reconnaît ; sans elle, son écran reste « bientôt disponible ».
