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
- `NETIM_API_BASE_URL` : défaut `https://rest.netim.com/1.0`. Pour l'OTE, URL fournie
  dans NETIM Direct. Une URL http n'est acceptée qu'avec `NETIM_ALLOW_HTTP_OTE=1`.
- `NETIM_ENVIRONMENT` : `ote` par défaut, `production` seulement à l'ouverture.

Autoriser aussi l'adresse IP du serveur Stockman dans NETIM Direct si Netim l'exige.

## Endpoints

- `GET /ecommerce/site/domain/purchase` : état d'ouverture pour le pays du commerçant.
- `POST /ecommerce/site/domain/purchase/search` : recherche et prix par extension ouverte.
- `POST /ecommerce/site/domain/purchase` : gardé fermé ; même ouvert, refuse tant que
  la capture de paiement réelle n'est pas branchée, aucun montant prélevé.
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
4. Brancher la capture de paiement réelle (carte, Wave, Orange Money selon pays)
   et le remboursement automatique sur le moyen de paiement d'origine.
5. Écrans d'achat complets mobile et web, écran admin interrupteurs et file .sn,
   rappels de renouvellement 60/30/7 jours, facture détaillée, clause CGV.
6. Domaine existant : connexion automatique Domain Connect quand le fournisseur
   le permet, sinon enregistrements à copier déjà en place.
7. Ouvrir par pays et extension depuis l'admin, seulement après test réel complet.
