# Base de Connaissances Stockman — Guide Complet pour l'Assistant IA

Ce document est la référence principale de l'assistant IA. Il couvre toutes les fonctionnalités de l'application Stockman avec des procédures étape par étape, des réponses aux questions fréquentes et des précisions techniques.

---

## 0. Contrôle de version mobile

À l’ouverture de l’application mobile, Stockman vérifie automatiquement s’il existe une version plus récente et propose alors de la télécharger.

### Détection automatique

- Les applications à partir de la version 1.0.26 interrogent directement le store : Google Play indique si une version plus récente est installable sur l’appareil, l’App Store donne la version publiée. Elles vérifient aussi au retour au premier plan.
- Les applications jusqu’à la version 1.0.25 ne savent pas interroger le store : elles comparent leur version à la dernière version envoyée par le serveur. Le serveur la détecte seul : sur iOS, il lit la version publiée sur l’App Store ; sur Android et iOS, il retient la plus haute version ouverte au cours des 60 derniers jours par au moins 3 appareils distincts hors équipe Stockman. Ce seuil évite qu’un build de test installé sur un ou deux téléphones déclenche la fenêtre chez tout le monde. La détection est recalculée toutes les 10 minutes.

### Annonce depuis l’administration (secours)

Si la détection n’a pas encore vu une nouvelle version (par exemple juste après sa publication), l’équipe Stockman peut l’annoncer dans le panneau **Mises à jour mobiles** : plateforme, numéro de version et message facultatif de la fenêtre. Le serveur retient la plus haute des deux versions, détectée ou annoncée. Tout appareil en version plus ancienne affiche la fenêtre à sa prochaine ouverture. Une annonce peut être retirée.

- **Facultative** (par défaut) : la fenêtre **Nouvelle version disponible** propose « Mettre à jour » ou « Plus tard ». Une version reportée n’est pas reproposée à chaque ouverture ; une nouvelle version déclenche une nouvelle proposition.
- **Obligatoire** : la version annoncée devient la version minimale. En dessous, un écran bloquant remplace l’application avec le seul bouton « Mettre à jour » ; l’application reste inaccessible tant que la mise à jour n’est pas faite. À utiliser seulement quand la version est disponible pour tous sur le store.
- Le message est commun à Android et à iOS ; laissé vide, le message par défaut s’affiche.

### Comportement utilisateur

- Android ouvre la fiche Google Play de l’application ; iOS ouvre la fiche App Store.
- Si le store ou le serveur est inaccessible, l’application continue de fonctionner sans afficher de fausse alerte.

### Configuration backend

`/api/settings/app-version` fournit l’activation, les éventuelles versions minimales, le message, les liens des stores et la dernière version connue (`android_latest_version`, `ios_latest_version`). Les variables `APP_ANDROID_MIN_VERSION`, `APP_IOS_MIN_VERSION`, `APP_FORCE_UPDATE`, `APP_UPDATE_MESSAGE`, `APP_ANDROID_UPDATE_URL`, `APP_IOS_UPDATE_URL`, `APP_ANDROID_LATEST_VERSION` et `APP_IOS_LATEST_VERSION` servent de valeurs de départ ; ce qui est enregistré depuis l’administration les remplace.

Le même panneau envoie aussi une notification push facultative aux installations enregistrées pour la plateforme choisie. Elle ouvre directement la fiche du store.

La vérification utilise un module natif. Les versions déjà installées ne le contiennent pas : son activation nécessite un nouveau build Android et iOS. Une mise à jour OTA seule ne peut pas ajouter ce code natif.

Lorsqu’un utilisateur authentifié ouvre l’application mobile, celle-ci transmet au backend la version installée et la plateforme. Dans **Admin > Utilisateurs**, la colonne **Version mobile** et la fiche utilisateur affichent séparément Android et iOS, avec la date de dernière remontée. Les anciennes versions d’installations push restent visibles lorsqu’elles sont associées sans ambiguïté à un compte ; sans donnée remontée, l’interface indique **Non remontée**.

---

## 0 bis. Guide de démarrage (application mobile)

