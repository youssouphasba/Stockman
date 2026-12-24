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
  HTTPS seulement, sans exception : toute URL http (OT&E compris), tout autre
  hôte et tout croisement OT&E/production sont refusés et le client Netim
  n'est pas créé. L'ancienne exception http a été retirée du code le
  24 décembre 2026 ; si elle traîne encore dans les variables Railway, la
  retirer aussi là-bas (sans effet, mais propre).
  L'OT&E renvoie parfois une réponse vide : session et lectures sont
  réessayées trois fois, jamais les écritures.
- `STOCKMAN_WAVE_MERCHANT_NUMBER` / `STOCKMAN_ORANGE_MONEY_MERCHANT_NUMBER` :
  comptes d'encaissement Stockman au Sénégal. Sans eux, Wave et Orange Money
  sont absents des moyens de paiement ; même configurés, ils ne sont pas
  affichés au client tant que l'encaissement n'est pas branché.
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
- `POST /ecommerce/site/domain/connect-auto` : Domain Connect signé RS256.
  Le domaine est d'abord enregistré dans Stockman, puis la découverte suit le
  protocole : TXT `_domainconnect`, `settings` du fournisseur, vérification
  que le fournisseur sert le modèle `stockman.pro/storefront`. Le lien
  d'application (sig en dernier paramètre, retour vers `app.stockman.pro`)
  n'est fabriqué que si le domaine est un domaine nu ou `www`, si aucune
  preuve de propriété `_vercel` n'est en attente, si le service et la clé de
  signature sont configurés et si le fournisseur est déclaré en production.
  Sinon repli manuel explicite (`fallback_reason`) sur les enregistrements à
  copier avec guide par fournisseur.
- `GET /admin/domains/netim/orders` : commandes, file de validation .sn,
  rappels de renouvellement dus (60/30/7 jours avant expiration).
- `POST /admin/domains/netim/orders/{id}/validation` : accord ou refus .sn,
  aucun paiement déclenché.
- `POST /admin/domains/netim/ote-test` : test d'achat complet OT&E depuis
  l'admin (bouton « Lancer le test d'achat », visible seulement en
  environnement test), argent fictif, refusé hors OT&E, vente inchangée.
- `GET/PUT /admin/domains/netim` : interrupteur global fermé par défaut, catalogue
  complet des 234 pays de l'inscription (`backend/domain_catalogue.py`, généré
  depuis `shared/countries.ts` par `scripts/generate_domain_catalogue.py`) en
  liste dépliable par pays avec recherche dans l'admin, ouverture par pays exact
  et extension (ccTLD du pays, .com.sn, génériques, ou autre extension choisie),
  frais de service par pays et extension plus frais par défaut d'extension,
  seuil d'alerte solde bas. Aucune extension ouverte par défaut, aucun prix
  registrar stocké : inconnu tant que Netim ne l'a pas renvoyé en direct, et
  sans prix connu il n'y a ni devis ni achat. Migration de l'ancienne grille
  FR/SN/INTL : FR/SN conservés, ouverture INTL jamais élargie aux autres pays
  (à rouvrir pays par pays), frais INTL devenu frais par défaut d'extension.

La logique d'achat et de renouvellement (`backend/ecommerce_netim.py`) capture le
paiement d'abord, enregistre ensuite, et rembourse automatiquement si
l'enregistrement échoue après paiement. Elle est testée avec réponses simulées.

## Reste avant ouverture

1. Alimenter le compte prépayé du montant choisi par Youssoupha.
2. Poser les identifiants API en stockage sécurisé et sur Railway, autoriser l'IP serveur.
3. Tester en OTE : session, recherche, prix, contact, enregistrement, renouvellement.
4. Compte Wave/Orange Money Stockman pour encaisser les commerçants du Sénégal
   (la carte Stripe est branchée ; Wave/Orange Money du commerçant ne peuvent
   pas encaisser pour Stockman). Le code ne les propose qu'au Sénégal et
   seulement si `STOCKMAN_WAVE_MERCHANT_NUMBER` /
   `STOCKMAN_ORANGE_MONEY_MERCHANT_NUMBER` sont posés, et pas avant que
   l'encaissement soit réellement branché.
5. Domain Connect (connexion DNS en 1 clic) : le code de signature est prêt,
   l'activation suit cet ordre, sans jamais poser le service seul (un lien non
   signé serait refusé, le modèle déclarant `syncPubKeyDomain`) :
   a. Pull Request du modèle `backend/docs/domain-connect/stockman.pro.storefront.json`
      sur `https://github.com/Domain-Connect/Templates` (linter officiel et
      liens de test Online Editor domaine nu + sous-domaine obligatoires).
   b. Clé privée RSA dans `DOMAIN_CONNECT_PRIVATE_KEY` sur Railway et
      `DOMAIN_CONNECT_SERVICE_ID=storefront`, puis clé publique en TXT
      `_dck1.stockman.pro` découpée `p=1/2/3,a=RS256,d=...` chez Cloudflare.
   c. Onboarding de chaque fournisseur (Cloudflare :
      `domain-connect@cloudflare.com`, modèle, nom complet de la clé publique,
      logo, proxy « DNS only » pour A et CNAME). Seulement quand un fournisseur
      confirme que le modèle est servi à tous ses clients, ajouter son
      identifiant à `DOMAIN_CONNECT_LIVE_PROVIDERS` (par exemple
      `cloudflare.com`) : c'est ce qui fait apparaître le bouton chez ses
      clients. Sans cela, repli automatique sur les enregistrements à copier.
6. Valider la clause CGV intermédiaire et la TVA de la facture par pays.
7. Ouvrir par pays et extension depuis l'admin, seulement après test réel complet.

Écrans livrés (vente toujours fermée) : achat mobile et web dans les
15 langues prises en charge (recherche, prix transparent ou prix registrar
inconnu sans montant, renouvellement, bientôt disponible tant que fermé,
titulaire avec pays parmi les 234 et téléphone international par indicatif
du pays, moyens de paiement du pays, commandes et facture coût + frais
séparés), admin catalogue 234 pays dépliable avec recherche, frais par pays
et extension, seuil solde bas, file .sn, rappels dus. Devise du devis :
celle du pays ou du compte si un taux EUR est connu, sinon EUR dit comme tel
(aucun taux inventé). Rappels 60/30/7 jours calculés côté serveur ; l'envoi
e-mail/WhatsApp des rappels reste à brancher sur les canaux existants.
Wolof et pulaar des nouvelles clés : formulations simples, relecture par un
locuteur natif à prévoir.
