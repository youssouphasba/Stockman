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
- **ses grilles de prix** par mode de livraison (point relais, domicile) et par tranche de poids : ce sont les frais que le client paie à la boutique, les mêmes pour toutes les offres d'un mode. Le prix réel de l'étiquette, payé par le commerçant chez Boxtal, peut différer de ces frais : à côté de chaque offre, Stockman affiche donc le coût Boxtal HT de référence par tranche de poids quand il est public, et dans les grilles un avertissement non bloquant signale les tranches où les frais client sont inférieurs au coût HT estimé de l'offre choisie la plus chère du mode, avec la différence estimée à la charge du commerçant par colis. Le seuil de livraison offerte, volontaire, n'est jamais signalé ;
- **un seuil de livraison offerte éventuel** : à partir de ce montant d'articles, les frais de livraison passent à zéro pour le client ;
- **le format d'étiquette** : A4 ou 10 × 15 cm.

## Tarifs Boxtal de référence affichés au commerçant

Les coûts affichés dans les réglages (mobile et web) sont les tarifs publics Boxtal HT France vers France, grille relevée en novembre 2026 et confirmée le 13 décembre 2026, à réviser début janvier 2027 (hausses annoncées). Ils sont indicatifs : le prix réel prélevé sur le compte Boxtal du commerçant peut différer (options, dimensions, surcharges, contrat), et la comparaison oppose les frais client au coût HT estimé. Une section « Grille tarifaire Boxtal consultable » dans les réglages (mobile et web) présente un vrai tableau, offres activées par Stockman en lignes par mode (point relais, domicile) et tranches de poids en colonnes (≤ 0,25 / 0,5 / 1 / 2 / 5 / 10 / 20 kg, « — » quand le tarif n'est pas public à ce poids, tarif partiel affiché aux seules bornes connues), en plus des coûts écrits sous chaque offre, avec lien vers la grille officielle Boxtal en PDF (resource.boxtal.com/documents/tarifs/tarifs-boxtal.pdf, page boxtal.com/fr/fr/tarifs-expedition vérifiée le 18 décembre 2026 : Boxtal publie bien une grille officielle, mais pas de grille publique complète lisible offre par offre pour les 32 offres Stockman, d'où cette grille Stockman sourcée). Sources : boxtal.com/fr/fr/tarifs-expedition, boxtal.com/fr/fr/blog/2025/12/offres-transporteurs-ce-qui-change-en-2026, ecommerce.fr/livraison-logistique/boxtal-ou-packlink, ecommerce.fr/livraison-logistique/colissimo-pro, ecommerce.fr/livraison-logistique/mondial-relay-pro, lobstter.com/blogs/nos-partenaires-shopify/boxtal-expedition-multi-transporteurs-shopify.

Tarifs codés (HT, par tranche de poids maximal) : Mondial Relay point relais 3,04 € (0,25 kg), 3,14 € (0,5 kg), 3,51 € (1 kg), 4,90 € (2 kg) ; Chronopost Shop2Shop / 2Shop Direct éco 2,99 €, 3,10 €, 3,66 €, 4,63 € (mêmes bornes) ; Colissimo point de retrait 4,82 €, 5,00 €, 5,11 €, 6,16 € (2 kg), 8,95 € (5 kg) ; Colis Privé point relais 3,70 € (0,25 kg) et 4,26 € (1 kg), tarif public partiel, tranches intermédiaires inconnues et jamais interpolées ; Colissimo domicile sans signature 6,87 €, 7,73 €, 8,62 €, 10,49 € (2 kg), 12,54 € (5 kg) ; Colissimo domicile avec signature 7,92 €, 8,79 €, 9,67 €, 11,53 € (2 kg), 13,58 € (5 kg) ; Mondial Relay domicile 5,10 € (0,25 kg), 5,55 € (0,5 kg), 6,33 € (1 kg), 7,26 € (1,5 kg), 8,54 € (3 kg), 10,25 € (4 kg), 11,11 € (6 kg), 13,67 € (8 kg), 17,09 € (15 kg), 28,21 € (20 kg), d'après la grille officielle Boxtal 2026 (HT à confirmer, affiché comme HT indicatif).