- Le propriétaire d'un commerce reçoit un guide de démarrage, proposé une seule fois sur l'application mobile : à l'inscription, ou à la prochaine ouverture de l'application pour un compte existant qui n'a encore aucun produit. Les comptes qui ont déjà des produits, les membres d'équipe, les comptes de démonstration et les restaurants ne le reçoivent pas.
- Le guide est guidé pas à pas et animé : un voile léger couvre l'écran, qui reste visible, sauf la zone à toucher (onglet, bouton ou champ). Un cadre lumineux glisse d'une zone à la suivante pour montrer où toucher, une bulle explique l'élément et la consigne sans jamais masquer la zone, et une barre indique la progression (Produits, Caisse, Compta, Clients). Quand le clavier s'ouvre, le champ à remplir remonte automatiquement à l'écran. Une saisie incorrecte fait trembler la bulle avec un message, et l'utilisateur réessaie.
- Étapes : présenter la barre des onglets en bas de l'écran, puis créer un produit d'exercice un par un (nom, prix d'achat, prix de vente, quantité), créer d'autres produits par import de texte, voir le scan en lot, l'import CSV et l'import catalogue, faire une vente en Caisse (produit au panier, client créé depuis la Caisse, encaissement en espèces, reçu), lire le chiffre d'affaires, la marge et les ventes récentes dans la Compta, puis la fiche du client et ses achats dans l'onglet Clients.
- Les produits, le client et la vente créés pendant le guide sont des données d'exercice : ils ne sont jamais envoyés au catalogue partagé et sont supprimés à la fin, avec leurs mouvements de stock, l'historique de prix, les alertes et le journal d'activité. Le commerçant peut garder le produit créé un par un s'il est réel : son stock est alors rétabli.
- À la fin, trois choix : « Ajouter mes vrais produits », « Reprendre mes données (ancien logiciel, Excel, cahier) », qui ouvre la reprise des données décrite à la section 1 bis, ou « Je veux de l'aide pour créer mes produits », qui ouvre une demande d'assistance déjà remplie. La carte d'accueil du guide annonce cette reprise. Le lien « Passer » permet de quitter le guide après confirmation ; les données d'exercice sont aussi supprimées.
- Si l'application est fermée pendant le guide, il reprend à la dernière étape enregistrée. À l'étape « Ajouter au panier », la Caisse rouvre automatiquement la liste Produits.
- Suivi par l'équipe Stockman (tableau de bord admin web) : la Vue d'ensemble montre combien de commerçants ont le guide à faire, en cours, terminé ou passé, le taux de réussite, la durée médiane et les étapes où ils s'arrêtent. La fiche d'un client affiche l'état de son guide et sa dernière étape, avec un bouton « Relancer le guide » : le commerçant le refait depuis le début à sa prochaine ouverture de l'application. Dans le Support, un filtre isole les demandes d'aide envoyées depuis la fin du guide.

Les guides contextuels des écrans sont distincts du guide de démarrage. Utilisez la flèche de retour ou **Suivant** pour changer d’étape, ou balayez horizontalement. Sur un petit écran, faites défiler le texte de l’étape verticalement : les boutons restent en place. La croix ferme le guide à tout moment.

### Vérification du téléphone sur mobile

- Sur l'écran de vérification du téléphone, l'envoi du code par SMS démarre automatiquement. La réouverture de l'écran pendant l'envoi reprend la même demande, sans envoyer de deuxième SMS.
- L'écran affiche que le code est envoyé uniquement lorsque l'envoi est confirmé. En cas d'échec réel, l'utilisateur peut choisir « Recevoir le code par e-mail ».
- Les numéros saisis avec l'indicatif pays déjà préfixé (ex. 220... alors que +220 est sélectionné) sont automatiquement nettoyés pour éviter un indicatif doublé.
- Les relances WhatsApp produit/vente ne partent jamais tant que la vérification du compte n'est pas terminée, et le message de bienvenue n'est envoyé qu'une seule fois par numéro.
- Si un commerçant demande son code sur WhatsApp (« Envoie mon code », « code OTP »), Stockman Pro répond automatiquement dans la fenêtre de 24 h (en renvoyant un code e-mail valable 10 minutes si le compte attend une validation par e-mail, ou en guidant la vérification SMS dans l'application).

## 1. Importation de Produits (CSV / Excel)

Sur mobile, le catalogue s'affiche sans attendre les catégories, les analyses ou les données fournisseurs. Pendant un changement de filtre, les commandes de recherche et de tri restent accessibles.

### Comment importer des produits ?
L'importation permet d'ajouter des centaines de produits en masse depuis un fichier CSV ou Excel, sans les saisir un par un.

**Étapes :**
1. Aller dans l'onglet **Produits**
2. Sur mobile, ouvrir **Ajouter** en haut de la liste ou appuyer sur **Ajouter un produit** si l'écran affiche **Aucun produit**. Choisir ensuite **Import CSV**. Sur le web, ouvrir **Créer / importer**, puis choisir **Importer un CSV**.
3. Sélectionner votre fichier CSV ou Excel (taille max : 5 Mo)
4. Si le fichier vient de Shopify, Odoo ou WooCommerce, Stockman détecte la source et mappe automatiquement les colonnes exportées vers les champs produits Stockman
5. Pour les autres fichiers CSV, l'IA analyse les colonnes et peut transformer le template vers les champs Stockman avant l'import si elle identifie le nom du produit avec suffisamment de confiance
6. Vérifier et ajuster le mapping des colonnes uniquement si la source n'a pas été reconnue ou si l'IA n'est pas assez sûre
7. Les champs **obligatoires** sont : `name` (nom du produit)
8. Les champs **optionnels** sont : `sku`, `quantity`, `purchase_price`, `selling_price`, `description`, `unit`, `min_stock`, `category_id`, `image`
9. Cliquer sur **Lancer l'importation**
10. Un résumé affiche le nombre de produits importés et les erreurs éventuelles

**Formats acceptés :** CSV (virgule `,` ou point-virgule `;`). Pour un fichier Excel (`.xlsx`, `.xlsm`, `.xlsb`, `.xls`), OpenDocument (`.ods`), TSV, PDF, photo, texte libre ou dictée vocale, l'écran bascule automatiquement vers **Reprendre mes données** (section 1 bis).
**Encodages supportés :** UTF-8, UTF-8 BOM, Latin-1, CP1252 (les accents français sont gérés automatiquement)

**Migrations sans mapping manuel :**
- Shopify, WooCommerce, Odoo, Loyverse, SumUp, Zettle, Square, Hiboutik, Wave Business / Orange Money : détection automatique des intitulés de colonnes (et regroupement des variantes produits, images HTTPS, TVA, code-barres EAN et code PLU dans **Reprendre mes données**).

**Noms de colonnes reconnus automatiquement :**
- Nom du produit : `name`, `NOM`, `Désignation`, `Désignation Article`
- SKU / Référence : `sku`, `SKU`, `Référence`, `Ref #`
- Quantité : `quantity`, `stock`, `QTE`
- Prix d'achat : `purchase_price`, `prix_achat`, `Prix Achat`
- Prix de vente : `selling_price`, `prix_vente`, `Prix Vente`
- Unité : `unit`
- Stock minimum : `min_stock`

**Règles de validation :**
- Les prix négatifs sont refusés
- Les quantités négatives sont refusées
- Les prix supérieurs à 999 999 999 sont refusés
- Une ligne avec un nom manquant est ignorée (erreur signalée)
- Un même SKU/code-barres ne peut pas être utilisé par deux produits actifs dans la même boutique
- Un mouvement de stock initial est automatiquement créé pour chaque produit importé avec une quantité > 0

**Erreurs courantes et solutions :**
- "Nom du produit manquant" → vérifier que la colonne nom est bien mappée
- "Fichier trop volumineux" → réduire le fichier à moins de 5 Mo
- "Type de fichier non autorisé" → utiliser uniquement CSV ou Excel
- "Code-barres déjà utilisé dans cette boutique" → corriger le SKU dans le fichier ou dans la fiche produit existante
- Caractères spéciaux (é, à, ç) mal affichés → sauvegarder le fichier en UTF-8 depuis Excel

---

## 1 bis. Reprendre ses données d'un ancien logiciel ou d'un cahier

Un commerçant qui arrive d'un autre logiciel, d'un fichier Excel/OpenDocument ou d'un cahier ne repart pas de zéro : il reprend ses **produits** (avec variantes, codes-barres, TVA, PLU et images), ses **fournisseurs**, ses **clients** (dettes, avoirs, points de fidélité, adresse), son **historique de ventes** et ses **dépenses**. La trésorerie de départ ne passe pas par un fichier : elle se saisit dans la Compta (**Argent disponible** > **Définir le solde de départ**, voir section 7).

### Où se trouve la reprise des données ?
- **Produits** : mobile (**Ajouter** > **Ajouter à partir de mon site** ou **Reprendre mes données**), web (**Créer / importer** > **Ajouter à partir de mon site** ou **Reprendre mes données**). Si un fichier `.xlsx`, `.xlsm`, `.xlsb`, `.xls`, `.ods` ou `.pdf` est choisi dans **Import CSV**, il bascule automatiquement vers l'assistant complet.
- **Boutique en ligne / Nom de domaine** : avant ou pendant le transfert d'un nom de domaine existant (**Réglages** > **Boutique en ligne** > **Nom de domaine**), un encart **Importer les produits de ce site** préremplit l'adresse pour alimenter le stock avant de basculer les DNS.
- **À l'inscription commerçant** (mobile, web et finalisation Google/Apple) : juste après **Secteur d'activité**, Stockman demande **« Vous avez déjà un site web ? »** (hors restaurant et fournisseur). Si **Oui**, le commerçant saisit son adresse (`https://…`) et la préparation du catalogue (produits, catégories, variantes, photos et collections) démarre **en arrière-plan dès la création du compte**, sans jamais bloquer l'inscription ; une bannière sur **Accueil** et **Produits / Stock** ouvre l'aperçu prêt à valider (rien n'est enregistré sans validation). Si **Non**, Stockman affiche immédiatement **« Stockman vous offre ce site gratuit ! »** avec l'aperçu personnalisé **`<nom-de-boutique>.stockman.pro`** (synchronisé automatiquement avec le stock et personnalisable en quelques clics).
- **Clients (CRM)** : bouton **Reprendre clients & dettes** (web) ou **Reprendre** (mobile) dans l'en-tête et dans l'état vide.
- **Compta** : bouton **Reprendre ventes & dépenses** (web) ou **Reprendre** (mobile) dans l'en-tête.
- **Réglages** : section **Sécurité, légal et données** (web) ou **Données et suppression** (mobile).
- **Guide de démarrage** : bouton **Reprendre mes données (ancien logiciel, Excel, cahier)**.
- **Mode concierge administrateur** : depuis le tiroir de détail d'un commerçant dans l'administration Stockman (périmètre `accounts` ou superadmin), l'équipe peut importer des données à la place du commerçant dans la boutique choisie. Chaque lot porte la trace de l'administrateur (`concierge_admin_email`).
- Côté commerçant, seul le **propriétaire du compte** voit l'entrée et peut lancer une reprise.

### Quels fichiers et entrées sont acceptés ?
- **Site web existant** : saisissez l'adresse `https://…` de votre boutique (hébergée ailleurs ou en cours de transfert). Stockman reconnaît automatiquement **Shopify** (`/products.json` et `/collections.json`), **WooCommerce** (`/wp-json/wc/store/v1/products`) et la plupart des sites structurés via leur plan du site (`robots.txt` / `sitemap.xml`), les données Schema.org JSON-LD (`Product`, `ProductGroup`, `BreadcrumbList`) et OpenGraph. Si le site bloque l'analyse automatique (protection anti-robot ou CAPTCHA), Stockman ne contourne pas la protection et propose d'importer un export CSV ou Excel.
- Excel **`.xlsx`**, **`.xlsm`**, **`.xlsb`** (classeur binaire Excel), **`.xls`** (classeur binaire BIFF8, XML SpreadsheetML et tableaux HTML `.xls`), **OpenDocument `.ods`**, **CSV**, **TSV**, **TXT**, **PDF** et **photos** (page de cahier, état imprimé, capture d'écran). **25 Mo** maximum par fichier et jusqu'à **50 000 lignes** par tableau (les gros brouillons sont découpés automatiquement en segments dans la base pour éviter toute limite de taille). Les bandeaux de titre et les en-têtes fusionnés ou répartis sur deux lignes sont reconnus et combinés automatiquement (ex. « Prix » + « Achat » / « Vente »).
- **Texte libre et dictée vocale** : possibilité de coller un texte (messages WhatsApp, Notes) ou de dicter à la voix (micro navigateur ou mobile via `/api/ai/voice-to-text`), analysé sans jamais inventer les valeurs manquantes.
- **Modèle Excel vierge téléchargeable** : bouton **Télécharger le modèle Excel** (5 onglets stylés : Produits, Fournisseurs, Clients, Ventes, Dépenses — en-têtes uniquement, aucune donnée fictive).
- **Guides d'export en 3 étapes** intégrés pour Loyverse, SumUp, Zettle, Square, Shopify / WooCommerce et Cahier / WhatsApp.

### Comment se déroule une reprise ?
1. Choisir jusqu'à 10 fichiers/photos d'un coup, télécharger le modèle Excel, ou saisir/dicter du texte.
2. Stockman reconnaît automatiquement la source exportée (**Loyverse**, **SumUp**, **Zettle**, **Square**, **Hiboutik**, **Shopify**, **Odoo**, **WooCommerce**, **Wave Business**, **Orange Money**) grâce aux intitulés de colonnes. Les captures d'écran et PDF sont lus par l'IA.
3. Pour chaque tableau, vous pouvez : changer le type (`Produits`, `Fournisseurs`, `Clients`, `Ventes`, `Dépenses`, `Ignorer`), ajuster le mappage de colonnes, filtrer **Lignes à corriger uniquement** (y compris au-delà de la ligne 100), **modifier / supprimer / ajouter** des lignes, charger les pages suivantes, ou **ajouter d'autres fichiers/photos/textes** au même lot.
4. Toucher **Importer**. L'ordre d'enregistrement est : **produits**, **fournisseurs**, **clients**, **ventes** (reliées aux produits et clients), puis **dépenses**.
5. Un compte rendu récapitule les créations, mises à jour, doublons ignorés et erreurs éventuelles. Rien n'est enregistré avant **Importer**.

### Comment sont repris les produits ?
- Champs reconnus : nom (obligatoire), SKU/référence, code-barres EAN, quantité en stock, prix d'achat, prix de vente, prix barré (`compare_at_price`), poids (`weight_kg`), catégorie et sous-catégorie (créées automatiquement si besoin), unité, stock minimum, TVA (`0–30 %`), code PLU, photo principale et galerie (jusqu'à 10 photos par produit), description, statut en ligne, et variantes (`variant_name`, `option1_name`/`value`, `option2_name`/`value`, `option3_name`/`value` — jusqu'à 3 options et 100 variantes par produit).
- **Import depuis un site web** : les produits importés alimentent directement le **stock unique Stockman** (caisse et boutique en ligne partagent `db.products`). Les photos externes sont **rapatriées durablement en WebP** dans la bibliothèque interne Stockman (sans compter dans la limite de 60 bannières du site) pour éviter tout lien cassé après un transfert de domaine, avec correspondance photo par variante (`image_index`). Les collections e-commerce sont créées automatiquement si l'option **Créer aussi les collections e-commerce** est activée. La plupart des sites ne publiant pas le stock exact, une quantité initiale configurable (1 par défaut pour les articles en stock, 0 pour les ruptures) est appliquée.
- Les lignes partageant le même identifiant produit (`Handle`) sont regroupées en un produit multi-variantes.
- **Doublons** : choix entre **Ignorer les doublons** (par défaut) et **Mettre à jour les existants** (stock, prix, TVA, photo, PLU, etc., avec sauvegarde préalable pour restauration lors d'une annulation). En mode mise à jour, l'option **Ne pas écraser les quantités en stock** préserve les quantités déjà suivies en boutique et sur chaque variante.
- **Enrichissement codes-barres gratuit** : bouton **Enrichir par codes-barres** interrogeant d'abord le catalogue Stockman puis les bases ouvertes Open Food Facts / Open Beauty Facts / Open Products Facts (nom, catégorie, photo — aucun prix n'est jamais inventé).
- Les lignes « Total » sont ignorées et les quantités fractionnaires sont acceptées.

### Comment sont repris les fournisseurs ?
- Un tableau de fournisseurs est reconnu à ses colonnes (nom, téléphone, e-mail, adresse, contact, produits fournis, conditions de paiement, délai de livraison, solde dû à l'ouverture, notes) ou au nom de sa feuille (« Fournisseurs », « Suppliers »…).
- Les doublons déjà présents dans la boutique sont ignorés.
- À l'annulation de l'import, un fournisseur rattaché à une commande fournisseur depuis l'import est conservé.

### Comment sont reprises les ventes ?
- Champs reconnus : date (obligatoire, jour/mois/année ou format ISO, avec ou sans heure, heure dans une colonne séparée acceptée), numéro de ticket ou de facture, article, quantité, prix unitaire, montant, coût, mode de paiement (espèces, Mobile Money, carte, virement, crédit), client.
- Les lignes d'un même ticket forment une seule vente. Sans numéro de ticket, les lignes de la même minute et du même client forment une vente ; sans heure, chaque ligne est une vente. Un cahier de recettes par jour (date + montant) donne une vente « Ventes reprises » par jour.
- Les ventes gardent leur date d'origine et comptent dans le **tableau de bord**, la **Compta** (chiffre d'affaires, marge, avec le prix d'achat du produit rattaché), les statistiques et les **prévisions de l'IA**. Elles portent la mention « Reprise » dans la liste des ventes.
- Elles **ne modifient pas le stock** (le stock de départ vient du fichier produits), **ne peuvent être ni annulées ni facturées**, n'ont **pas de ticket** et **n'entrent pas dans le registre de caisse** : elles n'ont pas été encaissées avec Stockman.
- Sont rejetées avec leur raison : date absente, illisible ou dans le futur, montant absent, montant ou quantité négatifs (retours et avoirs ne sont pas repris). Les lignes de total sont ignorées.
- Une vente déjà reprise par un import précédent n'est pas créée une deuxième fois : réimporter le même fichier est sans risque.
- Une vente dont l'article n'existe pas dans le catalogue compte dans le chiffre d'affaires mais pas dans les statistiques par produit.

### Comment sont repris les clients, leurs dettes et leurs avoirs ?
- Un tableau de clients est reconnu à ses colonnes (nom, téléphone, e-mail, adresse, dette ou solde, « reste à payer », date de la dette, avoir client, points de fidélité, notes, catégorie) ou au nom de sa feuille (« Clients », « Débiteurs », « Dettes », « Crédit »).
- Un **cahier de dettes** qui cite plusieurs fois le même client (même téléphone ou même nom) donne un seul client : ses dettes sont additionnées et la date retenue est celle de la plus ancienne.
- **Doublons** : choix entre **Ignorer les doublons** (par défaut) et **Mettre à jour les existants** (avec sauvegarde avant modification pour restauration à l'annulation).
- **Soldes négatifs (avances clients)** : par défaut, ils ne sont pas repris et sont signalés. Une option explicite **Convertir les soldes négatifs en avoirs clients** permet de les importer dans le solde créditeur (`credit_balance`).
- La dette reprise devient la dette du client (« Dette reprise ») et compte dans les créances de la Compta. Les ventes reprises portant le même nom de client sont reliées à sa fiche sans doubler la dette.
- À l'annulation de l'import, un client qui a acheté en caisse ou remboursé depuis est gardé.

### Comment sont reprises les dépenses ?
- Un tableau de dépenses est reconnu à ses colonnes (date, montant, catégorie, nature ou poste, libellé ou motif, numéro de pièce) ou au nom de sa feuille (« Dépenses », « Charges », « Frais »…).
- Champs : date et montant (obligatoires), catégorie, libellé, numéro de pièce.
- Chaque dépense est rangée dans les catégories de la Compta (loyer, salaires, transport, marchandise, électricité, eau, internet, autre) d'après des mots-clés, puis par l'IA pour les libellés restants. Une catégorie propre au commerçant (« Publicité », « Impôts »…) est gardée telle quelle et ajoutée à sa liste de catégories.
- Les dépenses gardent leur date d'origine et comptent dans la Compta (charges et bénéfice net).
- **Achats de marchandise** : repris dans la catégorie « marchandise ». Ils sont visibles dans la Compta mais ne sont pas déduits du bénéfice, leur coût étant déjà compté dans la marge des produits vendus (section 7). L'aperçu affiche leur total.
- Sont rejetées avec leur raison : date absente, illisible ou dans le futur, montant absent ou négatif (remboursement). Les lignes de total sont ignorées. Une dépense déjà reprise n'est pas recréée.

### Peut-on annuler une reprise ?
- Oui, en entier, pendant **30 jours** : **Reprendre mes données** > **Mes imports** > **Annuler** (mobile, web et panneau concierge admin).
- Les ventes, dépenses, clients, fournisseurs et produits créés par cet import sont retirés, les **produits ou clients mis à jour** sont restaurés à leur état d'avant l'import, et les **collections e-commerce** modifiées par un import depuis un site web sont restaurées.
- Un produit vendu en caisse, un client ayant acheté ou remboursé, ou un fournisseur rattaché à une commande depuis l'import est conservé pour préserver l'historique.
- Une vente reprise ne peut pas être annulée seule : il faut annuler l'import entier.

---

## 2. Gestion des Produits & Inventaire

### Comment ajouter un produit ?
1. Sur mobile, dans **Produits**, ouvrir **Ajouter** en haut de la liste ou appuyer sur **Ajouter un produit** si l'écran affiche **Aucun produit**. Choisir ensuite **Ajouter un produit** dans les options. Sur le web, ouvrir **Créer / importer**, puis choisir **Créer manuellement**.
2. Remplir : Nom (obligatoire), Prix d'achat, Prix de vente, Quantité, SKU (code-barres), Catégorie, Stock minimum, Unité
3. Sauvegarder

Sur mobile, pour un commerce, le bouton **Ajouter un produit** de l'écran **Aucun produit** ouvre le menu **Ajouter** en haut de la liste. Ce menu présente **Reprendre mes données** (propriétaire), **Ajouter un produit**, **Ajouter à partir de mon site** (propriétaire), **Import texte**, **Import CSV**, **Scan en lot**, **Ajouter depuis le catalogue** si un secteur est renseigné, puis **Export PDF inventaire**. Sur le web, **Créer / importer** propose également **Ajouter à partir de mon site** pour le propriétaire d'une boutique. Dans un restaurant, le bouton **Ajouter un plat** ouvre directement la fiche du plat.

**Ajouter depuis le catalogue** (mobile et web) ouvre la liste des produits du catalogue Stockman pour le secteur et le pays du commerçant. Le commerçant recherche, coche seulement les produits qu'il vend (ou « Tout cocher » sur les produits affichés), puis valide : rien n'est ajouté sans son choix. Les produits qu'il a déjà dans la boutique active (même fiche, même nom ou même code-barres) sont signalés « Déjà dans votre boutique » et ne peuvent pas être recochés. Seules les fiches relues par l'équipe Stockman (publiées ou vérifiées) sont proposées ; les fiches remontées automatiquement depuis les imports des commerçants attendent d'abord une relecture. Une fiche sans pays vaut pour tous les pays. Les produits ajoutés arrivent avec un stock et des prix à zéro, à compléter ensuite. Les anciennes versions de l'application ajoutent encore tout le secteur d'un coup, mais seulement avec les fiches relues.

### Comment sont conservées les photos produits ?
- Les photos ajoutées depuis le mobile passent par l'endpoint `/api/upload/image`.
- L'image est compressée puis renvoyée sous forme d'image intégrée, afin d'être sauvegardée directement dans la fiche produit.
- Une photo produit ne doit pas dépendre d'un fichier temporaire du serveur backend, car ce fichier peut disparaître lors d'un redéploiement ou d'un redémarrage.

### Variantes (taille, couleur) et galerie de photos
- Un produit peut avoir jusqu'à **3 options** (par exemple Taille : S, M, L et Couleur : Rouge, Bleu), déclarées dans la fiche produit sur le web comme sur mobile. Chaque combinaison devient une **variante** (100 au maximum) avec son prix de vente, son prix d'achat, son stock, son SKU, son code-barres, sa photo et son état « en vente ». Un prix laissé vide reprend le prix du produit.
- Le bouton **Générer les variantes** crée les combinaisons en conservant le prix, le stock et les codes déjà saisis pour chaque combinaison connue. Sans option, les variantes simples à nom libre (par exemple « XL ») restent possibles, comme avant.
- Le **stock du produit est la somme des stocks de ses variantes**, recalculée par le serveur. Le SKU et le code-barres d'une variante sont uniques dans la boutique : scanner le code d'une variante en caisse ajoute cette variante directement.
- Chaque produit peut avoir une **galerie de 10 photos** : la première est la photo principale, les autres s'affichent dans la boutique en ligne. Une variante peut montrer une photo de la galerie ; si cette photo est retirée, la variante retombe sur la photo principale.
- **En caisse** (web et mobile), toucher un produit à variantes ouvre le choix de la variante avec son prix et son stock ; chaque variante fait sa propre ligne de panier et son stock est décrémenté à la vente.
- **Dans la boutique en ligne**, la fiche produit propose le choix des options (les valeurs en rupture sont barrées), la galerie en miniatures, et le prix et le stock de la variante choisie. La commande exige la variante : le serveur revérifie son prix et son stock, et la variante apparaît sur la commande, la vente et le reçu.
- Le **tableau de bord** suit les variantes quand il y en a : nombre de variantes, ruptures, variantes en stock faible et variantes les plus vendues sur 30 jours.

### Site e-commerce automatique
- Wave, Orange Money et la livraison Denkma sont réservés aux comptes commerçants du Sénégal en francs CFA (XOF). Dans la zone euro (compte en euros, tous plans), le commerçant peut activer le paiement en ligne Stripe Connect de sa boutique : compte Express à son nom (inscription hébergée Stripe : identité, nom affiché et e-mail de contact collectés directement par Stripe, jamais envoyés par Stockman), moyens de paiement dynamiques choisis par le commerçant parmi ceux activés par l'admin, présentés regroupés avec résumé des activés et essentiels visibles (carte Visa/Mastercard, réseau CB français si boutique en France, Apple Pay, Google Pay, Link, PayPal, moyen local du pays de la boutique), groupes repliés paiement différé, virement/prélèvement et moyens locaux des autres pays avec pays indiqué (SEPA et Klarna en option) ; « Carte bancaire (Visa, Mastercard…) » et « Cartes Bancaires (réseau CB français) » sont distingués, le client choisit le réseau sur une carte co-badgée et aucune économie de frais Stripe n'est promise pour CB, argent versé directement chez lui, commission Stockman de 0 %, remboursements partiels ou totaux depuis Stockman ; le paiement en ligne n'apparaît que si son compte Stripe est vérifié et l'option activée. Avant l'ouverture à tous, le superadmin peut autoriser une boutique en pilote Stripe test depuis sa fiche admin (carte **Pilote Stripe (test)**) : connexion en mode test uniquement avec la clé test serveur dédiée, aucun vrai paiement possible, interrupteur global inchangé pour les autres commerçants ; à l'ouverture réelle, le compte de test est archivé et l'inscription repart sur un compte réel. En France (compte en euros, tous plans, sans blocage d'écriture web Starter/Pro), le commerçant peut connecter son compte Boxtal (compte et application API v3 créés par lui, paiement différé activé, clés collées dans Stockman et conservées chiffrées) : catalogue de 32 offres France en point relais et à domicile (Mondial Relay, Chronopost, Colissimo, Relais Colis, Colis Privé, UPS, DHL, FedEx, TNT, La Poste), dont le commerçant ne peut choisir que celles activées par Stockman dans l'admin (7 activées par défaut ; une offre coupée est verrouillée chez le commerçant et absente de sa vitrine, son choix étant conservé), grilles de prix par mode et par tranche de poids fixées par le commerçant, seuil de livraison offerte éventuel, étiquettes payées par le commerçant sur son compte Boxtal (Stockman ne supporte rien), suivi, annulation avant dépôt et étiquette de retour prépayée ; le paiement à la livraison, seulement si le commerçant l'a activé, reste proposé à domicile et jamais en point relais. Dans les autres pays, le commerçant indique ses consignes de paiement et organise lui-même la livraison ; l'accès aux commandes en ligne est conservé.
- Le guide E-com et le centre d'aide mobile n'affichent les instructions Wave, Orange Money, Denkma ou Boxtal que si le service correspondant est disponible pour le compte.
- **Marketing & suivi** (réglages du site, mobile et web, organisé en 3 onglets **Publicités**, **Comptes & Pixels**, **Relances**) : le commerçant crée, publie et pilote directement ses vraies publicités depuis Stockman sur **Meta (Facebook & Instagram — Graph API)**, **TikTok (Marketing API v1.3, hors Sénégal)** et **Google & YouTube (Google Ads API v18)** dès que le compte publicitaire correspondant est connecté en 1 clic (avec synchronisation en 1 clic du flux catalogue Meta). Le studio publicitaire s'adapte automatiquement au pays et à la devise de la boutique (plateformes disponibles, raccourcis pays régionaux + ajout libre parmi plus de 30 pays, ciblage géographique envoyé aux APIs Meta pays/ville, TikTok `location_ids` et Google Ads `geoTargetConstants`, exemples de ville et de budget adaptés), permet de choisir un produit publié, un objectif (*Messages WhatsApp*, *Visites boutique*, *Ventes*, *Vues vidéo*…), de rédiger ou générer le texte d'annonce avec l'IA Stockman à partir des vraies données produit, de définir le budget et la durée (facturés directement par la plateforme sur le compte du commerçant, 0 % commission Stockman), de lancer la campagne en direct ou en pause, de la mettre en pause/relancer en 1 clic et d'actualiser les performances réelles (`spend`, `impressions`, `clicks`, `cpc`). Stockman synchronise également les Pixels après consentement du visiteur, le flux catalogue dynamique XML/CSV et l'attribution UTM des ventes. Les paniers abandonnés sont relancés par e-mail ou WhatsApp uniquement avec consentement.
- **Connexions IA (MCP/API)** (Réglages → Sécurité, mobile et web) : trois cartes simples Claude, ChatGPT et Autre IA, avec état Connecté/Non connecté, autorisations et bouton Déconnecter ; le bouton Connecter copie automatiquement l'adresse Stockman, ouvre la page Claude ou ChatGPT et guide le commerçant en trois étapes jusqu'à l'autorisation Stockman (choix d'une seule boutique et des droits), sans adresse technique affichée hors de la carte « Autre IA » réservée aux utilisateurs avancés. ChatGPT n'accepte la connexion que sur le web et selon le compte (lecture seule en Pro, administrateurs en Business/Enterprise) ; l'écran le dit clairement. Le commerçant peut autoriser Claude ou un autre client IA à travailler sur une seule boutique, par OAuth 2.1 avec PKCE, en choisissant des droits séparés en lecture et en écriture pour les produits, le stock, les commandes, les clients, le résumé des ventes, les textes publics de la boutique et le suivi Denkma si Denkma est connecté. Les outils sont fermés, sans requête libre ni mutation générique ; toute écriture exige la confirmation du commerçant, les appels sont limités et journalisés sans secret, et la révocation est immédiate. Aucun mot de passe, aucune clé Stripe, Boxtal, WhatsApp ou publicitaire, aucune donnée d'une autre boutique et aucune fonction superadmin ne sont accessibles. L'interrupteur plateforme admin est fermé par défaut et Suivi & stats ne montre que des agrégats : voir `connecteur-ia.md`. *AI connections: one shop, separate read/write scopes, closed tools, confirmed writes, journal and immediate revocation; platform switch closed by default.*
- **Vitesse et accessibilité de la boutique en ligne** (Basic et thèmes) : rendu serveur sans re-téléchargement complet du catalogue dans le navigateur, recherche et pagination côté serveur pour les très grands catalogues, photos produits en variantes WebP redimensionnées ; dialogues utilisables au clavier (focus piégé, Échap, retour du focus), focus visible, contrastes WCAG 2.2 AA. *Server-rendered storefront without a full catalog re-download, server-side search and pagination for very large catalogs, resized WebP product photos, keyboard-accessible dialogs and WCAG 2.2 AA contrast.*
- **Boutique prête à vendre** (mobile et web) : liste de lancement en 5 points calculée par le serveur (produits en ligne commandables, paiement, livraison, conditions de vente publiées, coordonnées), mise en ligne bloquée tant qu'elle est incomplète, produits En ligne/Brouillon (brouillon vendable en caisse, invisible en ligne), politique « [À compléter] » non publiable, commande exigeant un contact et l'acceptation des conditions de vente publiées, poids Boxtal/Denkma réel du panier ou colis habituel saisi (jamais 1 kg inventé, aucun prix deviné si poids inconnu), frais Stripe chiffrés pour la France, promotions à cocher par nom avec dates lisibles, statistiques inconnues affichées « — » et non zéro, menu Boutique en ligne toujours visible : voir `ecommerce-boutique-prete-a-vendre.md`.
- Le nom du site web est personnalisable dans les paramètres e-commerce et s'affiche dans l'en-tête de la vitrine publique.
- Le domaine du site se connecte depuis la rubrique « Nom de domaine » (Paramètres > Site e-commerce, ou Boutique en ligne sur mobile Starter) : voir `ecommerce-domain.md` pour le parcours complet. Au clic sur « Connecter ce domaine », une fenêtre propose d'abord **Choisir un modèle Stockman** *(Recommandée)* (aperçu Studio Stockman + connexion DNS classique sans toucher aux e-mails) ou **Garder mon site actuel** (sans modification DNS : connecte le panier Stockman embarquable via `embed.js` avec code HTML à coller, prompt IA prêt pour les sites vibecodés, et partage développeur, tout en continuant de gérer produits, stock, promos, paiements et livraisons depuis Stockman, adaptés au pays du compte).
- Tant que le domaine personnalisé n'est pas prêt (DNS, propriété du domaine et certificat HTTPS), Stockman continue d'ouvrir l'adresse Stockman du site, pour ne jamais envoyer les visiteurs vers un ancien hébergement encore actif sur ce domaine.
- Les couleurs du site se choisissent avec des pastilles visuelles dans les paramètres E-com, sans saisie obligatoire de code couleur.
- Quand le client renseigne au moins une coordonnée utile, Stockman crée ou met à jour automatiquement sa fiche dans le CRM avec la source e-commerce.
- Chaque compte commerçant dispose d'un site e-commerce public généré par Stockman avec un préfixe unique, par exemple `/shop/ma-boutique` puis `ma-boutique.stockman.pro` une fois les sous-domaines ouverts. Le commerçant peut modifier ce préfixe (mobile et web, rubrique Nom de domaine) s'il est libre et non réservé, une fois tous les 30 jours ; l'ancienne adresse redirige vers la nouvelle pendant 90 jours et reste réservée pendant ce délai : voir `ecommerce-domain.md`.
- Le site affiche les produits actifs de la boutique active, avec nom, description, prix de vente, stock disponible, unité, image et catégorie.
- Les clients peuvent ajouter des produits au panier et envoyer une commande avec nom, téléphone, email, adresse et note.
- La vitrine affiche jusqu'à 50 produits par page, avec pagination au-delà.
- Référencement Google des boutiques : vitrine et pages produit rendues par le serveur (produits, prix et liens dans le premier HTML), titre et description réglables dans Réglages > Site e-commerce > Référencement Google (mobile et web, aperçu du résultat), adresse de référence sur le domaine connecté vérifié, données structurées boutique et produit, plan du site par boutique indiqué dans `robots.txt` : voir `ecommerce-pages-produit.md`.
- Réglages boutique (mobile et web) : ordre stable, socle d'abord (Produits affichés, Apparence, Coordonnées, Livraison, Paiement, Nom de domaine) puis Collections et politiques, Comptes clients et avis, Référencement Google, Marketing & suivi ; chaque rubrique ouverte commence par « À faire / Visible où / Impact », textes longs repliés sous « En savoir plus », chiffres en cartes, enregistrement seulement si modification réelle.
- Le clic sur une carte produit ouvre une fiche détaillée avec image agrandie, description, prix, stock, favori, ajout au panier et bouton « Partager ». Chaque produit a sa propre adresse (`/shop/ma-boutique/produit/<id>`, ou `/produit/<id>` sur un domaine vérifié), avec photo, nom et prix dans l'aperçu WhatsApp ou Facebook : voir `ecommerce-pages-produit.md`.
- Sur mobile, le panier s'ouvre dans un panneau dédié depuis l'en-tête au lieu d'apparaître en bas de page.
- L'en-tête public reste sobre : il affiche le nom du site, le panier et le menu, sans exposer le numéro de téléphone du commerçant.
- La vitrine affiche désormais une identité de boutique visible dès l'en-tête avec un monogramme de marque par défaut, même quand aucun logo image n'a encore été configuré.
- Une section `Contactez-nous` complète a été ajoutée en bas de la vitrine, avec coordonnées, livraison, paiement et formulaire public de contact.
- Les coordonnées publiques du site E-com sont configurables dans les paramètres : e-mail, téléphone et adresse de contact. Seules les coordonnées saisies dans ces réglages du site apparaissent sur le site public : l'e-mail, le téléphone et l'adresse personnels du propriétaire n'y sont jamais repris automatiquement. Dans les réglages, ses coordonnées connues préremplissent le formulaire ; il suffit de les enregistrer pour les publier.
- Chaque demande de contact E-com crée une trace dédiée, notifie le commerçant en in-app et en push, envoie un e-mail aux destinataires configurés, et peut enrichir le CRM si le visiteur laisse un e-mail ou un téléphone.
- Les notifications E-com embarquent désormais une destination directe pour ouvrir la bonne section dans l'application, par exemple les commandes ou le CRM.
- Le commerçant peut choisir d'afficher ou non les produits en rupture sur le site. S'ils sont affichés, ils restent visibles mais ne peuvent pas être commandés.
- Dans « Produits affichés » (mobile et web), le commerçant peut afficher ou masquer le nombre exact de pièces en stock. Activé par défaut, comme avant ; désactivé, les clients voient seulement « Disponible », le badge « Plus que X » disparaît sur les modèles à sections, et la quantité publique devient un plafond d'achat constant qui ne révèle pas le stock réel (le serveur refuse toujours une commande au-delà du stock réel, sans en donner le nombre). Le nombre exact de ventes d'un produit n'est jamais publié non plus : seul son rang relatif sert aux tris « Meilleures ventes » et « Recommandés ».
- Recherche et filtres du catalogue public (modèles à sections et Stockman Basic) : la recherche ignore les accents et chaque mot saisi doit se retrouver dans le nom, la description ou la catégorie ; filtres prix maximum et « En stock seulement », compteurs par catégorie et bouton « Tout effacer ». Si le catalogue dépasse le plafond public, un avis indique combien de produits sont affichés sur le total et que la recherche porte sur les produits affichés.
- Sur les modèles à sections, la fiche produit propose les autres produits de la même catégorie (« Dans la même catégorie »), disponibles d'abord.
- Réessayer l'envoi exact d'une commande publique (par exemple après une coupure réseau) ne crée pas de doublon : le site envoie une clé d'idempotence gardée pour ce contenu exact et renouvelée dès qu'il change. Les envois publics (commandes, contact, statistiques) sont limités en débit par adresse.
- Le bouton E-com du web et du mobile ouvre maintenant un menu avec trois actions : voir le site, consulter les statistiques E-com et ouvrir les paramètres E-com.
- Les statistiques E-com vivent dans E-com → Statistiques (mobile et web), en sections Vue d’ensemble, À traiter, Trafic, Produits, Clients et sources, période 7/30/90 jours ; les réglages Marketing ne gardent que la configuration et un bouton « Voir mes statistiques ». Définitions : **chiffre des commandes** = total des commandes reçues sur la période, hors annulées et refusées, et **panier moyen** calculé sur la même base ; **CA livré** = ventes des commandes livrées, qui peut être à 0 alors que des commandes sont reçues mais pas encore livrées ; **encaissé** = argent déjà reçu. Visites hors aperçu commerçant, fiches vues, ajouts au panier, commandes commencées, conversion, produits visibles, ruptures, produits les plus ajoutés ou commandés, clients nouveaux/récurrents, provenance UTM et campagnes, paniers abandonnés et avis en attente avec actions directes.
- Les commandes créées depuis le site sont enregistrées avec la source `ecommerce`, le statut `pending`, le compte, la boutique, les lignes, le total et la devise.
- Le stock n'est pas décrémenté automatiquement à la création de la commande publique : la boutique doit confirmer et traiter la commande avant toute sortie de stock.
- Quand une commande E-com est livrée, elle est convertie en vente et sa sortie de stock n'est pas comptée comme une perte comptable.
- Sur mobile, un bouton visible dans l'en-tête ouvre directement le site e-commerce de la boutique active.
- Sur le web admin, un bouton visible sous le logo ouvre le site e-commerce dans un nouvel onglet.
- Dans l'admin web, l'onglet **Boutiques** présente toutes les boutiques dans un tableau paginé (25 par page) : boutique, commerçant, forfait et abonnement (payant, essai, expiré), activité, CA des 30 derniers jours avec sa progression par rapport aux 30 jours précédents, ventes sur 30 jours et depuis la création, nombre de produits et état du stock (ruptures, stock bas, produits périmés ou qui périment sous 30 jours, alertes). Un clic sur le commerçant ouvre sa fiche.
- L'activité d'une boutique dépend de sa dernière vente payée : **Active** (vente dans les 7 derniers jours), **Ralentie** (entre 8 et 30 jours), **Inactive** (plus de 30 jours) ou **Jamais vendu**.
- La liste se filtre par recherche (nom de boutique, adresse, commerçant, e-mail, sans tenir compte des accents), pays, forfait, abonnement et activité, et se trie par CA 30 jours, progression, dernière vente, date de création, nombre de produits ou nom.
- En haut de l'onglet, une synthèse donne le nombre total de boutiques et de nouvelles boutiques du mois, les boutiques actives, ralenties, inactives et sans vente (un clic filtre la liste), le CA des 30 derniers jours **par devise** (les devises ne sont jamais additionnées), et la répartition des boutiques par pays et par activité commerciale.
- Chaque boutique peut être ouverte en mode **analyse** pour afficher les **ventes**, le **stock**, les **alertes**, les **clients** et les **fournisseurs**.
- La section **Ventes** de l'analyse montre le CA et le nombre de ventes sur 7, 30 et 90 jours, le panier moyen, une courbe du CA par jour sur 30 jours, la marge sur 30 jours, les produits les plus vendus, la répartition par moyen de paiement et par canal (boutique physique ou e-commerce). Seules les ventes payées comptent. La marge n'est calculée que sur les produits dont le prix d'achat est renseigné ; l'écran indique la part du CA concernée.
- Le stock complet reste accessible à la demande depuis le bouton **Stock**, avec l'inventaire détaillé filtré sur la boutique choisie.
- Les autres blocs ouvrent des vues complètes dédiées pour consulter toutes les alertes, tous les clients ou tous les fournisseurs liés à cette boutique.
- Les sections Stock, Alertes, Clients et Fournisseurs reflètent l'état global de la boutique, sans période fixe.
- Les anciennes fiches qui pointent encore vers `/uploads/products/...` peuvent perdre leur image si le fichier serveur d'origine n'existe plus ; il faut alors remettre la photo sur la fiche produit.

### Comment modifier le stock d'un produit ?
- **Entrée de stock** : bouton **+** ou « Entrée » sur la fiche produit, puis choisir la raison : Réapprovisionnement, Retour client ou Ajustement d'inventaire. En saisissant le prix d'achat unitaire du nouveau lot, Stockman calcule le nouveau **CMP (Coût Moyen Pondéré)**, affiche en direct le CMP estimé et la marge unitaire, alerte si le prix d'achat dépasse le prix de vente (vente à perte ou marge faible), et permet d'ajuster optionnellement le **prix de vente unitaire** (avec un raccourci pour conserver le taux de marge habituel) sans sortir de la fenêtre.
- **Sortie de stock** : bouton **-** ou « Sortie », puis choisir la raison : Vente hors caisse, Perte ou casse, Produit périmé, Vol, Usage interne, Ajustement d'inventaire ou Autre.
- **Quantité modifiée dans la fiche d'édition** : c'est possible. Dès que la saisie de la quantité est terminée, une fenêtre s'ouvre avec les raisons qui correspondent (raisons d'entrée si elle augmente, raisons de sortie si elle baisse). La raison choisie s'affiche ensuite sous le champ, avec un bouton **Modifier** ; fermer la fenêtre sans choisir remet la quantité d'origine. C'est la même chose sur le web. Il faut une raison pour enregistrer. Le stock change alors par un vrai mouvement, jamais sans trace. Les produits à variantes gardent leur quantité par variante.
- **Effet dans les statistiques** : « Vente hors caisse » enregistre une vraie vente au prix de vente, payée en espèces (chiffre d'affaires, marge, ventes récentes, Compta). Perte ou casse, Produit périmé, Vol, Usage interne, Ajustement d'inventaire à la baisse et Autre comptent dans les **pertes** de la Compta (valeur au prix d'achat, détail par raison) et réduisent le résultat net. Les entrées augmentent le stock sans toucher au chiffre d'affaires.
- Chaque mouvement est tracé dans l'historique avec la date, la raison et l'utilisateur

### Comment modifier rapidement le stock en lot ?
- **Web** : depuis **Stock** → bouton **Édition rapide du stock**
- **Mobile** : depuis **Produits** → bouton **Sélection** → choisir les produits → **Modifier le stock**
- Sur le web, l'éditeur charge tous les produits du filtre actif, y compris ceux qui ne sont pas encore visibles dans la pagination
- Saisir le **stock réel** dans la colonne/champ dédié
- À l'enregistrement, Stockman crée uniquement les mouvements d'entrée ou de sortie nécessaires pour conserver l'historique du stock

### Comment lire les badges de stock ?
- **Rouge** : Rupture de stock (quantité = 0)
- **Orange** : Stock bas (quantité ≤ seuil minimum défini)
- **Bleu** : Surstock (stock anormalement élevé)
- **Vert** : Stock normal

### Comment exporter l'inventaire ?
- Depuis **Produits** → bouton **Exporter**
- Formats disponibles : PDF (avec QR Codes pour l'étiquetage), Excel
- L'export contient tous les produits avec leur prix, quantité, catégorie

### Comment générer une étiquette QR Code ?
- Sur la fiche d'un produit → bouton **Étiquette**
- Un PDF est généré avec le QR Code, le nom et le prix du produit, prêt à imprimer

### Comment organiser les catégories ?
- Dans **Produits** → icône engrenage (paramètres)
- Créer, modifier ou supprimer des catégories
- Les catégories s'affichent comme des filtres colorés en haut de la liste

---

## 3. Caisse (Point de Vente / POS)

- Le panier reste visible pendant l'actualisation. Les produits s'affichent dès qu'ils sont disponibles, sans attendre les clients, les boutiques ni les réglages d'encaissement. Les données déjà affichées restent visibles au retour sur la même boutique.
- L'encaissement attend que les réglages nécessaires au calcul du total soient disponibles. Hors ligne, les réglages déjà mis en cache restent utilisables.

### Comment faire une vente ?
1. Aller dans l'onglet **Caisse** (ou POS)
2. Scanner le code-barres d'un article ou le rechercher dans la liste
3. Ajuster la quantité avec les boutons **+** / **-**
4. (Optionnel) Associer un client pour qu'il cumule des points de fidélité
5. Choisir le mode de paiement : Espèces, Mobile Money, Carte, Crédit
6. Valider la vente → le stock est automatiquement mis à jour
7. Imprimer le ticket ou l'envoyer par WhatsApp/Email

### Comment utiliser la caisse vocale ?
1. Dans la **Caisse** de l'application mobile, appuyer sur **Vocal** et dicter les articles, par exemple « deux gaze pièce et un savon liquide »
2. Les produits reconnus sont proposés avec leur quantité avant d'être ajoutés au panier
- Seuls les produits en stock de la boutique active sont reconnus
- L'écoute se fait avec la liste des produits de la boutique : un mot court ou mal prononcé est rapproché du bon produit (« gaz » pour « Gaze pièce », « eau » pour « Eau pour préparation injectable »)
- La reconnaissance tolère les accents, les pluriels et les petites différences d'orthographe (« gaz pièce » retrouve « Gaze pièce »)
- Le début d'un mot suffit quand la fin est mal comprise (« oxybupreakain » retrouve « Oxybuprocaïne »)
- Un nom partiel suffit s'il désigne un seul produit (« oxybuprocaïne » pour « Oxybuprocaïne 40mg collyre ») ; s'il correspond à plusieurs produits (« savon » pour « Savon liquide » et « Savon de Marseille »), ou si le mot ne ressemble que de loin à un produit, les produits possibles sont proposés : toucher le bon pour le cocher, puis **Ajouter au panier**
- Rien d'incertain n'est ajouté d'office : sans choix, le produit proposé n'entre pas dans le panier
- La quantité se dit avant le nom (« 3 coca », « deux boîtes de paracétamol ») ou après (« coca fois 3 ») ; sans quantité, 1 est retenu

### Comment annuler ou retourner une vente ?
- Chercher la vente dans **Activité** ou **Comptabilité**
- Utiliser la fonction de retour/annulation disponible sur la vente
- Une vente marquée « Reprise » (reprise d'un ancien logiciel) ne s'annule pas seule : on annule l'import entier depuis **Produits > Ajouter > Reprendre mes données** (section 1 bis).

### Quels modes de paiement sont disponibles ?
- Espèces
- Mobile Money (Orange Money, Wave, MTN, etc.)
- Carte bancaire
- Crédit (vente à crédit / dette client)

### Comment ajouter un client rapidement lors d'une vente ?
- Dans la caisse, cliquer sur **Ajouter client** ou icône personne
- Saisir le nom et le numéro de téléphone → client créé en 2 secondes

### Je ne trouve pas un client ou un produit dans la caisse, alors que j'en ai beaucoup
- La caisse charge **tous les clients** de la boutique. Le sélecteur en montre 50 ; pour les autres, taper un nom ou un numéro dans la recherche.
- La caisse charge les 500 premiers produits. Au-delà, la recherche (nom, référence ou code-barres) et le scan interrogent aussi le serveur : un produit absent de la liste chargée reste trouvable et vendable.

---

### Mes ventes peuvent-elles être modifiées ou supprimées ?
- Non. Une vente enregistrée ne peut être ni modifiée ni supprimée. Pour la corriger, on l'annule (avec un motif), puis on refait la bonne vente : la vente d'origine reste visible avec son annulation.
- Pour les commerces (hors restauration), chaque vente terminée et chaque annulation sont inscrites dans un **registre inaltérable** : numéro continu, copie figée de la vente (articles, montants, TVA, règlements), empreinte chaînée à la vente précédente et total cumulé depuis l'origine. Une annulation est une nouvelle ligne en négatif.
- Les journées, les mois et les années terminés sont **clôturés** automatiquement : chaque clôture fige le nombre de ventes, le total encaissé, les annulations, la TVA et la répartition par mode de paiement.
- Une période close peut être **archivée** : l'archive contient ses ventes, sa clôture et une empreinte qui prouve qu'elle n'a pas changé.
- Le registre se consulte en bas de l'écran **Comptabilité** (application mobile et web) : nombre d'inscriptions, total cumulé, bouton **Vérifier l'intégrité**, liste des clôtures par jour, mois ou année et bouton **Archive** pour télécharger une période close.
- Une **vérification** contrôle à tout moment que la série ne présente aucun trou, que le chaînage est intact et que chaque vente correspond à son inscription.
- Les ventes d'entraînement du guide de démarrage sont inscrites à part et ne comptent pas dans les totaux.
- Les ventes reprises d'un ancien logiciel (section 1 bis) ne sont pas inscrites au registre : elles n'ont pas été encaissées avec Stockman. La vérification d'intégrité ne les réclame pas.
- Si le compte est supprimé, le registre des ventes est conservé 6 ans (durée légale de conservation), sans donnée personnelle de client.
- Le registre démarre à la première vente qui suit sa mise en service ; les ventes plus anciennes y sont reprises et marquées comme telles, leur intégrité n'étant garantie qu'à partir de cette date.

## 4. Alertes de Stock

### Comment configurer des alertes ?
1. Aller dans **Alertes** → **Configuration** ou icône engrenage
2. Définir des règles : alerter quand stock < X unités, rupture, produit dormant (pas vendu depuis X jours)
3. Activer les notifications push dans **Paramètres** pour recevoir des alertes en temps réel
4. Les alertes liées à un produit ouvrent directement la fiche de ce produit dans l'application mobile, avec le filtre adapté quand il s'agit d'une rupture, d'un stock bas ou d'un surstock

### Types d'alertes disponibles :
- **Stock bas** : quantité en dessous du seuil minimum
- **Rupture de stock** : quantité = 0
- **Produit dormant** : aucune vente depuis une période configurable
- **Péremption** : produits avec date d'expiration dans les 30 prochains jours

### Comment gérer les alertes ?
- Marquer une alerte comme lue une fois traitée
- Supprimer les alertes résolues
- Filtrer par type d'alerte
- Ouvrir le produit concerné depuis une notification push ou depuis la liste des alertes

---

## 5. Commandes Fournisseurs

### Le module Fournisseurs est-il disponible pour tous les comptes ?
- Non. Le module Fournisseurs est activé par l'équipe Stockman : il est coupé par défaut pour tous les comptes. Il peut être activé pour tout le monde, pour un plan (Starter, Pro, Enterprise), pour un type d'activité (épicerie, pharmacie, quincaillerie…) ou pour un compte précis. Le réglage le plus précis l'emporte : compte, puis type d'activité, puis plan, puis réglage global. Il s'applique à toute l'équipe du compte.
- Quand le module est coupé, sur mobile comme sur le web : pas d'onglet Fournisseurs ni de commandes fournisseurs, pas de carte « Aucun fournisseur » ni de filtres Fournisseur dans Produits, pas de carte « Achats fournisseurs » dans la Compta, pas de bouton « Commander » dans le réapprovisionnement, pas de règle d'alerte « Retard fournisseur » ni de rappels de livraison, de réapprovisionnement ou d'invitation fournisseur, pas de permission Fournisseurs pour l'équipe, pas de rapport Approvisionnement ni de filtre Fournisseur dans les analyses. L'assistant IA n'utilise plus les données fournisseurs.
- La création de produits ne dépend pas des fournisseurs : un produit se crée toujours sans fournisseur, que le module soit activé ou non.
- Pour en bénéficier, le commerçant contacte le support Stockman.

### Où se trouvent les commandes fournisseurs ?
- Les commandes et les retours fournisseurs sont dans l'écran **Fournisseurs** : bouton **Commandes fournisseurs** sur mobile, onglet **Bons de commande** sur le web.
- L'écran **Commandes** (onglet mobile et barre latérale web) ne montre que les commandes des clients passées sur la boutique en ligne.
- Les notifications de commande fournisseur et les rappels de réapprovisionnement ouvrent directement les commandes fournisseurs.

### Comment créer une commande fournisseur ?
1. Aller dans **Fournisseurs** → **Commandes fournisseurs** (mobile) ou **Bons de commande** (web)
2. Sélectionner un fournisseur
3. Ajouter les produits à commander avec les quantités
4. Valider la commande (statut : En attente)

### Je ne vois pas mes anciennes commandes fournisseurs
- Les commandes s'affichent par 50, les plus récentes d'abord. Le bouton **Voir plus de commandes** en bas de la liste charge les suivantes.

### Comment valider la réception d'une commande ?
1. Dans les commandes fournisseurs, trouver la commande livrée
2. Cliquer sur **Valider la réception**
3. Le stock est automatiquement incrémenté des quantités reçues

### Statuts des commandes :
- **En attente** : commande créée, pas encore expédiée
- **Expédiée** : en cours de livraison
- **Livrée / Réceptionnée** : marchandise reçue, stock mis à jour

---

## 6. Marketplace (Plan Pro & Enterprise)

### Qu'est-ce que la Marketplace ?
La Marketplace connecte les commerçants à un réseau de fournisseurs vérifiés. Les commerçants peuvent commander directement depuis le catalogue des fournisseurs.

### Comment commander sur la Marketplace ?
1. Aller dans **Fournisseurs** → **Marketplace Pro**
2. Parcourir le catalogue des fournisseurs
3. Ajouter des produits au panier
4. Confirmer la commande → le fournisseur reçoit une notification

### Que se passe-t-il après la réception d'une commande Marketplace ?
- Les produits commandés sont automatiquement créés dans votre inventaire (s'ils sont nouveaux) ou leur quantité est mise à jour (s'ils existent déjà)
- Le système suggère un prix de vente basé sur le prix d'achat fournisseur et un coefficient de marge configurable

---

## 7. Comptabilité & Analyse Financière

- Les indicateurs de la période et du canal sélectionnés s'affichent sans attendre les historiques, qui se chargent séparément. Changer de filtre ne présente pas les anciens totaux sous le nouveau filtre.

### Comment accéder à la comptabilité ?
- Aller dans l'onglet **Comptabilité** (web) ou **Bilan** (mobile)

### Comment voir le chiffre d'affaires du jour sur Starter ?
- Starter n'a pas d'écran d'accueil : sur mobile, l'onglet **Compta** propose le filtre **Aujourd'hui** en plus des vues **7j**, **Mois** (par défaut), **Trimestre**, **Année** et **Perso**.
- **Aujourd'hui** couvre la journée en cours, de minuit à 23 h 59 selon l'heure du téléphone, et non les dernières 24 heures. Après minuit, tirer l'écran vers le bas passe au nouveau jour.

### Comment séparer les ventes en boutique et les ventes E-com ?
- Sur le web, l'écran Comptabilité est organisé en trois onglets principaux : **Résultat (P&L)**, **Trésorerie & Stock** et **Opérations** (dépenses, ventes, factures et journal fiscal), avec un menu compact **Rapports & Exports** dans l'en-tête (rapport mensuel IA, exports PDF/Excel, accès direct aux factures).
- L'onglet **Résultat (P&L)** (et l'écran Finances mobile) propose trois vues d'analyse par canal : **Vue d'ensemble**, **Boutique physique** et **E-com**. La **Trésorerie** dispose de son propre onglet **Trésorerie & Stock** sur le web (et reste accessible parmi les vues sur mobile). La période choisie s'applique à toutes les vues.
- Sur le web, dans **Résultat (P&L)**, les résultats s'affichent en premier, juste sous les vues : détail de la vue choisie et cartes d'indicateurs (chiffre d'affaires, marge brute, charges, résultat net, panier moyen, pertes). Viennent ensuite le **Pilotage financier** (Enterprise), le diagnostic IA, le graphique d'évolution, les meilleurs produits et le panneau P&L / Pertes / Charges. La valeur du stock (**Instantané actuel**) et le solde de départ de caisse sont regroupés dans **Trésorerie & Stock**.
- **Vue d'ensemble** : tous les canaux réunis, avec la part de la boutique et celle de l'E-com dans le chiffre d'affaires, la marge brute de chacune et, sur le web, le CA par jour en deux couleurs.
- **Boutique physique** : chiffre d'affaires, marge, panier moyen et ventes de la caisse uniquement.
- **E-com** : circuit des commandes en ligne, en quatre cartes : « Encaissé » (montant reçu sur les commandes livrées de la période), « En cours » (commandes pas encore livrées ni annulées, toutes dates), « Annulées ou refusées » et « Livraison en transit » (frais de livraison payés par les clients, à reverser à Denkma ; une livraison Denkma annulée n'y figure pas). Le chiffre d'affaires livré n'est pas répété dans le circuit : il figure dans la carte « Chiffre d'affaires » des indicateurs.
- **Trésorerie** : sommes reçues sur la période (ventes payées et remboursements de dettes), répartition par moyen de paiement, créances clients dont la part E-com, et frais de livraison Denkma en transit.
- Dans les vues Boutique physique et E-com, les cartes Charges et Résultat net sont masquées : les charges et les pertes de stock ne sont pas réparties par canal. Elles restent dans la vue d'ensemble.
- Une vente E-com est créée à la livraison de la commande. Elle compte dans le CA E-com, qu'elle soit payée ou à crédit. Les frais de livraison Denkma n'entrent jamais dans le chiffre d'affaires.
- L'historique des ventes suit la vue choisie ; les ventes E-com y portent la mention « E-com ». Toucher ou cliquer sur une vente (dans l'accueil mobile ou dans Comptabilité / Compta) ouvre le détail complet : articles vendus, quantités, prix unitaires, remises, client et mode(s) de paiement.
- **Retour produit depuis une vente** : dans le détail d'une vente validée (mobile et web), le bouton **Retour produit** permet de sélectionner un ou plusieurs articles et la quantité retournée (impossible de dépasser ce qui reste vendu). On choisit ensuite soit **Remettre en stock** (retour en bon état, sans modifier le CMP), soit de ne pas remettre en stock (**produit abîmé**, tracé dans les pertes). Le chiffre d'affaires, le total de la vente et, pour les ventes à crédit, la dette du client sont automatiquement ajustés. Un retour de la totalité des articles passe la vente en annulée. Les retours effectués restent visibles dans le détail de la vente.

### Que signifient les indicateurs financiers ?
- **Chiffre d'Affaires (CA)** : Total des ventes terminées sur la période (annulations exclues), payées ou à crédit
- **COGS** (Coût des Marchandises Vendues) : Coût d'achat total des produits vendus
- **Bénéfice Brut** : CA - COGS
- **Dépenses (charges)** : dépenses saisies ou reprises (loyer, salaires, transport, électricité, eau, internet, autres), **sauf les achats de marchandise**
- **Bénéfice Net** : Bénéfice Brut - Pertes de stock - Dépenses
- **Achats de marchandise** : affichés à part sous les indicateurs, comme argent sorti de la caisse. Ils ne sont pas déduits du bénéfice, parce que leur coût y entre déjà par le COGS au moment où les produits sont vendus ; les déduire aussi les compterait deux fois. Le même calcul s'applique partout : Compta mobile et web, détail du KPI Dépenses, comparaison de périodes et de boutiques, analyses et rapports de l'IA, conseils du tableau de bord, alerte de hausse des dépenses.
- **Produits sans prix d'achat** : si des produits vendus sur la période n'ont pas de prix d'achat, un avertissement indique le montant de ces ventes et le nom des produits. Ces ventes comptent entièrement comme marge, ce qui gonfle le résultat : il faut renseigner leur prix d'achat dans la fiche produit.
- **Argent disponible (estimation)** : le commerçant saisit une fois, par boutique, l'argent qu'il avait (caisse, Mobile Money, banque) à une date donnée, avec **Définir le solde de départ** (dans la vue **Trésorerie** sur mobile et web, puis visible aussi en **Vue d'ensemble** une fois configuré). Stockman estime ensuite l'argent disponible : solde de départ + encaissements depuis cette date (part payée des ventes et remboursements de dettes) − dépenses payées depuis (achats de marchandise compris, puisque c'est de l'argent sorti) − commandes fournisseurs reçues depuis. C'est une estimation : elle suppose que les dépenses et les commandes reçues ont été payées. Le solde de départ peut être modifié ou supprimé à tout moment ; il est propre à chaque boutique.
- **Valeur du stock** : affichée comme **Instantané actuel** (valeur au coût d'achat et potentiel de vente du stock présent à l'instant T, indépendant de la période sélectionnée).

### Comment filtrer par période ?
- Un sélecteur maître unique en haut (web et mobile) pilote **tout** l'écran (indicateurs, graphiques, comparaison N-1, historique des dépenses, historique des ventes et factures) : **Mois** par défaut (avec navigation `‹ ›` d'un mois à l'autre), **Trimestre**, **Année**, **7j** (et **Aujourd'hui** sur mobile Starter) ou **Personnalisé**.
- Sur le web, en mode **Année**, le graphique d'évolution bascule automatiquement sur une comparaison mensuelle en barres (**CA**, **Charges**, **Résultat net**) grâce à l'agrégation `monthly_summary`.
- Sur le web, la création et la modification d'une dépense permettent de choisir sa **date comptable** réelle (ex. loyer payé en début de mois ou facture antérieure).

### Comment gérer les charges fixes mensuelles (loyer, électricité, salaires) ?
- Une case **Enregistrer aussi comme charge fixe mensuelle** (web) ou **Répéter chaque mois (charge fixe)** (mobile) permet de mémoriser une dépense en tant que modèle récurrent. Sur le web, le bouton **Charges fixes** dans l'onglet **Opérations** permet également de consulter, ajouter ou supprimer des modèles de charges mensuelles.
- Lorsqu'un mois civil est sélectionné (**Mois**) et que des modèles ne sont pas encore enregistrés pour ce mois, un bandeau affiche exactement le nombre de charges fixes en attente et leur total estimé, avec un bouton **Tout enregistrer** (idempotent, en un clic). Stockman ne crée jamais d'écriture comptable automatique en arrière-plan sans validation de l'utilisateur.

### Comment exporter les rapports financiers ?
- Bouton **Exporter** → PDF ou Excel
- Le rapport inclut le CA, les ventes par produit, les dépenses, le bénéfice net

### Comment créer une facture ?
- Dans **Comptabilité** → **Factures** → **Nouvelle facture**
- Sélectionner un client, ajouter les produits, appliquer la TVA si nécessaire
- Générer et envoyer le PDF directement au client
- Commande en ligne : bouton **Facture** sur la commande, le total est le montant payé, livraison comprise
- Corriger une facture : **Créer un avoir** depuis la facture, choisir le motif et les quantités à annuler

### Graphiques disponibles :
- **Modes de paiement** : camembert montrant la répartition Espèces/Mobile Money/Carte/Crédit
- **Ventes quotidiennes** : courbe d'évolution du CA sur la période sélectionnée
- **Produits les plus vendus** : classement des meilleurs articles

---

## 8. CRM & Fidélité Client

- La liste Clients s'affiche dès que les fiches sont disponibles, sans attendre les promotions ni les réglages de fidélité. Elle reste consultable pendant l'actualisation de la même boutique.
- Tout le fichier client est chargé, même avec plusieurs milliers de clients : la première tranche s'affiche tout de suite, le reste arrive en arrière-plan. La recherche, les filtres, les tris, les indicateurs et les campagnes portent sur tous les clients.
- Les fiches s'affichent par tranches de 40 : la suite apparaît en descendant, ou avec **Afficher plus de clients**.

### Comment ajouter un client ?
1. Aller dans **Clients** (CRM)
2. Bouton **+** → remplir : Nom, Téléphone, Email (optionnel), Anniversaire (optionnel)
3. Sauvegarder

### Comment fonctionne le système de fidélité ?
- Les points sont calculés automatiquement à chaque achat
- Le montant de points par achat est configurable (ex. : 1 point = 100 FCFA achetés)
- Des paliers de récompense peuvent être configurés (ex. : 100 points = réduction de 500 FCFA)
- Les points s'accumulent sur le profil client automatiquement

### Comment configurer les règles de fidélité ?
- Dans **Paramètres** → **Fidélité**
- Définir le taux de conversion (ex. : 1 point par 1000 FCFA)
- Définir les paliers de récompense

### Comment gérer les dettes clients ?
- Fiche client → **Dettes & Crédits**
- "Ajouter une dette" : le commerçant avance de l'argent ou des marchandises au client
- "Enregistrer un paiement" : le client rembourse (partiellement ou totalement)
- L'historique complet des dettes est conservé
- Une dette reprise d'un ancien logiciel ou d'un cahier (section 1 bis) apparaît en tête de l'historique sous la mention « Dette reprise »

### Comment envoyer une campagne marketing ?
- Dans **CRM** → **Campagnes**
- Créer une campagne SMS ou Email
- Sélectionner les clients cibles (tous, par segment, par fidélité)
- Envoyer une promotion, une annonce ou une relance

### Comment contacter un client via WhatsApp ?
- Sur la fiche client → icône WhatsApp → le message s'ouvre directement dans WhatsApp

---

## 9. Gestion du Personnel & Permissions

### Comment ajouter un employé ?
1. Aller dans **Utilisateurs** ou **Personnel**
2. Bouton **+** → remplir : Nom, Email, Mot de passe temporaire
3. Définir les permissions par module
4. Partager les identifiants par WhatsApp (bouton dédié)

### Comment fonctionnent les permissions ?
Chaque module a 3 niveaux d'accès :
- **Aucun** : l'employé ne voit pas ce module
- **Lecture** : l'employé peut consulter mais pas modifier
- **Écriture** : l'employé peut créer, modifier et supprimer

Modules configurables : Produits, Caisse, Comptabilité, CRM, Fournisseurs, Personnel, Alertes

### Quels sont les rôles disponibles ?
- **Propriétaire (Shopkeeper)** : accès total illimité à tout
- **Employé (Staff)** : accès limité selon les permissions définies par le propriétaire
- **Manager** : employé avec la permission "Personnel: Écriture" — il peut créer et gérer d'autres employés, mais ne peut pas modifier le propriétaire

### Combien d'employés peut-on ajouter ?
- **Plan Starter** : 1 employé supplémentaire
- **Plan Pro** : 5 employés supplémentaires
- **Plan Enterprise** : employés illimités

### Comment partager les identifiants d'un employé ?
- Sur la fiche de l'employé → bouton **Partager par WhatsApp**
- Les identifiants (email + mot de passe temporaire) sont envoyés directement

---

## 10. Multi-Boutiques

### Comment gérer plusieurs boutiques ?
- **Plan Starter** : 1 boutique
- **Plan Pro** : jusqu'à 2 boutiques
- **Plan Enterprise** : boutiques illimitées

### Comment basculer entre les boutiques ?
- Sur le tableau de bord → sélecteur de boutique en haut à droite (ou en haut de page)
- Chaque boutique a son propre stock, ses propres ventes et ses propres données

### Comment créer une nouvelle boutique ?
- **Paramètres** → **Boutiques** → **Ajouter une boutique**
- Remplir : Nom, Adresse, Numéro de téléphone

---

## 11. Tableau de Bord (Dashboard)

Sur mobile, le tableau de bord peut afficher les dernières données enregistrées pour le même compte et la même boutique pendant l'actualisation.

### Que montre le tableau de bord ?
- **Chiffre d'Affaires** du jour et du mois (cumulé depuis le 1er du mois civil en cours, cohérent avec la Compta)
- **Nombre de produits** dans l'inventaire
- **Valeur du stock** (coût total du stock disponible, variantes comprises)
- **Santé du stock** : produits en rupture, en stock bas, en surstock
- **Alertes de péremption** : produits expirant dans les 30 prochains jours
- **Suggestions de réapprovisionnement** : produits à commander en priorité basé sur la vélocité des ventes
- **Santé Business (plan Enterprise, hors restauration)** : note sur 100 accompagnée d'un bouton `(i)` détaillant ses 4 composantes pondérées :
  1. **Marge brute (`/30 pts`)** : calculée sur les articles vendus ayant un prix d'achat renseigné (maximum à partir de 50 % de marge brute).
  2. **Rotation du stock (`/20 pts`)** : vitesse d'écoulement face à la valeur d'achat du stock disponible (maximum à 2 rotations sur la période).
  3. **Recouvrement clients (`/20 pts`)** : poids des dettes clients non encaissées par rapport au CA (`20/20` sans impayé).
  4. **Tendance du CA (`/30 pts`)** : évolution du chiffre d'affaires par rapport à la période précédente équivalente (`15/30` à activité stable, jusqu'à `30/30` en forte hausse).
  - *Note* : tant qu'aucune vente n'a été enregistrée sur la période, la carte affiche un état neutre « En attente de vos premières ventes » (`— / 100`).
- **Projection fin de mois (plan Enterprise, hors restauration)** : estimation du chiffre d'affaires de fin de mois accompagnée d'un bouton `(i)` explicatif. Elle projette le rythme quotidien réel constaté depuis le début du mois (ou depuis la date de création de la boutique si celle-ci a ouvert en cours de mois) sur les jours restants, lissé avec l'historique des 2 mois précédents lorsqu'il existe, et affiche un indice de confiance (*Faible*, *Moyenne*, *Élevée*) basé sur le nombre réel de jours ayant enregistré des ventes.

### Comment accéder aux statistiques détaillées ?
- Boutons en bas du tableau de bord : **Graphiques** et **Historique des mouvements**

---

## 12. Flux d'Activité (Journal)

### À quoi sert le journal d'activité ?
Il trace toutes les actions effectuées dans la boutique : ventes, mouvements de stock, modifications de produits, connexions des employés.

### Comment filtrer l'activité ?
- Par module : Stock, Caisse, CRM, Comptabilité
- Par utilisateur : voir les actions d'un employé spécifique
- Par date

---

## 13. Paramètres de l'Application

Enterprise et Pro mobile reprennent les rubriques de Starter : **Boutique en ligne**, **Ma boutique**, **Aide**, **Mon compte**, **Notifications**, **Mon abonnement** et **Informations**. Les personnes autorisées retrouvent les **Modules de l’organisation**, les **Règles des rappels** et les **Connexions IA** dans **Mon compte**. Sur mobile, **Cuisine** et **Réservations** figurent dans la liste des modules uniquement pour les activités de restauration. **Notifications** conserve les canaux, les seuils et les destinataires e-mail du compte et de la boutique (saisis sous forme de pastilles validées).

Sur mobile, les réglages de la boutique en ligne se chargent indépendamment des autres rubriques. Dans l'espace **E-com** des comptes Starter, Pro et Enterprise, les commandes déjà chargées restent visibles pendant l'actualisation du même filtre.

### Comment changer de langue ?
- **Paramètres** → **Langue** → choisir parmi les 15 langues disponibles

### Comment activer le mode sombre ?
- **Paramètres** → **Thème** → basculer entre Clair et Sombre

### Comment activer/désactiver des modules ?
- **Paramètres** → **Modules actifs**
- Cocher ou décocher : CRM, Comptabilité, Fournisseurs, Marketplace, etc.

### Comment configurer les notifications push ?
- **Paramètres** → **Notifications**
- Activer les alertes pour : stock bas, rupture, produits dormants
- L'application enregistre aussi l'installation mobile avec la langue de l'appareil ou la langue choisie, afin de pouvoir envoyer des notifications adaptées à la langue de l'utilisateur, y compris avant la création d'un compte lorsque l'autorisation push est accordée.

### Je reçois les notifications de plusieurs comptes sur mon téléphone : est-ce normal ?
- Oui, si plusieurs comptes sont mémorisés sur ce téléphone (changement de compte rapide). Chaque compte mémorisé et encore connecté envoie ses notifications.
- Le nom du compte (boutique, nom ou e-mail) précède alors le titre de la notification. La toucher bascule d'abord sur ce compte, puis ouvre l'écran concerné.
- **Se déconnecter** ou **Retirer ce compte** (dans la fenêtre de changement de compte) arrête ses notifications sur ce téléphone et le retire de la liste.
- Si la session d'un compte mémorisé a été fermée (déconnexion depuis un autre appareil, mot de passe changé), il quitte la liste et ne notifie plus ce téléphone. Le changement de compte affiche alors un message et vous laisse sur le compte actuel : ajoutez-le de nouveau avec son adresse e-mail et son mot de passe.

### Quels e-mails automatiques Stockman envoie-t-il, et comment ne plus recevoir les conseils ?
- Après la vérification du compte, un e-mail de bienvenue propose une seule action adaptée au type de commerce : ajouter ses produits pour une boutique ou sa vitrine pour une boulangerie, au choix en collant une liste en texte, en important un fichier CSV ou Excel, ou en reprenant les données de son ancien logiciel ; créer sa carte (plats et boissons) pour un restaurant, un fast-food ou un traiteur. Il ne parle ni du prix ni de la date de fin d'essai : il propose un accompagnement pour créer son catalogue, sa carte ou sa vitrine et faire sa première vente ou prendre sa première commande, en répondant à l'e-mail avec le mot AIDE. Les relances de vérification et de catalogue, carte ou vitrine (après 1, 3 et 7 jours) font de même, sans prix ; le prix ne figure que dans les e-mails de fin d'essai et de facturation. Un compte fournisseur ne reçoit pas ces messages commerçant.
- Si la vérification n'est pas terminée, Stockman relance après 1 heure puis après 1 jour, avec un lien pour la reprendre.
- Les e-mails liés au compte (codes de vérification, fin d'essai, fin d'abonnement, commandes, support) sont toujours envoyés. Les rappels de fin d'essai et d'abonnement indiquent la date et le prix du plan.
- Les e-mails de conseils et de relance (créer son catalogue, sa carte ou sa vitrine, enregistrer sa première vente ou prendre sa première commande, activer son abonnement, revenir après une période d'inactivité, créer son compte après la démo) sont limités : trois envois au plus par sujet (par exemple après 1, 3 et 7 jours, avec un texte différent à chaque fois), puis plus rien. Le push correspondant part 24 heures après l'e-mail, jamais en même temps. Pour un restaurant, seuls les plats et boissons de la carte comptent comme catalogue prêt, pas les ingrédients seuls ; une commande ouverte compte comme première commande, une commande annulée non.
- Les relances catalogue ouvrent le menu Ajouter des produits (import texte, import fichier CSV/Excel, reprise de données d'un ancien logiciel) pour une boutique ou une boulangerie, et l'écran Carte pour un restaurant, dans l'application ou sur le web. Répondre à l'e-mail écrit à l'équipe Stockman (contact@stockman.pro) ; les e-mails de facturation partent de billing@stockman.pro.
- Chaque e-mail de conseils contient en bas le lien **Ne plus recevoir ces conseils par e-mail**. Après confirmation, ces e-mails s'arrêtent ; les e-mails liés au compte continuent. Les messageries comme Gmail proposent aussi un bouton de désinscription qui fait la même chose.
- Les liens contenus dans les e-mails ouvrent une adresse app.stockman.pro.

### Comment cibler les installations sans compte depuis l'administration ?
- Dans **Admin** → **Communication**, choisir la cible **Sans compte**.
- Rédiger le titre et le message dans la langue voulue.
- Filtrer l'audience par pays, langue et plateforme avant l'envoi.
- Choisir une destination au clic si la notification doit ouvrir un écran précis.
- Les installations sans compte reçoivent uniquement des notifications push ; les canaux in-app et e-mail restent réservés aux comptes enregistrés.

### Les notifications admin peuvent-elles ouvrir une section précise ?
- Oui. Depuis **Admin** → **Communication**, le champ **Destination au clic** permet d'ouvrir Accueil, Produits, Ajouter un produit, Alertes, Assistance, Abonnement, Commandes, Caisse, CRM, Comptabilité, Paramètres ou une section précise de **Paramètres**.
- Pour ajouter un lien externe, choisir **Ajouter un bouton de lien**, puis saisir le **Texte du bouton** et son **Adresse du lien (HTTPS)**. Le bouton est visible dans le message sur mobile et sur le web, et dans l'e-mail si ce canal est sélectionné. Il ne remplace pas la destination interne et ne s'affiche pas dans le push système. L'option n'est pas proposée pour les installations sans compte, qui ne reçoivent que le push.
- Sur le web, les réglages incluent notamment **Matériel de caisse** (accessible dans **Boutique**, avec des cartes distinctes pour le paiement sans contact sur smartphone en zone euro, l’imprimante de tickets et le tiroir-caisse, le lecteur de codes-barres USB / Bluetooth, les balances poids-prix et les postes ; les options techniques sont regroupées dans **Options avancées**), **Organisation et pilotage** (modules visibles avec descriptions et règles de rappels intelligents adaptées à la devise du compte) et **Documents & Fiscalité** (taux de TVA rapides selon le pays, aperçu HT/TVA/TTC en direct, aperçu de l’en-tête/pied de ticket et de la numérotation des factures). Sur mobile, **Ma boutique** présente des lignes fermées (icône, titre, sous-titre, chevron), une seule ouverte à la fois, dans l'ordre **Identité**, **Utilisateurs et permissions**, **Matériel de caisse & sans contact**, **Documents**, puis **Fiscalité** et **Connexions IA** ; sur mobile Pro et Enterprise, les modules autorisés et les règles des rappels sont accessibles depuis **Mon compte** ; les anciens liens vers Organisation et pilotage y ouvrent cette rubrique. Les autres réglages couvrent notamment **Compte et application** (nom complet modifiable dans Profil, devise verrouillée à l’inscription sur le web, langue lisible), **Abonnement et facturation**, **Synchronisation** (pastille de statut et bouton d’actualisation manuelle des données), **Boutique active**, **Identité**, **Orange Money** (saisie numérique avec compteur 6 chiffres et statut), **Documents**, **Fiscalité**, **Alertes et notifications**, **Canaux de réception**, **Destinataires** (pastilles e-mail validées), **Support et incidents** (adresse de réponse, ticket, WhatsApp Stockman Pro et Stockman Academy), **Sécurité du compte** (accès direct au mot de passe, code PIN et biométrie), **Informations légales**, **Données et suppression**.
- Quand la notification est envoyée en push, le clic ouvre directement la destination choisie.
- Quand elle est envoyée en in-app, le centre de notifications affiche un bouton **Ouvrir** si une destination existe.
- Quand elle est envoyée par e-mail, l'e-mail contient un bouton **Ouvrir dans Stockman** si une destination existe.
- Pour les installations sans compte, privilégier une destination compatible avec l'étape d'inscription ou d'assistance, car les sections protégées nécessitent un compte connecté.

### Comment utiliser l'aide IA pour rédiger une notification admin ?
- Depuis **Admin** → **Communication**, renseigner l'objectif de la notification dans le bloc **Aide IA**.
- L'IA propose un titre, un message court et une destination au clic cohérente avec la cible.
- La proposition remplit le formulaire, mais l'envoi reste toujours manuel : l'administrateur doit relire puis cliquer sur **Envoyer**.
- L'aide IA doit rester factuelle : elle ne doit pas promettre une remise, un appel ou un résultat qui n'a pas été confirmé.

### Quelles notifications système reçoivent les installations sans compte ?
- Tant qu'aucun compte n'a jamais été créé ou connecté sur l'appareil, l'installation reçoit un rappel quotidien pour créer son compte et commencer à gérer le stock, les ventes et les alertes.
- Le rappel s'arrête **définitivement** dès qu'un compte est rattaché à l'appareil (même si l'utilisateur se déconnecte ensuite) et les jetons push déjà connus sur un compte ou sur une autre installation du même appareil sont exclus et dédoublonnés.
- Le texte est choisi selon la langue enregistrée ; à défaut, les pays francophones reçoivent le français et les autres pays reçoivent l'anglais.

### Que reçoit un compte créé sans produit, sans plat ou sans article en vitrine ?
- Si un compte boutique existe mais qu'aucun produit n'a encore été créé, les relances après 1, 3 et 7 jours ouvrent le menu Ajouter des produits (texte, fichier CSV/Excel ou reprise de données), dans l'application ou sur le web. Un restaurant sans plat ni boisson à la carte reçoit des relances « créer votre carte » ouvrant l'écran Carte ; une boulangerie sans article en vitrine reçoit des relances « créer votre vitrine ».
- Le commerçant peut aussi répondre à l'e-mail pour demander de l'aide à l'équipe Stockman.

### Stockman envoie-t-il des messages WhatsApp ?
- Oui, depuis le numéro WhatsApp dédié de Stockman Pro, uniquement si le commerçant a activé, dans Réglages → Support, l'interrupteur « Messages WhatsApp Stockman ». Il est désactivé par défaut, aucune case n'est proposée à l'inscription, et les comptes existants ne sont jamais inscrits rétroactivement. Activer l'interrupteur programme la bienvenue une seule fois ; le couper arrête les envois futurs.
- Les messages accompagnent le démarrage, avec un vocabulaire adapté au type de commerce : bienvenue automatiquement après l'activation de l'interrupteur, rappel de vérification, aide pour créer les premiers produits ou la carte une seule fois à J+2 si le catalogue ou la carte est vide, première vente ou première commande à J+5 si le catalogue ou la carte existe sans vente ni commande, et félicitations après la première vraie vente ou commande. Chaque message propose une seule action, avec un bouton qui ouvre l'écran utile, par exemple l'import de produits ou la Carte.
- Répondre AIDE sur WhatsApp écrit à l'équipe Stockman, qui répond dans la conversation. Répondre STOP arrête les messages WhatsApp.
- Trois messages marketing d'activation au maximum par commerçant, variantes restaurant comprises. La séquence s'arrête dès que l'action visée est faite : produits ou plats créés, première vente ou commande enregistrée, ou compte vérifié.
- L'équipe Stockman pilote les conversations dans Admin → Support → WhatsApp Stockman Pro, avec les statuts d'envoi et de lecture. Elle peut écouter les vocaux reçus, voir les images, télécharger les fichiers et répondre par texte, vocal, image ou fichier dans la fenêtre de 24 heures. Hors de cette fenêtre, seul un modèle approuvé par Meta peut partir.

### Quelles alertes reçoit l'équipe Stockman ?
- Dans **Admin → Notifications → Alertes admin : qui reçoit quoi**, le superadmin règle les alertes envoyées à l'équipe par e-mail (Resend) et en notification push (Expo) : nouvelle inscription, compte vérifié, première vente d'un commerçant, réponse WhatsApp, échec d'envoi WhatsApp, ticket support nouveau ou réponse, paiement d'abonnement échoué, incident Stripe Connect, incident Boxtal et événement fournisseur important.
- Chaque destinataire peut être réglé séparément : adresse e-mail, événements reçus, canal e-mail activé ou coupé, canal push activé ou coupé. Une adresse externe peut être ajoutée, elle reçoit l'e-mail seulement. Sans routage enregistré, les superadmins reçoivent tout et chaque membre d'équipe reçoit les événements de son périmètre.
- Les alertes sont anti-doublon, regroupées par conversation ou par compte pendant 15 minutes par défaut, et plafonnées par heure et par événement. Chaque envoi, échec ou alerte ignorée est journalisé avec sa raison dans le même écran. Une alerte de nouvelle inscription sans destinataire configuré part en secours à contact@stockman.pro, et un canal en échec est réessayé jusqu'à trois tentatives, journalisées.
- Un bouton **Envoyer une alerte de test** vérifie e-mail et push. Un résumé quotidien optionnel peut partir chaque jour à l'heure choisie.
- Les e-mails d'alertes admin utilisent l'expéditeur dédié `RESEND_ALERTS_FROM_EMAIL` (affiché dans le panneau, avec un avertissement si une adresse destinataire est identique à l'expéditeur). Les appareils mobiles enregistrés sur un compte superadmin continuent de recevoir les alertes push admin même lors de tests sur un compte boutique. Sur le web, une pastille rouge apparaît sur l'entrée **Admin** dès qu'une notification admin ou une conversation WhatsApp non lue est en attente.

### Comment changer le mot de passe ?
- **Paramètres** → **Sécurité** → **Changer le mot de passe**

---

## Filtres d’analyse sur le web

- Dans les vues d’analyse qui les utilisent, ouvrez **Filtres** pour modifier la période, la boutique, la catégorie ou le fournisseur lorsque ces options sont disponibles. La barre repliée affiche la période et les sélections actives. Les listes proviennent des données accessibles sur le compte.
- Pour une période personnalisée, choisissez **Dates**, renseignez les deux dates, puis choisissez **Appliquer**. La date de fin est incluse, et la période est limitée à 365 jours. Le filtre de dates porte sur les ventes de la période ; les niveaux de stock restent ceux d’aujourd’hui.
- Sur téléphone, le menu, le guide de l’onglet et l’assistant sont accessibles dans l’en-tête du back-office.
- Sur le web, le centre d'aide s'ouvre dans un panneau latéral. Lorsque l'écran est assez large, la page reste visible derrière le voile, en thème clair comme en thème sombre.
- Il est recommandé de se connecter depuis un ordinateur pour utiliser Stockman Web plus confortablement. Sur Starter et Pro, **Comprendre l’évolution vers Enterprise** déplie les explications. Les personnes autorisées à gérer la facturation peuvent choisir **Passer à Enterprise** pour afficher directement l’offre, sans déclencher de paiement.

## 14. Plans & Abonnements

### Note backoffice admin (stabilite abonnements)
- Dans l'onglet **Abonnements** du backoffice, si le MRR n'est pas encore fourni par l'API, l'interface affiche `-`.
- Si un compte n'a pas de liens de paiement, l'interface affiche `Stripe: —` sans erreur.

### Quels sont les plans disponibles ?
| Plan | Prix FCFA/mois | Prix EUR/mois | Boutiques | Employés | Web |
|------|----------------|---------------|-----------|----------|-----|
| Starter | 2 500 | 6,99 | 1 | 1 | Non |
| Pro | 4 900 | 9,99 | 2 | 5 | Non |
| Enterprise | 9 900 | 14,99 | Illimitées | Illimités | Oui |

- Sur mobile, **Découvrir Enterprise** ouvre le **Tableau de bord** sur [Stockman Web](https://app.stockman.pro) avec le compte déjà connecté, sans ressaisir son mot de passe. Ce raccourci ne change ni le plan ni les accès : Starter et Pro restent en consultation avant un éventuel changement d'offre.
- Dans **Réglages → Mon abonnement**, les responsables de la facturation peuvent consulter leur formule et comparer les offres sans quitter les réglages. Les actions de paiement ou de restauration restent disponibles selon les droits du compte. Les coordonnées de facturation se trouvent sous les offres.

### Quels onglets voit-on sur mobile ?
- **Starter** : Produits, Caisse, Compta, Clients et Réglages (plus Fournisseurs si l'équipe Stockman a activé ce module pour le compte). Il n'y a pas d'onglet Accueil : les chiffres clés sont dans la Compta. Les messages de l'administrateur (icône mégaphone, affichée quand il y en a, avec le nombre de messages non lus) et le bouton de thème clair/sombre sont dans l'en-tête, sur tous les onglets.
- **Messages de l'administrateur (tous les plans)** : à l'ouverture de l'application mobile, ou au retour dans l'application, chaque message non lu s'affiche d'abord dans une fenêtre, du plus ancien au plus récent (« Message suivant », puis « J'ai compris » ; « Ouvrir » mène à l'écran ou au lien prévu). Fermer la fenêtre marque le message comme lu ; il reste consultable depuis l'Accueil ou l'icône mégaphone. La fenêtre ne s'affiche jamais pendant le guide de démarrage.
- **E-com sur mobile** : Starter, Pro et Enterprise disposent du même onglet et du même espace opérationnel, même si la vitrine publique est désactivée ou pas encore configurée. Ils y retrouvent les commandes, la recherche, les filtres par statut, l'historique, les détails, les actions autorisées et les statistiques. L'erreur de chargement des statistiques ne bloque pas les commandes. La configuration de la vitrine reste dans Paramètres > Boutique en ligne. Les permissions et les contrôles d'accès existants continuent de s'appliquer.
- **Commandes à traiter** : une pastille sur l'onglet E-com (mobile) et sur « Commandes » dans le menu (web) indique le nombre de commandes qui attendent un geste du commerçant : paiement annoncé à vérifier, commande à confirmer, à préparer ou à livrer. Elle se met à jour toute seule, sans notification supplémentaire. Une livraison Denkma en cours, ou Boxtal dont l'étiquette est créée, n'est pas comptée.
- Dans la liste, chaque commande qui attend un geste est entourée d'un halo et porte l'étiquette « À faire » suivie de l'action (par exemple « À faire : Paiement reçu »). L'animation est coupée quand le téléphone ou le navigateur demande moins de mouvement. Une seule action d'avancement est proposée à la fois, dans l'ordre : paiement reçu, confirmer, en préparation, prête, livrer. Seules restent à côté les corrections (« Paiement confirmé par erreur ») et l'annulation.
- **Commandes en ligne sur le web** : le comportement actuel reste inchangé et l'entrée de la barre latérale suit toujours l'activation du site. Les commandes déjà reçues lorsque la vitrine est désactivée restent accessibles depuis le raccourci Commandes des Paramètres.

### Comment mettre à niveau son abonnement ?
- **Paramètres** → **Abonnement** → **Changer de plan**
- Paiement par achat in-app (Play Store ou App Store) dans l'application mobile, ou par carte bancaire (Stripe) sur l'application web, y compris pour les comptes en FCFA

---

## 15. Interface Fournisseur (Portail Supplier)

### Qu'est-ce que le portail fournisseur ?
Les fournisseurs ont leur propre interface dédiée pour gérer leur catalogue et leurs commandes.

Lorsque l'équipe Stockman désactive le réglage global **Fournisseurs**, il n'est pas possible de créer un compte fournisseur, même avec un lien d'invitation. Sur l'écran d'inscription mobile, le profil **Fournisseur** reste visible avec la mention **Bientôt disponible**. Les fournisseurs déjà inscrits conservent leur accès.

### Fonctionnalités du portail fournisseur :
- **Dashboard** : KPIs (CA total, commandes reçues, panier moyen, note des clients)
- **Catalogue** : ajouter/modifier des produits avec prix et disponibilité
- **Commandes reçues** : accepter, refuser, marquer comme expédiée
- **Paramètres** : profil fournisseur, zones de livraison, montant minimum de commande

---

## 16. Scanning de Code-Barres

### Comment scanner un code-barres ?
- Sur mobile : activer la caméra depuis la caisse ou la page produits
- Pointer vers le code-barres — la reconnaissance est automatique
- Si un seul produit correspond au SKU scanné, il est ajouté au panier ou affiché
- En caisse, un scan ajoute une seule unité et déclenche une vibration de confirmation
- Si plusieurs produits actifs de la même boutique partagent le même code-barres, Stockman bloque l'ajout et demande de corriger les fiches produits

### Comment faire un scan en lot (batch scan) ?
- Sur mobile, ouvrir **Produits** → **Ajouter** → **Scan en lot**.
- Scanner plusieurs articles en séquence pour effectuer un comptage ou une mise à jour rapide du stock
- Utile pour les inventaires physiques

---

## 17. Synchronisation Hors-ligne

### L'application fonctionne-t-elle sans Internet ?
- Oui, en mode hors-ligne limité : les données récentes sont mises en cache
- Les ventes effectuées hors-ligne sont synchronisées automatiquement dès que la connexion est rétablie
- L'envoi des actions en attente est entièrement automatique : au retour du réseau, à l'ouverture de l'application, au retour dans l'application et chaque minute tant qu'il en reste. Une coupure du réseau ou du serveur ne consomme pas d'essai : l'action attend simplement le prochain envoi, dans l'ordre où elle a été faite.
- Les données utiles hors ligne (produits, clients, catégories, alertes…) sont rechargées toutes seules toutes les 5 minutes ; il n'y a plus de bouton « Pré-charger ».
- Sur mobile, l'état de la synchronisation (connexion, dernière synchronisation, actions en attente) se trouve dans **Paramètres > Informations**. Le bouton « Synchroniser maintenant » n'apparaît qu'en secours, quand des actions attendent encore.
- Une bannière orange s'affiche en haut quand l'application est hors-ligne

---

## 17 bis. Assistant IA : disponibilité

### Que se passe-t-il si l'assistant IA ne répond pas ?
- Si le service d'IA est momentanément indisponible (crédit ou quota du fournisseur d'IA atteint), l'assistant affiche : « L'assistant IA est momentanément indisponible. Réessayez un peu plus tard ; en attendant, vous pouvez consulter les guides », avec des boutons directs : **Centre d'aide** et **Guide de cet écran** sur mobile, **Guide de cette page** sur le web. Le reste de l'application fonctionne normalement.
- L'équipe Stockman est alertée automatiquement (notification et e-mail) dès la panne, puis quand le service est rétabli. Le tableau de bord admin web (rubrique Monitoring) montre l'état de la génération et de la recherche documentaire de l'assistant, avec un bouton « Tester maintenant ».
- Pour répondre aux questions sur l'application, l'assistant s'appuie sur ce document, les guides et le centre d'aide. Si la recherche par le sens est indisponible, il continue de chercher par mots-clés (accents compris) et reprend la recherche par le sens tout seul dès que le service répond.

### Les fonctions IA ont-elles une limite d'utilisation ?
- Oui, pour les fonctions qui font appel à l'IA générative : chacune a un quota par jour ou par mois selon le plan (par exemple l'analyse du compte de résultat, les clients à risque de départ, le rapport mensuel, la dictée vocale, la caisse vocale, le résumé client). Le quota est compté par compte : le propriétaire et les membres de son équipe partagent la même limite. Une fois le quota atteint, un message indique la limite et la période.
- Le résumé IA du jour est généré une fois par jour et par boutique, puis réaffiché sans nouvel appel quand on rouvre le tableau de bord.
- Les analyses calculées sans IA générative (prévisions, produits dormants, saisonnalité, doublons, score de santé…) n'ont pas de quota d'utilisation ; elles restent seulement réservées aux plans qui les incluent.

## 18. Questions Fréquentes (FAQ)

**Q: Que se passe-t-il quand j'appuie sur l'onglet où je me trouve déjà ?**
R: Sur mobile, l'écran remonte en haut. S'il est déjà en haut, les données sont rechargées, comme en tirant l'écran vers le bas (Accueil, Produits, Finance, Fournisseurs, CRM, Commandes et E-com). Dans les Réglages, l'appui referme la section ouverte et revient à la liste des sections.

**Q: Combien de temps reste-t-on connecté ? Pourquoi l'application me demande-t-elle de me reconnecter ?**
R: Une session reste valable 30 jours sans utilisation ; chaque utilisation la prolonge. Elle prend fin plus tôt après une déconnexion, un changement de mot de passe ou la suppression du compte. Quand le serveur ne reconnaît plus la session, l'application affiche « Session expirée » et ouvre l'écran de connexion ; les actions hors ligne en attente sont conservées et partent après la reconnexion.

**Q: Comment retrouver une vente passée ?**
R: Aller dans **Activité** et filtrer par "Caisse", ou dans **Comptabilité** pour les ventes d'une période.

**Q: Comment savoir quels produits se vendent le mieux ?**
R: **Comptabilité** → graphique **Produits les plus vendus** ou demander à l'IA "Quels sont mes meilleurs produits ?"

**Q: Comment corriger une erreur de stock ?**
R: Pour un produit : aller sur la fiche du produit → **Sortie** ou **Entrée** avec la raison "Correction". Pour plusieurs produits : sur le web utiliser **Stock → Édition rapide du stock** ; sur mobile utiliser **Produits → Sélection → Modifier le stock**. Saisir le stock réel : Stockman crée les mouvements d'écart.

**Q: Comment supprimer un produit ?**
R: Fiche produit → bouton **Supprimer** (ou trois points → Supprimer). Attention : les ventes passées conservent la trace du produit.

**Q: Comment réinitialiser le mot de passe d'un employé ?**
R: **Utilisateurs** → fiche de l'employé → **Réinitialiser le mot de passe** → partager les nouveaux identifiants.

**Q: Comment voir les mouvements de stock d'un produit spécifique ?**
R: Fiche produit → **Historique** → liste de toutes les entrées/sorties avec date, raison et utilisateur.

**Q: L'IA peut-elle me donner mes statistiques de ventes ?**
R: Oui, l'assistant peut accéder aux données en temps réel. Posez des questions comme : "Quel est mon CA aujourd'hui ?", "Quels produits sont en rupture ?", "Donne-moi mes meilleures ventes du mois".

**Q: Comment configurer un PIN de sécurité ?**
R: **Paramètres** → **Sécurité** → **Configurer le PIN** — le PIN permet un accès rapide sans ressaisir le mot de passe complet.

**Q: Comment imprimer un ticket de caisse ?**
R: Après validation d'une vente, l'écran de confirmation propose : Imprimer, Envoyer par WhatsApp, ou Envoyer par Email.

**Q: Comment voir les produits proches de leur date de péremption ?**
R: **Tableau de bord** → section **Alertes Péremption**, ou **Alertes** → filtre Péremption.

### Administration des boutiques
- Les listes **Utilisateurs** et **Boutiques** de l'administration excluent les comptes et les boutiques de démonstration. Les sessions de démonstration restent consultables dans l'onglet **Démos**.
- **Mode démo par pays** : les prix de démonstration sont adaptés à la devise du pays choisi, jamais repris tels quels avec un autre symbole. Exemple : le sac de riz de 25 kg vaut 18 500 FCFA au Sénégal et environ 28 € en France. Produits, stocks, caisse, accueil et boutique affichent la devise du compte partout, sans FCFA résiduel hors zone franc CFA.
- Le backoffice admin permet d'ouvrir une boutique pour consulter son inventaire réel.
- Chaque produit affiche son état de stock, sa valeur, ses lots, sa prochaine date de péremption et ses alertes actives.
- Les péremptions sont distinguées par statut : expiré, à surveiller ou valide.
- Les filtres admin permettent de cibler rapidement les ruptures, les stocks bas et les produits proches de la péremption.
### Pilotage de l'administration (équipe Stockman)
- **À traiter aujourd'hui** : en tête de la vue d'ensemble, l'admin liste nominativement les tickets support en attente (les plus anciens et les urgents d'abord), les paiements en échec des 7 derniers jours, les abonnements qui se terminent sous 7 jours, les essais qui se terminent sous 3 jours, les litiges ouverts et les clients payants sans connexion depuis 14 jours. Un clic sur un client ouvre sa fiche. Les comptes de démonstration et ceux de l'équipe sont exclus.
- **Suivi & stats** : l'onglet admin du même nom suit une cohorte d'inscrits (période, pays, forfait et surface filtrables) de l'inscription à la vérification, au premier produit, à 5 puis 10 produits et à la première vente, avec délais médians. « Première vente sous 7 jours » est le pourcentage des comptes vérifiés depuis au moins 7 jours ayant fait leur première vente sous 7 jours, aussi présentée par semaine. Les listes de blocage distinguent les non-vérifiés, les vérifiés sans produit, les produits sans vente et les comptes ayant vendu avec moins de 5 produits ; chaque ligne ouvre la fiche, peut être marquée « Contacté » et permet de relancer le guide. L'efficacité des relances e-mail, push et WhatsApp compte les envois, échecs, clics sur les liens signés Stockman, réponses et STOP WhatsApp, puis les produits et la première vente dans les 7 jours, par commerçant unique. La livraison et la lecture ne sont connues que pour WhatsApp ; pour l'e-mail et le push, l'admin affiche « Inconnu » plutôt qu'un zéro tant que leurs webhooks de lecture ne sont pas branchés. Le coût WhatsApp est estimé par pays et catégorie quand le tarif est connu. Le même onglet supervise WhatsApp (interrupteur, configuration, échecs, qualité/limite Meta et statuts des modèles si l'identifiant du compte WhatsApp Business est configuré côté serveur), Stripe Connect (boutiques connectées, encaissement, actions requises, dernier webhook) et Boxtal (boutiques connectées, webhook enregistré, dernier événement connu), avec une file d'incidents commune. Les clés des commerçants ne sont jamais affichées.
- **Recherche globale** : le champ en haut de l'admin (raccourci Ctrl K) retrouve un compte par nom, e-mail ou téléphone (avec ou sans espaces ni indicatif), une boutique par son nom et un ticket par son objet.
- **Fiche client, onglet Historique** : abonnement en cours (forfait, statut, moyen de paiement, fin de période, délai de grâce, lecture seule), derniers événements de paiement, derniers tickets support et actions admin faites sur le compte.
- **Journal admin** : chaque modification faite depuis l'admin est enregistrée avec son auteur, sa date, le compte concerné et son résultat (réussie ou en échec). Les mots de passe, jetons et codes ne sont jamais copiés dans le journal. Le journal ne couvre que les actions faites après sa mise en place.
- **Équipe et accès** : le superadmin peut donner à un membre de l'équipe un accès limité à certains périmètres : Support, Finance, Comptes, Catalogue, Communication, Statistiques. L'accès se règle dans la fiche du compte, onglet Infos. Un compte de boutique (employé) ou de fournisseur ne peut pas recevoir cet accès : il faut créer un compte dédié. Un compte commerçant qui reçoit l'accès ne gère plus de boutique tant que l'accès est actif ; le retrait lui rend son rôle précédent.
- Les accès de l'équipe, la base de données, la sécurité, les modules, le journal admin et les changements de forfait (fiche d'un compte ou en masse) restent réservés au superadmin. Un membre de l'équipe ne peut jamais modifier le compte d'un autre membre de l'équipe.
- **Changement de forfait depuis l'admin** : le superadmin peut passer un compte en Starter, Pro ou Enterprise depuis sa fiche (onglet Infos, carte **Forfait**) dans l'admin web, depuis la carte du compte dans l'admin mobile, ou en masse depuis la liste Utilisateurs après sélection. L'effet est immédiat sur mobile et web, le changement est tracé dans le journal admin, et l'expiration d'un essai ou d'un ancien abonnement ne l'annule pas : seul un nouveau paiement ou un autre changement admin le remplace. Un abonnement payant en cours (Stripe, RevenueCat) n'est ni modifié ni annulé par ce changement.
- **Essai gratuit à l'inscription** : par défaut, un nouveau commerçant reçoit un mois d'essai gratuit (30 jours). Le superadmin peut changer cette durée de 1 à 12 mois dans l'onglet **Abonnements** de l'admin. La nouvelle durée s'applique aux comptes créés ensuite ; les comptes existants ne changent pas. Les écrans d'inscription (application mobile, application web Enterprise, site stockman.pro) affichent la durée en vigueur.
- **Mois gratuits** : en plus de l'essai d'inscription, l'admin peut offrir depuis la fiche du compte (onglet Infos) de 1 à 12 mois gratuits supplémentaires (30 jours par mois). Les mois s'ajoutent à la fin de l'essai en cours ; si l'essai est terminé, ils partent du jour même et le compte retrouve l'accès complet. Le commerçant est prévenu par une notification dans l'application, une notification push et un e-mail, qui indiquent la nouvelle date de fin d'essai. Les rappels de fin d'essai (7 jours et 1 jour avant) repartent pour la nouvelle date. Un compte qui paie déjà son abonnement ne reçoit pas de mois gratuits : on lui accorde un délai de grâce. Cette action demande le périmètre Finance. En cas d'erreur (par exemple une offre faite deux fois), le bouton **Annuler la dernière offre** remet la fin d'essai d'avant cette offre ; on peut répéter l'opération pour remonter offre par offre. L'annulation est refusée si la fin d'essai a changé depuis l'offre (nouveau paiement, autre modification). L'admin choisit de prévenir ou non le commerçant : s'il le prévient, celui-ci reçoit une notification dans l'application et un e-mail de correction indiquant la vraie date de fin d'essai. L'annulation apparaît dans l'historique du compte et dans le journal admin.
- **Produits** : l'onglet s'ouvre sur une vue **Analyse** (données recalculées toutes les 5 minutes, filtrables par pays et secteur, démonstrations exclues) :
  - **Qualité des fiches** : nombre de produits sans prix de vente, sans prix d'achat, avec un stock négatif, sans catégorie ou sans code-barres, et la liste des commerçants à accompagner en priorité (un clic ouvre leur fiche) ;
  - **Produits les plus vendus sur 30 jours**, classés par nombre de commerçants qui les vendent puis par quantité (ventes payées uniquement) ;
  - **Produits à ajouter au catalogue** : produits créés à la main par au moins deux commerçants et absents du catalogue proposé, avec leur prix médian par devise. « Ajouter au catalogue » crée une fiche en brouillon à relire dans l'onglet Catalogue ; si une fiche existe déjà en attente de relecture, le bouton « Vérifier la fiche existante » la propose directement aux commerçants.
- La vue **Liste des produits** est paginée (50 par page) ; ses compteurs portent sur tous les produits filtrés, et le stock bas suit le seuil fixé par le commerçant. L'admin ne supprime plus de produit de commerçant. Seul le superadmin peut retirer un produit de la vente, avec un motif enregistré dans le journal admin.
- **Catalogue** : quatre sous-onglets. **Fiches** (création, correction, fusion, publication, création en lot), **Usage et prix**, **Couverture** et **Catalogues fournisseurs** (ancien onglet « Adoption catalogue », qui mesure les produits des fournisseurs reliés par les commerçants).
- **Usage et prix** : pour chaque fiche, le nombre de boutiques qui l'ont (produit ajouté depuis le catalogue, ou même code-barres, ou même nom), dont les ajouts suivis, le nombre de boutiques qui l'ont vendue sur 30 jours et les quantités, le prix de référence et le prix médian pratiqué par pays. Filtres : les plus utilisées, jamais utilisées, écart de prix, en attente de relecture. L'écart de prix n'est calculé que pour une fiche liée à un seul pays, avec au moins 3 prix observés ; il est signalé au-delà de 30 %. Les produits ajoutés depuis le catalogue gardent désormais le lien vers leur fiche.
- **Couverture** : tableau secteur × pays avec, pour chaque case, le nombre de fiches proposées et le nombre de commerçants ; les cases avec des commerçants mais moins de 10 fiches sont signalées et listées dans « À compléter en priorité ».
- **Comptes supprimés** : la liste **Utilisateurs** de l'admin affiche aussi les comptes supprimés, barrés, avec le statut « Supprimé ». Les colonnes **Inscription** et **Suppression** donnent la date de création du compte et la date de suppression, avec son origine : par l'utilisateur lui-même ou depuis l'admin (avec le nom de l'admin). Le filtre de statut « Supprimés » n'affiche qu'eux. Pour chaque compte supprimé, l'admin garde seulement le nom, l'e-mail, le téléphone, le pays, le forfait, le fait qu'il payait ou non, le nombre de boutiques et les dates ; les ventes, produits et clients sont effacés. Pour les comptes supprimés avant cette évolution, seuls le nom, l'e-mail et la date de suppression sont connus. L'export CSV inclut ces colonnes.


---

## Stockman Academy — Formation certifiante en gestion de commerce

Stockman Academy est la plateforme de formation certifiante intégrée à Stockman, conçue pour aider les commerçants à maîtriser la gestion moderne de leur boutique et à obtenir un certificat de compétences vérifiable.

### Accès selon les plans
- **Tous les plans (Starter, Pro et Enterprise)** : la formation se déroule sur le **portail web dédié `/academy`** (sans ouvrir le tableau de bord web ERP réservé à Enterprise). Dès que l'académie est activée dans l'admin, un raccourci **Stockman Academy** est accessible directement dans l'en-tête de l'application (mobile et web), en **premier module des Paramètres mobiles** (juste avant *Boutique en ligne*), sur les écrans de connexion (web et mobile), ainsi que dans la barre latérale du web Enterprise.
- **Passerelle d'évolution** : le **Niveau 1** (Fondamentaux) est 100 % réalisable dès **Starter** ; les **Niveaux 2 et 3** (Pilotage, CA & Marges, Compta complète, Fournisseurs & stock, Alertes & Équipe pour le N2 ; Multi-boutiques, E-com, Fidélisation CRM, Fiscalité B2B, Bancabilité & IA pour le N3) sont inclus avec **Enterprise** (ou déblocables par code cohorte) et constituent une passerelle directe **Starter → Enterprise** et **Pro → Enterprise** (pas de passerelle Starter → Pro).

### Parcours Niveau 1 : Fondamentaux de la Gestion Commerciale
Le Niveau 1 comprend **5 modules** (15 leçons interactives pas à pas avec simulateurs, 20 questions de quiz et **5 missions pratiques réelles** vérifiées sur le compte du commerçant) :
1. **Produits, prix et marges** (noms clairs, calcul du gain réel, remises et prix moyen CMP) — Mission : structurer au moins 3 produits actifs avec prix d'achat et prix de vente renseignés.
2. **Caisse et encaissements** — Mission : enregistrer au moins 1 vente réelle en Caisse.
3. **Stock, ruptures et inventaire** (suivi des pertes, stock minimum et comptage rapide en 15 minutes) — Mission : tracer au moins 1 mouvement de stock motivé.
4. **Clients et ventes à crédit** — Mission : créer au moins 1 fiche client.
5. **Rentabilité et trésorerie** — Mission : définir le solde de départ (Argent disponible) ou enregistrer au moins 1 dépense en Compta.

### Parcours Niveau 2 : Pilotage, CA & Marges, Compta complète, Fournisseurs, Alertes & Équipe (Enterprise)
Le Niveau 2 comprend **6 modules** (18 leçons interactives avec 5 simulateurs métier, 24 questions de quiz et **6 missions pratiques réelles**) :
1. **Pilotage & KPIs** : lire son tableau de bord en 3 minutes, repérer ses produits stars et dormants (simulateur de rotation), comparer ses périodes et exploiter les analyses IA.
2. **CA, marges & pertes** : distinguer chiffre d'affaires, marge brute et bénéfice net, chiffrer l'impact des fuites (pertes de stock, remises, hausses non répercutées, simulateur fuites de marge) et améliorer la rentabilité par rayon.
3. **Comptabilité complète & conformité** : les 4 vues (Vue d'ensemble, Boutique physique, E-com, Trésorerie), compte de résultat complet et seuil de rentabilité (simulateur), registre inaltérable, clôtures, factures et exports PDF/Excel.
4. **Fournisseurs, commandes & stock avancé** : calcul de la juste quantité à commander et du budget fournisseur (simulateur), contrôle à la réception, bons de commande, édition rapide en lot, scan en lot et étiquettes QR Code.
5. **Alertes intelligentes & routine anti-pertes** : codes couleur (Rupture, Stock bas, Péremption < 30 jours, Produit dormant, Surstock), promo anti-gaspillage avant péremption (simulateur) et routine quotidienne de 5 minutes.
6. **Équipe, permissions & contrôle interne** : rôles Propriétaire / Manager / Employé, permissions par module (Aucun / Lecture / Écriture), partage WhatsApp des identifiants, PIN de sécurité et revue hebdomadaire du Flux d'activité.

### Parcours Niveau 3 : Multi-boutiques, E-com, Fidélisation CRM, Fiscalité B2B, Bancabilité & IA (Enterprise)
Le Niveau 3 comprend **6 modules** (18 leçons interactives avec 5 simulateurs métier, 24 questions de quiz et **6 missions pratiques réelles**) :
1. **Multi-boutiques & expansion** : les 4 feux verts avant d'ouvrir une 2e boutique, comparaison de rentabilité réelle entre boutiques (simulateur) et pilotage à distance sur Stockman Web Enterprise.
2. **Boutique en ligne (E-com) & livraisons** : vitrine `/shop/...`, domaine personnalisé vérifié, traitement pas à pas des commandes (`Paiement reçu → Confirmer → En préparation → Prête → Livrer`), frais de livraison tiers isolés du CA et statistiques de conversion (simulateur entonnoir E-com).
3. **Fidélisation avancée, CRM & campagnes** : paramétrage des points et paliers rentables, segmentation (VIP, anniversaires, clients inactifs), campagnes SMS/E-mail et mesure du gain net fidélité (simulateur).
4. **Fiscalité, facturation B2B & TVA** : distinction HT/TVA/TTC (simulateur), encadrement des délais de paiement B2B, factures PDF avec TVA et archivage du registre inaltérable.
5. **Dossier financier & bancabilité** : critères des banques/microfinances, règle de prudence des 30–35 % du bénéfice net (simulateur capacité de remboursement) et constitution d'un dossier complet avec exports Stockman et certificat QR.
6. **Prévisions, stratégie & pilotage par l'IA** : analyses automatiques sans quota (prévisions, dormants, saisonnalité, doublons, score de santé), assistant IA + résumé du jour et plan d'action chiffré sur 90 jours.

### Examen final et certificat vérifiable
- Une fois toutes les leçons, les quiz de module (seuil 75 %) et les missions réelles validés, le commerçant peut lancer l'**examen final chronométré** : **25 questions** en **30 minutes** pour le Niveau 1 (5 par module) ou **30 questions** en **35 minutes** pour les Niveaux 2 et 3 (5 par module), seuil de réussite **80 %** (mention *Bien* dès 85 %, *Très bien* dès 92 %).
- En cas de réussite, Stockman délivre immédiatement un **Certificat de compétences** au format **PDF A4 imprimable** signé par le **Fondateur de Stockman**, muni d'un identifiant unique (`STK-ACAD-AAAA-XXXXXX`) et d'un **QR code** pointant vers la page publique de vérification `/certificat/<CODE>`.
- **Administration (Admin > Academy)** : Stockman Academy est **désactivée par défaut** jusqu'à son activation explicite dans **Admin > Academy** (avec un mode aperçu permanent pour les administrateurs). L'onglet permet d'activer ou de désactiver globalement la formation et de régler **par niveau (N1, N2, N3)** l'activation du niveau, les plans autorisés (**Starter**, **Pro**, **Enterprise**), l'ouverture ou mise en pause de l'examen final, son mode d'accès (*gratuit*, *Enterprise uniquement* ou *code d'accès / cohorte*), le seuil de réussite et la durée. Il permet aussi de modifier le signataire et la co-signature partenaire, de créer et gérer des codes de cohortes ciblés sur un ou plusieurs niveaux, de suivre l'entonnoir par module et la progression de chaque apprenant, ainsi que de filtrer par niveau, consulter, télécharger ou révoquer/réactiver les certificats délivrés. Un sous-onglet **Programme & Leçons** permet également de modifier, ajouter, réordonner, masquer/supprimer en direct les modules, leçons, étapes interactives (simulateurs et mini-exercices), quiz de modules, missions pratiques et questions d'examen de chaque niveau (N1, N2, N3) sans redéploiement, avec restauration possible vers le programme d'origine.

## Paiements Orange Money Sénégal (QR dynamique, Max It & Webhooks)

Stockman intègre l'API officielle **Orange Money Sénégal (Sonatel)** sur trois parcours distincts, en respectant strictement la séparation des encaissements :

1. **Abonnements Stockman (`Starter`, `Pro`, `Enterprise` en `XOF`)** :
   - Le commerçant clique sur **« Payer par Orange Money (QR / Max It) »** dans **Abonnement**.
   - Stockman génère un QR code dynamique (valable 5 minutes) et un lien profond **Max It / Orange Money** via le code marchand de Stockman (`ORANGE_MONEY_MERCHANT_CODE`).
   - Dès réception de la notification webhook, l'abonnement est automatiquement activé pour **30 jours** et journalisé dans l'historique de facturation.

2. **Boutique en ligne e-commerce (`/shop/{slug}` + Denkma Pro)** :
   - Chaque commerçant au Sénégal renseigne son propre **code marchand Orange Money à 6 chiffres** directement dans **Paramètres > Ma boutique > Encaissement Orange Money** (Web et Mobile, également synchronisé dans **Paramètres > Boutique en ligne > Paiement** (`orange_money_merchant_code`)), sans avoir besoin d'activer la boutique en ligne pour encaisser en caisse physique.
   - Le client paie **en une seule fois le total de sa commande (articles + livraison)** directement vers le code marchand du commerçant ; Stockman ne collecte jamais ces fonds.
   - Sur la page de suivi de commande, si le commerçant a configuré un code marchand, un QR code dynamique et un lien **Max It** sont générés automatiquement (tout en conservant l'affichage du numéro manuel et du bouton « J'ai payé » en repli si un numéro téléphone est aussi renseigné).
   - Dès confirmation par webhook Orange Money, Stockman passe automatiquement le paiement à **`paid`** (`confirmed_by="orange_money"`), confirme la commande (`pending` → `confirmed`), réserve le stock et déclenche `ecommerce_denkma_service.validated(...)` si la livraison est assurée par **Denkma Pro** (réservation du transport sur le compte prépayé Denkma Pro du commerçant).

3. **Caisse physique (POS Web & Mobile)** :
   - Si le commerçant dispose d'un code marchand à 6 chiffres dans ses réglages, le bouton **« QR Orange Money »** s'affiche sur la caisse web et mobile.
   - Le QR code généré pour le montant exact du panier permet au client de scanner ou d'ouvrir Max It ; la caisse interroge automatiquement le statut toutes les 3 secondes et clôture la vente dès que le paiement est confirmé.

4. **Sécurité & Mode Sandbox** :
   - Les webhooks (`POST /api/webhooks/orange-money`) sont vérifiés via `ORANGE_MONEY_WEBHOOK_SECRET` et traités de façon **idempotente** sur `db.orange_money_payments`.
   - En environnement `ORANGE_MONEY_ENV=sandbox`, un bouton et l'endpoint `POST /api/orange-money/sandbox/simulate/{payment_ref}` permettent de tester les 3 flux de bout en bout (strictement bloqués en **HTTP 403** en production).

## Studio Boutique avancé & Assistant IA e-commerce

L'éditeur visuel de la boutique en ligne ([EcommerceThemeEditor.tsx](file:///c:/Users/Utilisateur/projet_stock/web-app/src/components/EcommerceThemeEditor.tsx)) combine la simplicité de prise en main et la personnalisation avancée :

1. **Personnalisation visuelle complète** :
   - **5 ambiances de couleurs** (`Clair`, `Crème`, `Sable chaud`, `Sombre`, `Nuit indigo`) complétées par une **couleur secondaire** (`secondary_color`) en plus de la couleur de marque.
   - **Contrôle des boutons, espacements et photos** : style de bouton (`Plein`, `Contour`, `Doux`), espacement vertical des sections (`Compact`, `Équilibré`, `Aéré`), ratio photo produit (`Carré 1:1`, `Portrait 3:4`, `Paysage 4:3`), fond modulable par section (`Standard`, `Fond teinté`, `Contraste fort`), en-tête transparent sur la page d'accueil, liens sociaux (`Instagram`, `TikTok`, `Facebook`) et badges automatiques **Orange Money**, **Wave** et **Denkma** en pied de page.
   - **Nouvelles sections** :
     - **Barre de réassurance** (`trust-bar`) avec garanties et icônes (livraison, paiement Orange Money/Wave, support WhatsApp).
     - **Produit vedette** (`featured-product`) permettant d'acheter le best-seller directement depuis la page d'accueil.
     - Affichage automatique d'un badge de tension de stock (`Plus que X`) lorsque la quantité disponible est comprise entre 1 et 3.
   - **Classement intelligent et sélection manuelle des produits** : tri des sections produits, collections et du catalogue par **Recommandés** (avec photo et populaires en tête), **Nouveautés**, **Meilleures ventes** (volume vendu sur 90 jours), **Prix croissant/décroissant**, **Ordre alphabétique**, ainsi qu'un **sélecteur visuel de produits** (recherche dans le catalogue réel, sélection par clic et réordonnancement par flèches ↑/↓) pour fixer l'ordre des produits phares (`pinned_products`) et choisir le produit mis en avant (`product_query`).

2. **Mode Rapide / Mode Avancé & Relooking IA économique** :
   - Le Studio visuel propose un basculeur **Rapide** (identité, couleurs, polices, boutons et textes essentiels) / **Avancé** (marges, fonds par section, réseaux sociaux, pages sur mesure).
   - La carte **« Relooker ma boutique avec l'IA »** extrait automatiquement les couleurs dominantes du logo en local (**0 appel IA**), puis interroge `gemini-2.5-flash` en un seul appel JSON compact (`POST /api/ecommerce/site/theme/ai-generate`) en s'appuyant sur les vrais produits du commerçant.
   - Le résultat est enregistré uniquement en **brouillon** (jamais publié sans validation), dans la limite d'un quota mensuel de **5 générations / mois** (Starter / Pro) ou **15 / mois** (Enterprise).

## Livraison générique et promotions de la boutique en ligne

### Comment proposer ma propre livraison, sans Boxtal ni Denkma ?

Dans les réglages de la boutique en ligne, étape « Livraison », section
« Livraison de la boutique (zones, retrait, local) » : activez la livraison,
créez des zones (pays, régions, villes, préfixes de code postal) et des tarifs
(forfait, selon le poids, selon le montant du panier). La zone la plus précise
gagne : code postal et ville passent avant le pays. Le franco de port n'existe
que si vous saisissez un seuil ; le panier du client affiche alors le montant
restant pour la livraison offerte. Le retrait en boutique et la livraison
locale (villes ou préfixes) sont des modes distincts, avec leurs prix saisis.
Un tarif au poids exige un poids saisi sur chaque produit ou variante du
panier. Boxtal, Denkma et votre livraison coexistent : le client choisit, et
le serveur recalcule les frais à la commande en refusant tout mode non proposé
pour la destination. Aucun montant n'est pré-rempli.

### Comment créer un code promo ou une remise automatique ?

Même étape, section « Promotions et codes promo » : pourcentage, montant fixe
ou livraison offerte, par code saisi par le client ou automatiquement dès un
montant ou une quantité minimum. Dates, limite totale, limite par client
(e-mail ou téléphone), panier minimum, produits et catégories concernés sont
jugés par le serveur ; un code invalide affiche un message clair. Par défaut,
une promotion ne se cumule pas : cochez « Cumulable » pour l'autoriser. Le
prix barré se saisit sur la fiche produit ou la variante et s'affiche à côté
du prix de vente. Le suivi de la section donne l'usage, les remises, le panier
moyen et les commandes par mode de livraison ; la remise est tracée sur la
commande et dans la vente comptable.

## Collections et pages politiques de la boutique en ligne

### Comment regrouper des produits dans une collection ?

Dans les réglages de la boutique en ligne, créez une collection (par exemple
« Nouveautés » ou « Soldes d'été ») : titre, description, image, textes de
référencement et adresse de la page (déduite du titre, sans accents, par
exemple `soldes-d-ete`). Choisissez les produits un par un, dans l'ordre
d'affichage voulu, et/ou des catégories entières : les produits des
catégories s'ajoutent après les produits choisis, sans doublon. Seuls les
produits publiés de la boutique apparaissent sur la page. Une collection
désactivée n'est plus visible par les clients, et son adresse répond comme
si elle n'existait pas. Les collections activées sont proposées sur la
boutique avec leur nombre de produits et figurent au plan du site.

### Comment publier mes conditions, retours, livraison et mentions légales ?

Cinq pages politiques sont prévues : conditions générales de vente,
politique de confidentialité, retours et remboursements, livraison et
mentions légales. Saisissez votre propre texte pour chaque page que vous
voulez afficher, puis activez-la : elle apparaît alors sur votre boutique
(pied de page) et au plan du site. Aucun texte n'est pré-rempli à votre
place, et une page activée sans texte ne peut pas être publiée. Pensez à
relire vos textes quand vos conditions changent : la date de mise à jour de
chaque page est enregistrée automatiquement.

## Comptes clients et avis produits de la boutique en ligne

### Comment mes clients se connectent-ils à ma boutique ?

Par le bouton compte en haut de la boutique, **sans mot de passe** : le client
saisit son e-mail, reçoit un code à 6 chiffres valable 10 minutes et le
saisit. À la première connexion, son compte est créé automatiquement et ses
commandes déjà passées avec cet e-mail apparaissent dans « Mes commandes ».
Il y retrouve aussi ses adresses enregistrées (qui préremplissent les
commandes suivantes), ses favoris synchronisés, ses avis et son profil
(déconnexion et suppression du compte possibles). Une commande passée en étant
connecté est rattachée au compte. Un compte est propre à chaque boutique.
La connexion se fait par e-mail uniquement pour le moment ; sans e-mail, le
client commande sans compte, comme avant.

### Comment fonctionnent les avis produits ?

Un client connecté laisse un avis (1 à 5 étoiles, titre facultatif, texte)
depuis la fiche produit. **Aucun avis n'est publié sans votre approbation**,
sauf si vous activez la publication automatique des achats vérifiés. Le badge
« Achat vérifié » n'apparaît que si une commande **livrée** de ce client
contient le produit. Vous pouvez réserver les avis aux achats vérifiés.
Un seul avis par client et par produit : renvoyer modifie l'avis et le remet
en modération. Les liens et coordonnées personnelles sont refusés. Après une
livraison, l'e-mail au client l'invite à laisser un avis depuis son compte.

### Où modérer les avis et régler les comptes clients ?

Réglages de la boutique en ligne, étape « Comptes clients et avis », sur
mobile et sur le web (écriture web réservée à Enterprise, comme les autres
réglages du site ; modération mobile pour tous les plans). Vous y activez ou
coupez les comptes clients et les avis, réglez les achats vérifiés, approuvez,
refusez ou retirez un avis et répondez publiquement. Vous êtes prévenu par
notification quand un avis attend votre validation. L'e-mail du client ne
s'affiche jamais dans les avis ni dans la modération. Le panneau donne aussi
le nombre de comptes clients créés et la note moyenne des avis publiés.

### Customer accounts and product reviews (English)

Customers sign in to the store passwordless with a 6-digit email code valid
10 minutes; the account is created on first sign-in and past orders placed
with that email appear in the history, along with saved addresses,
synchronised favourites, their reviews and profile (sign-out and account
deletion included). Signed-in customers can review products (1 to 5 stars);
no review is published without merchant approval, unless automatic publishing
of verified purchases (delivered order containing the product) is enabled.
Merchants can limit reviews to verified purchases, approve, reject, unpublish
and publicly reply from Settings → Online store → “Customer accounts and
reviews” on mobile and web. Customer email addresses are never shown in
reviews. Sign-in is email-only for now; guests can still order without an
account.


## Argent, stock, dette (bloc 1, 20 décembre 2026)

- Une vente à crédit exige un client associé ; chaque paiement du split est positif, d'un moyen connu, et la somme couvre exactement le total. Paiements et client sont validés avant tout déstockage.
- Les quantités demandées sont agrégées par produit avant le contrôle de stock.
- Un retour rembourse la part nette de la remise commande et recalcule la TVA restante.
- La marge brute est hors TVA collectée ; le split est réparti par moyen réel ; l'encaissé exclut la part crédit et les ventes non terminées.
- Bornes API : quantités, prix et TVA négatifs refusés ; mouvement de stock strictement positif ; paiement de dette supérieur à la dette refusé ; suppression d'un client avec dette bloquée.

## Hors ligne, comptes, sécurité (bloc 2, 20 décembre 2026)

- Mot de passe oublié, mobile et web : saisir l'adresse e-mail, recevoir un lien valable une heure, choisir un nouveau mot de passe sur le web. La réponse est identique que le compte existe ou non ; les anciennes sessions sont fermées après réinitialisation.
- Les actions hors ligne mobile et web sont cloisonnées par compte et boutique. Une déconnexion ou un changement de compte ne supprime pas une vente encaissée en attente ; elle repart seulement quand le même compte et la même boutique sont actifs. Les refus définitifs vont en lettre morte, l'ordre est conservé, et la clé d'idempotence inclut le compte et la boutique.
- Module Fournisseurs coupé : le portail fournisseur est fermé aussi côté serveur.
- Orange Money par QR boutique : refusé côté serveur hors Sénégal en XOF, même si un code marchand existe.
- Statistiques e-commerce financières : droit comptabilité requis, le droit stock seul ne suffit pas.
- CORS de production : localhost n'est plus autorisé avec les cookies de session.

## Facture et avoir (bloc 3, 20 décembre 2026)

- Plusieurs factures libres par commerçant ; une seule facture par vente et par commande en ligne (réappuyer sur « Facture » rouvre la même).
- Numérotation unique et continue par entité : boutiques et préfixes ne créent plus de suites parallèles, factures et avoirs partagent la même suite.
- Facture d'une commande en ligne, depuis la commande (mobile et web) : montant dû/payé, articles, remise, livraison, HT / TVA / TTC détaillés, adresse de facturation et identifiant professionnel si le client les a donnés au paiement (« Facture pour une entreprise ? », facultatif), sinon adresse de livraison.
- Avoir depuis la facture d'origine (Comptabilité → Factures → Créer un avoir) : motif en un toucher, quantités à annuler préremplies, total ou partiel, mêmes taux de TVA, montants négatifs, référence et date de la facture d'origine. Un avoir ne dépasse jamais ce qui reste à annuler ; la facture d'origine devient « annulée » ou « partiellement annulée ».
- Facture libre : montants positifs seulement, remise appliquée avant la TVA, client de la boutique active seulement, case « Déjà payée » sinon « À payer ». Corriger une facture émise passe par un avoir, jamais par une ligne négative.
