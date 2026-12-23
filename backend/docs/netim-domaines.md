# Domaines Netim — intégration préparée, vente fermée

Compte revendeur Netim accessible, solde prépayé 0 € au 23 décembre 2026.
Aucun paiement, aucune alimentation, aucun domaine acheté par cette intégration.

## Modèle

- Domaine au coût registrar + frais de service Stockman affichés séparément.
- Domaine créé au nom du commerçant après paiement, aucun stock.
- Branchement et HTTPS automatiques via la connexion de domaine existante.
- Renouvellement géré, prix de renouvellement affiché dès l'achat.
- Expiration : retour automatique à l'adresse Stockman gratuite.
- .sn : file de validation avec justificatif, aucun paiement avant accord.

## Variables d'environnement (Railway, jamais dans le code ni le chat)

- `NETIM_RESELLER_ID` : identifiant revendeur (NETIM Direct > Préférences > API - DAS - OTE).
- `NETIM_API_PASSWORD` : mot de passe API/DAS, différent du mot de passe du compte.
- `NETIM_API_BASE_URL` : optionnelle. Sans elle, `NETIM_ENVIRONMENT=ote` vise
  `https://oterest.netim.com/1.0` et `production` vise `https://rest.netim.com/1.0` :
  les identifiants test ne partent jamais vers la production.
  `http://oterest.netim.com` est normalisé en https ; une autre URL http
  n'est acceptée qu'avec `NETIM_ALLOW_HTTP_OTE` à `1`, `true`, `yes` ou `on`.
  L'OT&E renvoie parfois une réponse vide : session et lectures sont
  réessayées trois fois, jamais les écritures.
- `NETIM_ENVIRONMENT` : `ote` par défaut, `production` seulement à l'ouverture.

Autoriser aussi l'adresse IP du serveur Stockman dans NETIM Direct si Netim l'exige.

## Endpoints

- `GET /ecommerce/site/domain/purchase` : état d'ouverture pour le pays du commerçant.
- `POST /ecommerce/site/domain/purchase/search` : recherche et prix par extension ouverte.
- `POST /ecommerce/site/domain/purchase` : gardé fermé par l'interrupteur admin.
  Ouvert : validation préalable des coordonnées du titulaire (prénom, nom, e-mail,
  téléphone, adresse, code postal, ville), devis transparent, commande `domain_orders`,
  session Stripe Checkout ponctuelle (moyen existant du produit). L'enregistrement
  Netim ne part qu'après le webhook `checkout.session.completed` (verrou atomique
  `pending_payment -> registering`, metadata `kind=domain_purchase`), remboursement
  automatique sur le moyen d'origine si l'enregistrement échoue, puis branchement
  Stockman et création automatique des enregistrements DNS dans la zone Netim.
  .sn : file de validation, aucun paiement avant accord admin.
  Wave et Orange Money du commerçant ne peuvent pas encaisser pour Stockman :
  un compte Wave/Orange Money Stockman reste à brancher pour le Sénégal.
- `GET /ecommerce/site/domain/purchase/orders` : commandes du commerçant,
  facture détaillée (coût registrar et frais séparés), rappels dus, clause CGV.
- `POST /ecommerce/site/domain/connect-auto` : Domain Connect, détection via
  l'enregistrement TXT `_domainconnect` (DNS over HTTPS). Lien d'application
  seulement si `DOMAIN_CONNECT_SERVICE_ID` est déclaré auprès des fournisseurs ;
  sinon repli sur les enregistrements à copier avec guide par fournisseur.
- `GET /admin/domains/netim/orders` : commandes, file de validation .sn,
  rappels de renouvellement dus (60/30/7 jours avant expiration).
- `POST /admin/domains/netim/orders/{id}/validation` : accord ou refus .sn,
  aucun paiement déclenché.
- `POST /admin/domains/netim/ote-test` : test d'achat complet OT&E depuis
  l'admin (bouton « Lancer le test d'achat », visible seulement en
  environnement test), argent fictif, refusé hors OT&E, vente inchangée.
- `GET/PUT /admin/domains/netim` : interrupteur global fermé par défaut, ouverture par
  pays et extension (.com, .fr, .sn, .com.sn), frais de service par extension et pays,
  seuil d'alerte solde bas.

La logique d'achat et de renouvellement (`backend/ecommerce_netim.py`) capture le
paiement d'abord, enregistre ensuite, et rembourse automatiquement si
l'enregistrement échoue après paiement. Elle est testée avec réponses simulées.

## Reste avant ouverture

1. Alimenter le compte prépayé du montant choisi par Youssoupha.
2. Poser les identifiants API en stockage sécurisé et sur Railway, autoriser l'IP serveur.
3. Tester en OTE : session, recherche, prix, contact, enregistrement, renouvellement.
4. Compte Wave/Orange Money Stockman pour encaisser les commerçants du Sénégal
   (la carte Stripe est branchée ; Wave/Orange Money du commerçant ne peuvent
   pas encaisser pour Stockman).
5. Déclarer le service Domain Connect Stockman auprès des fournisseurs :
   soumettre `backend/docs/domain-connect/stockman.pro.storefront.json` via une
   Pull Request sur `https://github.com/Domain-Connect/Templates`, puis poser
   `DOMAIN_CONNECT_SERVICE_ID=storefront` sur Railway. Sans cela, repli
   automatique sur les enregistrements à copier avec guide par fournisseur.
6. Valider la clause CGV intermédiaire et la TVA de la facture par pays.
7. Ouvrir par pays et extension depuis l'admin, seulement après test réel complet.

Écrans livrés (vente toujours fermée) : achat mobile et web (recherche, prix
transparent, renouvellement, bientôt disponible tant que fermé, commandes et
facture), admin interrupteurs par pays/extension, frais, seuil solde bas,
file .sn, rappels dus. Rappels 60/30/7 jours calculés côté serveur ; l'envoi
e-mail/WhatsApp des rappels reste à brancher sur les canaux existants.