Toutes les autres offres n'ont pas de grille publique par tranche : l'écran affiche « Tarif Boxtal non public » et aucun écart chiffré n'est estimé, y compris au-delà de la dernière tranche publique d'une offre tarifée (mention « tarif non public au-delà de X kg »). C'est notamment le cas de Chrono Relais (express Chrono Relais 13, à ne pas confondre avec Shop2Shop éco), de Chrono 18 et de Relais Colis, indiqué « indisponible actuellement » sur boxtal.com au 18 décembre 2026. Une offre verrouillée par Stockman ou non choisie par le commerçant ne déclenche aucun avertissement, et l'avertissement ne bloque jamais l'enregistrement des réglages.

## Ce que voit le client

Quand Boxtal est activé et configuré, le client choisit au panier une des offres du commerçant, avec ses frais calculés par Stockman d'après la grille et le colis habituel. Si le commerçant a sélectionné beaucoup de transporteurs, la vitrine ne montre pas une longue liste brute : les options sont regroupées par mode (point relais, domicile, le mode le moins cher d'abord, prix d'appel affiché), triées par prix croissant puis par rapidité qualitative (express, standard, économique, classement déduit du service, sans délai chiffré promis), trois options visibles par mode et le reste dépliable (« Voir les N autres transporteurs »), le choix en cours restant toujours visible ; si le total des articles atteint le seuil de livraison offerte, les frais affichés à la commande passent à zéro. En point relais, il cherche un point proche de son code postal et le sélectionne ; à domicile, il saisit son adresse complète en France, avec son téléphone. Le paiement à la livraison reste proposé avec Boxtal, selon le réglage du commerçant : c'est lui qui expédie et qui encaisse, contrairement à Denkma dont le livreur n'encaisse jamais.

## Expédier, suivre, annuler, retourner

Dans le détail d'une commande livrée par Boxtal, une fois la commande confirmée, « Créer l'étiquette Boxtal » achète l'expédition sur le compte Boxtal du commerçant, avec le poids et les dimensions du colis habituel ou ceux saisis pour cette commande. L'étiquette est récupérée dès qu'elle est prête ; un second geste ne crée jamais une deuxième étiquette. Le suivi se met à jour par les événements Boxtal et par « Actualiser le suivi » ; quand le colis est livré, la commande passe à « livrée » et devient une vente, une seule fois. Avant le dépôt du colis, l'expédition peut être annulée ; annuler ou refuser la commande annule aussi son étiquette Boxtal. « Créer une étiquette de retour » génère une étiquette prépayée sur le compte du commerçant pour que le client lui renvoie le colis à son adresse, même si la commande avait été livrée en point relais.

## Messages fréquents

- « Boxtal refuse ces clés » : vérifiez la clé d'accès et la clé secrète de l'application API v3, puis reconnectez Boxtal.
- « Complétez l'adresse d'expédition et le colis habituel » : ces réglages sont obligatoires avant la première expédition.
- « Choisissez un point relais avant d'envoyer la commande » : le client n'a pas sélectionné de point relais.
- Étiquette pas encore prête : elle arrive par l'événement Boxtal ou en rouvrant l'étiquette depuis la commande quelques instants plus tard.

## Mode pilote sandbox (avant ouverture)

Tant que l'interrupteur serveur `BOXTAL_ENABLED` est fermé, Boxtal n'est proposé à aucun commerçant. Seule exception : la boutique test autorisée depuis l'admin (fiche du compte, carte « Pilote Boxtal (sandbox) », réservée au superadmin), la boutique du superadmin, ou une boutique inscrite dans la liste blanche serveur `BOXTAL_SANDBOX_PILOT_ACCOUNT_IDS`, peut connecter Boxtal en environnement **Test (sandbox)** uniquement, pour valider point relais, étiquette, suivi et webhook sans étiquette réelle. Les clés de production sont refusées dans ce mode, et aucun autre commerçant ne voit Boxtal. Le statut renvoie alors `sandbox_pilot: true` avec `platform_enabled: false`. La boutique test se connectant avec son compte propriétaire et non avec le compte superadmin, c'est la marque posée depuis l'admin sur son compte qui la reconnaît ; sans elle, son écran reste « bientôt disponible ».
