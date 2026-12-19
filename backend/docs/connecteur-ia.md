# Connecteur IA de Stockman (MCP/API)

Le commerçant peut autoriser un client IA, par exemple Claude, à travailler sur
**une seule boutique**. L'écran **Réglages → Sécurité → Connexions IA**, sur le
web comme sur mobile, présente trois cartes simples : **Claude**, **ChatGPT**
et **Autre IA**, chacune avec son état (Connecté / Non connecté), les
autorisations accordées et un bouton Déconnecter. Aucune adresse technique
n'est affichée au commerçant ordinaire : elle ne se trouve que dans la carte
« Autre IA », pour les utilisateurs avancés. En production, le serveur MCP
distant est `https://app.stockman.pro/api/mcp`.

## Parcours guidé Claude et ChatGPT

Le bouton **Connecter** d'une carte ouvre un parcours en trois étapes. Stockman
copie automatiquement l'adresse du connecteur et ouvre la bonne page ; le
commerçant colle l'adresse, puis Stockman s'ouvre pour choisir la boutique et
les droits. Ni Claude ni ChatGPT ne permettent une installation en un clic
depuis Stockman : chacun exige son collage et sa propre confirmation, et
l'écran le dit clairement.

- **Claude** (parcours officiel vérifié le 19 décembre 2026) : connecteur
  personnalisé par adresse, disponible sur les comptes Free, Pro, Max, Ultra,
  Team et Enterprise ; un seul connecteur personnalisé en compte gratuit. Sur
  Team et Enterprise, un responsable de l'organisation ajoute d'abord
  Stockman, les membres se connectent ensuite. Si Claude demande comment il
  s'identifie, choisir « Register automatically » : Stockman utilise
  l'enregistrement dynamique OAuth.
- **ChatGPT** (parcours officiel vérifié le 19 décembre 2026) : ajout depuis
  **Plugins** sur le web uniquement, jamais depuis l'application mobile
  ChatGPT. Selon le compte, la connexion peut être limitée à la lecture (Pro)
  ou réservée aux administrateurs de l'espace de travail (Business,
  Enterprise, Edu) ; si « Add custom MCP server » n'apparaît pas, le compte du
  commerçant ne permet pas les connecteurs MCP personnalisés, et l'écran le
  dit au lieu de promettre une connexion impossible.
- **Autre IA** : l'adresse MCP et l'API équivalente, pour un autre assistant
  ou pour la personne qui aide le commerçant.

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
