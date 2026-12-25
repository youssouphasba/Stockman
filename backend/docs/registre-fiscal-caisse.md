# Registre fiscal inaltérable et conformité de la caisse

Dans Stockman (web et application mobile), chaque boutique dispose de son propre
registre inaltérable des ventes et des règlements, accessible dans
**Comptabilité → Registre des ventes**.

## Ce qui est scellé

- **Numérotation continue par boutique** (`owner_id`, `store_id`) : en
  multi-boutiques, chaque établissement possède sa propre série continue, son
  propre fuseau horaire et ses propres clôtures.
- **Ventes terminées, retours, annulations et règlements de dettes** : aucune
  écriture scellée n'est modifiée ni supprimée physiquement.
  - Un **retour produit partiel ou complet** crée une inscription inverse
    (`return`) en négatif, ventilée par taux de TVA et moyen de paiement.
  - Une **annulation directe** crée une inscription inverse (`cancellation`) sur
    le solde restant non retourné (aucune double déduction).
  - Un **règlement de dette client** est scellé (`debt_payment`) avec son moyen
    de paiement, hors chiffre d'affaires pour éviter tout double comptage. Son
    annulation passe par un marquage `cancelled` et une écriture inverse
    (`debt_payment_cancellation`), jamais par une suppression physique.
- **Chaînage cryptographique et signature HMAC** : chaque inscription est liée à
  la précédente par empreinte SHA-256 et signée via `FISCAL_LEDGER_SECRET`
  (obligatoire au démarrage en production).
- **Scellement bloquant** : si l'écriture au registre échoue, l'opération
  (vente, retour, annulation ou règlement de dette) est refusée et annulée afin
  qu'aucun ticket définitif ne soit émis hors registre.

## Mode formation explicite et tickets

- Le **mode formation** est activable explicitement sur la caisse (web et
  mobile). Les ventes d'exercice portent la mention
  **« TICKET FACTICE — MODE FORMATION »**, sont inscrites à `0,00` dans le
  registre (`training_count`) et ne modifient ni le stock réel ni le chiffre
  d'affaires.
- Pendant le guide interactif mobile, seule l'étape d'encaissement d'exercice
  envoie `is_training: true` : toute vraie vente encaissée ailleurs reste une
  vente réelle.
- **Réimpressions (`DUPLICATA N° X`)** : toute impression après l'original
  incrémente un compteur serveur (`POST /api/sales/{sale_id}/receipt-print`),
  affiche `DUPLICATA N° X` sur le ticket et journalise l'événement dans le JET.
- **Encaissements hors ligne** : la date réelle d'encaissement sur l'appareil
  (`offline_occurred_at`) est conservée à côté de la date serveur de scellement.
- **Mentions fiscales sur le reçu** : numéro séquentiel fiscal, extrait
  d'empreinte et ventilation HT / TVA / TTC par taux.

## Clôtures, journal technique (JET) et archivage

- **Clôtures automatiques** : chaque jour, mois et année terminés sont clôturés
  et chaînés entre eux, **y compris pour les périodes sans vente (clôture à
  zéro)**.
- **Ventilation TVA par taux** : chaque clôture détaille les bases HT, la TVA et
  le TTC par taux, ainsi que les moyens de paiement et les règlements de dettes.
- **Journal des événements techniques (JET)** : collection chaînée et signée
  traçant l'initialisation, les clôtures, les archives, les vérifications
  d'intégrité, les duplicatas, le mode formation, les changements de TVA, les
  synchronisations hors ligne, les annulations de règlements et la conservation
  après suppression de compte.
- **Archivage annuel automatique** : une tâche planifiée clôture les périodes
  échues et génère automatiquement les archives annuelles scellées.
- **Conservation légale** : 6 ans, y compris après suppression du compte
  utilisateur (`fiscal_retention`).

## Vérification et attestation individuelle

- **Vérifier l'intégrité** (`POST /api/fiscal/verify`) contrôle la continuité
  des numéros, les empreintes, les signatures HMAC, la concordance avec les
  ventes (y compris après retours partiels), les règlements de dettes, les
  clôtures et le JET.
- **Attestation fiscale** (`GET /api/fiscal/attestation`) génère le modèle
  officiel **BOI-LETTRE-000242** (article 286, I-3° bis du CGI, rétabli par la
  loi de finances pour 2026). Le bouton d'attestation s'affiche uniquement pour
  les établissements situés en France et dans les DOM-TOM. Les mentions légales
  de l'éditeur sont gérées directement dans **Admin → Légal** (repli sur les
  variables d'environnement `FISCAL_EDITOR_*`). Aucun identifiant éditeur n'est
  inventé : un champ manquant apparaît explicitement comme à compléter avant
  signature.

## Suivi et alertes Superadmin

- **Admin → Légal** : gestion et aperçu en un clic des mentions légales éditeur
  de l'attestation `BOI-LETTRE-000242`, état de la signature HMAC, état de la
  tâche automatique de clôture/archivage et compteurs globaux.
- **Alerte automatique `fiscal_incident`** (`Admin → Notifications → Réglages &
  Alertes`) : e-mail et notification push envoyés uniquement en cas d'échec de
  scellement en caisse (`503`), d'anomalie détectée lors d'une vérification
  d'intégrité ou d'erreur de la tâche automatique de clôture/archivage (les
  comptes de démonstration sont ignorés).
- **Fiche détail commerçant (`Admin → Utilisateurs`)** : résumé fiscal par
  boutique et bouton **Contrôler l'intégrité** à la demande.
