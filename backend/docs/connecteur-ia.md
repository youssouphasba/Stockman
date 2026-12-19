# Connecteur IA de Stockman (MCP/API)

Le commerçant peut autoriser un client IA, par exemple Claude, à travailler sur
**une seule boutique**. L'adresse à donner au client IA est affichée dans
**Réglages → Sécurité → Connexions IA** sur le web et dans **Réglages →
Sécurité → Connexions IA** sur mobile. En production, le serveur MCP distant est
`https://app.stockman.pro/api/mcp`.

## Ouverture

L'interrupteur plateforme est **fermé par défaut**. Le superadmin le règle dans
**Admin → Modules → Connexions IA (MCP/API)**. Tant qu'il est fermé, aucun client
ne peut s'enregistrer, obtenir un jeton ou appeler un outil. **Admin → Suivi &
stats** affiche seulement des agrégats : connexions actives, appels, écritures,
refus et erreurs sur 30 jours, sans donnée de commerçant.

N'ouvrir qu'après vérification en production sur une vraie boutique :
consentement, appel en lecture, écriture confirmée, journal, révocation et
refus après révocation.

## Autorisation du commerçant

Le client IA s'enregistre dynamiquement, puis envoie le commerçant sur l'écran
de consentement Stockman. Le commerçant se connecte avec le compte du
propriétaire ou d'un administrateur, choisit une boutique et peut retirer des
droits demandés avant d'autoriser.

L'autorisation suit OAuth 2.1 avec PKCE S256. Les jetons sont opaques, seuls
leurs empreintes SHA-256 sont conservées. Le jeton d'accès dure une heure ; le
jeton de renouvellement tourne à chaque usage et dure trente jours. La
réutilisation d'un ancien jeton de renouvellement révoque toute la connexion.
Le commerçant peut aussi révoquer immédiatement depuis son écran Connexions IA.

Droits séparés, en lecture et en écriture : produits, stock, commandes en
ligne, clients, résumé des ventes (lecture seule), textes publics de la
boutique et suivi Denkma si Denkma est réellement connecté à la boutique.

## Outils fermés

Il n'y a ni requête libre ni mutation générique. Les outils sont limités à :
rechercher et lire les produits, créer et modifier un produit, lire le stock,
enregistrer une quantité réellement comptée avec une raison, lister et lire les
commandes, changer leur statut selon les règles Stockman, rechercher, lire,
créer et modifier les clients, résumer les ventes, lire et modifier les textes
publics de la boutique, lire et actualiser le suivi Denkma.

Toute écriture exige `confirm=true`, donc la confirmation du commerçant dans
son client IA, et accepte une clé d'idempotence pour éviter une double écriture.
Les appels sont limités par connexion. Chaque appel est journalisé avec le
client, la boutique, l'outil, le résultat et les identifiants des objets
concernés, sans argument sensible ni secret.

Jamais accessibles : mots de passe, clés Stripe, Boxtal, WhatsApp ou
publicitaires, domaine et moyens de paiement de la boutique, données d'un autre
commerçant ou d'une autre boutique, fonctions superadmin.

Une API REST équivalente expose les mêmes outils fermés pour les clients IA qui
ne parlent pas MCP : `GET /api/ai-connector/tools` et
`POST /api/ai-connector/tools/{outil}`, avec le même jeton OAuth.

## Découverte pour les clients IA

- Ressource protégée : `/.well-known/oauth-protected-resource/api/mcp`
- Serveur d'autorisation : `/.well-known/oauth-authorization-server`
- Enregistrement dynamique : `POST /api/oauth/register`
- Autorisation : `GET /api/oauth/authorize`
- Jeton : `POST /api/oauth/token`
- Révocation : `POST /api/oauth/revoke`

*AI connector: the merchant authorizes an AI client for one shop only, with
separate read and write scopes, closed tools, confirmed writes, a call journal
and immediate revocation. The platform switch is closed by default.*
