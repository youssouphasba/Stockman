# Paiement sans contact NFC (Tap to Pay sur smartphone)

Le module **Tap to Pay NFC** permet aux commerçants éligibles d'encaisser par carte sans contact (CB, Visa, Mastercard, American Express), Apple Pay et Google Pay directement sur leur smartphone, sans terminal de paiement (TPE) physique et sans abonnement fixe.

## Éligibilité géographique

- **Éligible** : France et pays de la zone euro en **EUR** (FR, BE, DE, AT, ES, IT, PT, NL, IE, FI, LU, EE, LT, LV, SK, SI, CY, MT, GR, HR, BG).
- **Non exposé hors zone euro** : aucun bouton ni appel API n'apparaît pour le Sénégal, la zone UEMOA (XOF) ou les boutiques hors zone euro, qui continuent d'utiliser leurs moyens locaux (Wave, Orange Money, espèces, crédit).

## Modèle de coût et encaissement

- **0 € d'abonnement matériel** : pas de TPE à acheter ni à louer.
- **0 % de commission Stockman** : les fonds arrivent directement sur le compte **Stripe Connect Express** du commerçant.
- **Frais Stripe uniquement** : seuls les frais Stripe Terminal par transaction s'appliquent selon le tarif en vigueur du pays du compte.
- **Montant minimum** : 0,50 € par encaissement.
- **Code PIN au-delà de 50 €** : le client saisit directement son code confidentiel sur l'écran sécurisé du smartphone fourni par Stripe Terminal.

## Configuration préalable

1. **Activer Stripe Connect** dans *Réglages → Boutique en ligne → Paiement en ligne* (vérification d'identité et IBAN sur Stripe).
2. **Renseigner l'adresse réelle de la boutique** (nom affiché, rue, code postal, ville), requise par Stripe pour créer la *Location* Terminal du point de vente. Stockman n'invente jamais d'adresse fictive : l'adresse est extraite de la fiche boutique si elle est complète, sinon saisie dans *Réglages → Paiement en ligne* (sur mobile ou sur le web).
3. **Utiliser le bouton « Sans contact » en caisse mobile** (`POS`). Une fois le paiement confirmé par Stripe, le serveur vérifie le `PaymentIntent` (statut `succeeded`, montant reçu, appartenance à la boutique) puis scelle la vente dans le registre fiscal NF525 avant d'ouvrir et d'imprimer le ticket.

## Prérequis Android (disponible immédiatement)

- Smartphone sous **Android 8.0+ (API 26 minimum)** avec puce **NFC activée** et **Google Play Services** à jour.
- **Autorisation de localisation** accordée (imposée par Stripe Terminal pour la conformité sécurité bancaire).
- Sur une installation antérieure à l'ajout natif Stripe Terminal, installer la nouvelle version native Android (les mises à jour OTA protègent automatiquement les anciens binaires sans plantage).

## Activation gratuite sur iPhone (Tap to Pay on iPhone)

Sur iOS, Apple exige une autorisation gratuite (*entitlement*) liée au compte Apple Developer avant la signature d'un build contenant Tap to Pay :

1. Se connecter au portail [Apple Developer](https://developer.apple.com/account/) et demander l'entitlement gratuit **Tap to Pay on iPhone** (`com.apple.developer.proximity-reader.payment.acceptance`) pour l'identifiant `com.youssouphasba.stockman`.
2. Une fois l'approbation reçue d'Apple, régénérer le profil de provisioning EAS.
3. Lancer le build iOS Expo Cloud avec la variable d'environnement `ENABLE_IOS_TAP_TO_PAY=1`.

Tant que `ENABLE_IOS_TAP_TO_PAY` n'est pas défini à `1`, le plugin `withStripeTerminalIosEntitlementGuard` retire automatiquement cet entitlement pour ne jamais bloquer la signature des builds iOS courants.

## Sécurité et mode formation

- **Anti-rejeu et vérification serveur** : chaque vente rattachée à un `stripe_payment_intent_id` est vérifiée directement auprès de Stripe avant tout déstockage ; un même paiement ne peut jamais être associé à deux ventes non annulées.
- **Mode formation** : il est impossible de déclencher un encaissement carte réel lorsque le mode formation est actif.
- **Mode test pilote** : les comptes autorisés en pilote test utilisent automatiquement le lecteur simulé (`simulated: true`, aucun débit réel) avec un badge d'avertissement visible dans la modale.
