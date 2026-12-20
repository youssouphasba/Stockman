# Boutique prête à vendre (bloc 4, 20 décembre 2026)

Objectif : une boutique ne part en ligne que lorsqu'elle peut réellement
vendre, et le commerçant voit en langage clair ce qui manque. Benchmark :
Shopify (statut de produit actif/brouillon, poids emballé qui détermine les
frais de port, liste de lancement avant ouverture).

## Liste « Prête à vendre » (serveur : `backend/ecommerce_readiness.py`)

Cinq points, calculés côté serveur, affichés mobile et web avec bouton
« Compléter » qui ouvre la bonne étape :

1. **Produits en ligne** : au moins un produit en ligne, prix > 0, stock > 0
   (variantes comprises).
2. **Paiement** : un moyen structuré (Stripe actif, Wave/Orange Money
   configurés au Sénégal, paiement à la livraison activé) ou des consignes
   de paiement écrites.
3. **Livraison** : livraison générique activée, Boxtal ou Denkma actif, ou
   consignes de livraison écrites.
4. **Conditions de vente** : page CGV activée avec un vrai texte.
5. **Coordonnées** : e-mail, téléphone, WhatsApp ou adresse saisis dans les
   réglages de la boutique.

La transition fermée → en ligne est refusée (422, message listant les
manques) tant que la liste est incomplète. Une boutique déjà en ligne
n'est jamais refermée par cette règle.

## Produits : En ligne / Brouillon

`online_status` ∈ {`online`, `draft`}, absent = `online` (compatibilité
des boutiques déjà ouvertes). Un brouillon reste vendable en caisse mais
invisible et non commandable en ligne. Réglable dans la fiche produit,
mobile et web.

## Politiques : « [À compléter] » non publiable

Un texte contenant un marqueur à compléter (`[À compléter]`, « à
compléter », TODO, XXX, lorem ipsum, `[…]`) ne peut pas être activé.
Une ancienne page activée avec un tel texte est masquée côté public sans
perdre le texte ni les autres pages.

## Commande client

- Nom + un moyen de contact obligatoire (téléphone ou e-mail ; l'adresse
  Boxtal complète vaut contact).
- Si les conditions de vente sont publiées, le client doit cocher
  « J'ai lu et j'accepte les conditions de vente » ; la commande stocke
  `terms_accepted_at` et `terms_version` (date de mise à jour des CGV).
- Le poids réel du panier (`total_weight_kg`) est calculé serveur.

## Poids Boxtal / Denkma : réel, jamais inventé

Ordre de priorité : poids réel du panier (produits pesés) > colis habituel
saisi par le commerçant > inconnu. Si le poids est inconnu, aucun prix de
livraison n'est deviné : message clair demandant de peser les produits ou
de saisir le colis habituel. Les anciens défauts (1 kg, 30×20×10) sont
retirés partout. Au-delà de la dernière tranche de la grille Boxtal, pas
de prix : le commerçant doit ajouter une tranche. Les devis publics
acceptent `?weight_kg=` indicatif (poids du panier) ; la commande
recalcule toujours le poids réel côté serveur.

## Frais Stripe chiffrés (France uniquement)

Relevés le 20 décembre 2026 sur stripe.com/fr/payments/pricing : carte EEE
standard 1,5 % + 0,25 €, premium 2,8 % + 0,25 €, britannique 2,5 % +
0,25 €, internationale 3,15 % + 0,25 €, SEPA 0,35 €, conversion +2 %.
Affichés mobile et web seulement pour une boutique française éligible,
avec note « votre compte peut différer, Stockman 0 % ». Aucun chiffre
deviné pour les autres pays.

## Promotions en langage clair

Sélecteurs produits/catégories à cocher par nom (aucun identifiant
technique), dates JJ/MM/AAAA (mobile) ou sélecteur date/heure (web),
résumé en une phrase. Le serveur refuse une promotion ciblant un produit
ou une catégorie qui n'existe pas dans la boutique. Étape « Promotions »
séparée, juste après Livraison, mobile et web.

## Statistiques : inconnu ≠ zéro

Conversion, panier moyen, taux panier → commande, paniers abandonnés et
avis valent `null` sans dénominateur et s'affichent « — », jamais 0.

## Navigation boutique

Menu « Boutique en ligne » toujours visible (web et mobile) avec état
En ligne / Hors ligne : Boutique prête à vendre, Commandes, Promotions,
Marketing, Statistiques, Voir le site.

## Non testé

Rendu réel Samsung et web, Boxtal/Denkma/Stripe réels, production.
Tests backend : `tests/test_bloc4_boutique_prete_a_vendre.py`.
