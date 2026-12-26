# Exports comptables normés (FEC & SYSCOHADA), Factur-X et balances poids-prix (EAN-13)

Cette documentation couvre les fonctionnalités comptables et d'encaissement rapide disponibles sur le web et sur l'application mobile Stockman.

## 1. Exports comptables normés (Comptabilité → Export comptable)

L'export affiché s'adapte automatiquement au pays et à la devise de la boutique :
- **France et DOM-TOM** (`FR, GP, MQ, GF, RE, YT, PM, BL, MF`) : **FEC DGFiP (.txt)** en format principal + classeur Excel PCG (`.xlsx`).
- **Zone OHADA / UEMOA / CEMAC** (`SN, CI, ML, BF, BJ, TG, NE, GW, CM, GA, CG, TD, CF, GQ, GN, KM, CD`) : **SYSCOHADA Révisé** en Excel 3 onglets (`.xlsx`) et CSV (`.csv`). Les avertissements s'adaptent au pays (`NINEA` au Sénégal, identifiant fiscal ou `RCCM` ailleurs en zone OHADA).
- **Autres pays** : **Journal comptable standard** neutre (Excel 3 onglets + CSV), sans mention SIREN ni NINEA. Un lien discret *Autre norme comptable / Changer de norme* permet si nécessaire de basculer manuellement.

Les écritures sont générées en **partie double** avec un contrôle automatique strict **Débit = Crédit** par numéro d'écriture (`EcritureNum`) et pour l'ensemble du fichier. Les tickets en mode formation (`is_training`), les commandes rejetées et les règlements de dettes annulés sont automatiquement exclus.

### FEC — Fichier des Écritures Comptables (DGFiP, France)
- Format réglementaire **art. A.47 A-1 du LPF** : **18 colonnes** séparées par des tabulations (`\t`), encodage **UTF-8 sans BOM**, dates au format `AAAAMMJJ`, décimales avec virgule (`,`), aucun montant négatif.
- Nommage automatique conforme : `{SIREN_9_chiffres}FEC{AAAAMMJJ}.txt` (si le SIREN n'est pas encore renseigné dans *Réglages → Documents*, `000000000` est utilisé avec un avertissement explicite dans l'aperçu).
- Journaux générés : `VT` (ventes, annulations et retours), `CA` (caisse espèces), `BQ` (banque, carte, virement, Stripe et mobile money), `AC` (achats fournisseurs et charges).
- Ventilation de la TVA collectée par taux (`445710`).

### SYSCOHADA Révisé (Sénégal, UEMOA & zone OHADA)
- Comptes standards adaptés (`701000` ventes de marchandises, `443100` TVA facturée, `571000` caisse, `521000` banque, `521200` monnaie électronique / mobile money, `601000` achats de marchandises, `401100` fournisseurs, `411100` clients).
- **Excel (.xlsx)** en 3 onglets mis en forme : *Journal SYSCOHADA*, *Balance Générale* (Débit, Crédit, Solde Débiteur, Solde Créditeur) et *Synthèse & TVA*.
- **CSV (.csv)** en UTF-8 avec BOM et séparateur point-virgule (`;`), prêt pour Excel et les logiciels comptables locaux.

### Personnalisation du plan comptable
Depuis l'application web, le bouton **Plan comptable (PCG / SYSCOHADA)** permet à l'expert-comptable d'adapter chaque numéro de compte (3 à 12 caractères alphanumériques) pour la boutique active.

## 2. Facturation hybride Factur-X (PDF/A-3 + XML EN 16931)

Chaque facture ou avoir synchronisé peut être téléchargé au format hybride **Factur-X (profil EN 16931)** depuis la fiche facture web (**Factur-X (PDF/A-3)** et **XML CII**) ou depuis l'historique des factures sur mobile (bouton bouclier vert).

- Le fichier XML structuré **`factur-x.xml`** (norme UN/CEFACT CII, validé par schéma XSD officiel EN 16931) est intégré dans le PDF.
- Les avoirs utilisent le code type **`381`** avec montants positifs conformément à la norme EN 16931 et citent la facture d'origine.
- Un **contrôle de complétude** signale les champs recommandés manquants (SIREN vendeur, adresse vendeur ou client, SIREN du client professionnel) sans jamais inventer de donnée.
- Stockman génère gratuitement le document Factur-X conforme ; pour la transmission automatisée B2B en France, le commerçant peut le déposer sur sa Plateforme Agréée (ex-PDP).

## 3. Lecteur de codes-barres et balances poids-prix (EAN-13 préfixes 20 à 29)

Dans *Réglages → Boutique → Matériel de caisse* (web et mobile), deux cartes distinctes facilitent la configuration :

### Lecteur de codes-barres (USB / Bluetooth)
- Un interrupteur dédié permet d'activer le mode **Lecteur** par défaut dès l'ouverture de la caisse (enregistré automatiquement).
- **Sur le web** : le bouton pilule **Lecteur** active la capture globale rapide des lecteurs de codes-barres clavier (USB / Bluetooth) sans avoir à cliquer dans la barre de recherche, avec un retour sonore optionnel (bip désactivable) et un bandeau de confirmation non bloquant.
- **Sur mobile** : le bouton **Lecteur** ouvre une barre dédiée prête pour un lecteur Bluetooth / USB sans afficher le clavier virtuel sur Android.

### Balances poids-prix
- Activez la carte **Balances poids-prix** uniquement si vous vendez des articles pesés avec étiquette imprimée (boucherie, primeur, épicerie en vrac).
- Choisissez un format prêt à l'emploi (**France / Europe — EUR**, **FCFA sans centimes**, ou **Code article à 4 chiffres**), puis vérifiez une vraie étiquette grâce au testeur en direct.
- Les réglages techniques (vérification de la clé de contrôle EAN-13 et tableau détaillé des préfixes **20 à 29** sur le web) sont rangés dans **Options avancées**.
- En caisse, la correspondance exacte sur SKU / code-barres garde la priorité ; sinon, Stockman décode l'étiquette balance, retrouve le produit par son code article (PLU) et l'ajoute directement au panier **sans ouvrir la fenêtre de saisie manuelle**.
