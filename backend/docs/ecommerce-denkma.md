# Livraison des commandes en ligne avec Denkma

Denkma livre au Sénégal à partir de positions GPS et de points relais, pas d'adresses écrites. Stockman s'appuie sur Denkma Pro pour que le client choisisse le lieu de livraison sur une carte et que le commerçant expédie en un geste.

## Créer ou connecter son compte Denkma Pro

La carte « Livraison Denkma » se trouve dans Paramètres > Site e-commerce (Boutique en ligne sur mobile Starter), rubrique « Livraison ».

**Pas encore de compte Denkma Pro** : « Créer mon compte Denkma Pro » ouvre un formulaire dans l'application mobile Stockman :

1. le commerce : commerçant ou entreprise, nom du commerce, nom du responsable et numéro de téléphone (Sénégal ou France) ;
2. le point de collecte : le commerçant se place à l'endroit où le livreur récupérera les colis et touche « Utiliser ma position actuelle » ; la précision doit être de 60 m au plus (sinon, se placer à l'extérieur ou près d'une fenêtre et relocaliser). Il décrit le lieu (rue, repère), le quartier et la ville ;
3. un code PIN Denkma de 4 à 12 chiffres, saisi deux fois : avec son numéro, il permet de se connecter à l'application Denkma pour recharger le compte transport et suivre les colis ;
4. l'acceptation des conditions et de la politique de confidentialité de Denkma ;
5. « Recevoir le code par SMS », puis la saisie du code à 6 chiffres et « Créer mon compte Denkma Pro ».

Le compte est créé chez Denkma et relié aussitôt à la boutique. Il reste « en attente de validation » : Denkma vérifie le commerce, puis ouvre les livraisons. En attendant, la carte l'indique et les clients écrivent leur adresse comme avant. Une fois le compte validé, il faut recharger le compte transport dans l'application Denkma pour que les modes de livraison soient proposés (voir ci-dessous). Sur le web, la carte invite à créer le compte depuis l'application mobile, qui localise le point de collecte et reçoit le SMS.

**Déjà un compte Denkma Pro** : « J'ai déjà un compte Denkma Pro » (ou « Connecter Denkma Pro ») ouvre Denkma Pro ; le commerçant y autorise Stockman, puis revient dans Stockman : la connexion est faite. Il faut un compte Denkma Pro approuvé, avec le point de collecte confirmé et le compte transport rechargé. Si le numéro saisi dans le formulaire de création a déjà un compte Denkma, Stockman le signale : il faut alors connecter ce compte existant.

## Gérer ses livraisons dans l'application Denkma

Après la création du compte, le commerçant installe l'application Denkma (Google Play ou App Store) et s'y connecte avec le numéro et le code PIN choisis dans Stockman ; il arrive dans son espace Pro. Il peut aussi utiliser Denkma Pro sur le web (https://api.denkma.com/pro/), avec les mêmes identifiants. Une fois Denkma relié, la carte « Livraison Denkma » affiche « Gérez vos livraisons dans l'application Denkma », avec « Télécharger l'application Denkma » (la boutique du téléphone) et « Ou ouvrir Denkma Pro sur le web » ; sur le web, les liens Google Play, App Store et Denkma Pro sur le web.

Le partage des rôles :

- dans Denkma : recharger le compte transport (sans solde, aucun mode de livraison n'est proposé aux clients et aucune expédition ne part), suivre les colis ;
- dans Stockman : recevoir les commandes, confirmer le paiement, faire venir le livreur avec « Prête », lui donner le code de collecte et voir le suivi dans la commande.

La carte permet aussi d'indiquer le colis habituel (petit ou gros colis, poids en kilos), qui sert au calcul du prix, et de déconnecter Denkma. Tous les abonnements la gèrent depuis l'application mobile ; sur le web, la gestion est réservée à Enterprise.

## Ce que voit le client

Quand Denkma est connecté, le panier ne demande plus d'adresse. Le client choisit :

- « À domicile » : il indique sa position exacte sur la carte Denkma (ou avec la localisation de son téléphone) ;
- « En point relais » : il choisit un point relais Denkma proche de chez lui.

Sur l'adresse Stockman du site, la carte s'affiche dans la boutique ; sur un domaine connecté, elle s'ouvre dans un nouvel onglet et la boutique détecte seule la confirmation. Le prix exact de la livraison s'affiche ensuite et s'ajoute au total. Le téléphone devient obligatoire, pour le livreur, au format sénégalais (ou français). Un mode n'est proposé que si le commerçant peut financer le transport. La livraison se règle avec la commande, en un seul paiement fait au commerçant (Wave, Orange Money ou à la livraison, voir « Paiement des commandes en ligne ») : Denkma ne collecte pas le paiement des marchandises et le livreur n'encaisse rien pour le commerçant.

## Suivi du client

Le client suit sa commande sans compte et sans application Denkma. Dès la commande, il reçoit une confirmation immédiate par e-mail si son adresse est renseignée, avec le récapitulatif, le total, les consignes de paiement, un lien « Suivre ma commande » sans compte (jeton dans le fragment de l'adresse, à garder), le code et le lien de suivi Denkma dès qu'ils sont connus, le nom et l'adresse du point relais choisi, un lien WhatsApp vers la boutique si elle a publié son numéro, et une invitation facultative à télécharger Denkma (Google Play et App Store). L'e-mail reste facultatif à la commande : sans adresse, la page de commande affichée après l'achat et le lien WhatsApp du commerçant restent les voies de suivi.

La page commande sans compte et « Mes commandes » du compte client affichent l'étape réelle traduite (commande reçue, en préparation, en route, disponible au point relais, livré, livraison à reprendre, annulée), le code de suivi, le bouton « Suivre mon colis sans application » dès que Denkma fournit `tracking_url` par son API ou ses événements signés, et le relais avec son adresse. Le code à donner au livreur n'est jamais montré au client.

Aux étapes utiles seulement — code ou lien de suivi connu, en route, disponible au point relais, livré, échec de livraison, annulation confirmée — le client reçoit un nouvel e-mail si son adresse est connue. Chaque message part une seule fois par étape et par code de suivi, même si la création, une actualisation et un événement Denkma arrivent ensemble ; si un nouvel envoi échoue, l'étape suivante ou un nouvel événement le réessaie.

WhatsApp automatique n'est promis que s'il peut réellement partir : le client doit cocher à la commande, sans case précochée, « J'accepte de recevoir sur WhatsApp la confirmation et le suivi de livraison Denkma de cette commande. Je peux répondre STOP à tout moment. » Le consentement est gardé sur la commande avec le numéro, le texte, sa version et la date ; répondre STOP bloque tout envoi automatique ultérieur vers ce numéro. L'envoi exige en plus l'interrupteur WhatsApp Stockman ouvert dans l'admin, le numéro Meta configuré et les deux modèles utilitaires client approuvés par Meta (voir « WhatsApp Stockman Pro »). Tant que ce n'est pas le cas, la demande consentie est mise en file 72 heures maximum, puis abandonnée si elle est périmée ou dépassée par une étape plus récente : aucun message en retard n'est envoyé. Dans tous les cas, la commande du commerçant (mobile et web) propose « Prévenir le client sur WhatsApp », un lien wa.me prêt à envoyer depuis son propre WhatsApp avec l'étape, le code, le lien de suivi et le relais.

## Livrer avec Denkma

Dans le détail d'une commande où le client a choisi Denkma, le bloc « Livraison Denkma » indique la destination, l'état de l'expédition et le numéro de suivi. L'expédition suit les gestes habituels de la commande :

1. « Paiement reçu » ou « Confirmer » : Stockman confirme le paiement à Denkma et réserve le transport sur le compte Denkma Pro, au prix vu par le client (ou à un nouveau prix s'il a expiré) ;
2. « Prête », quand le colis est emballé : Stockman déclare le colis prêt et demande l'enlèvement. Aucune photo n'est exigée.

La commande affiche alors le « Code à donner au livreur », à six chiffres. Le livreur vient au point de collecte enregistré dans Denkma Pro et ne repart avec le colis qu'après avoir saisi ce code : donnez-le-lui seulement au moment de lui remettre le colis. Le code disparaît de la commande dès que le colis est parti.

« Livrer avec Denkma en joignant une photo » fait la même chose en un geste et permet d'ajouter une photo du colis prêt. Cette photo est facultative : elle sert de preuve de l'état du colis au départ. « Actualiser le suivi » relit l'état chez Denkma ; les événements de Denkma le mettent aussi à jour tout seuls. « Suivi client Denkma » ouvre le lien de suivi du client dès qu'il est connu, et « Prévenir le client sur WhatsApp » prépare le message depuis le WhatsApp du commerçant. Quand Denkma remet le colis, la commande passe à « livrée » et devient une vente ; si ce passage automatique échoue (stock insuffisant, par exemple), le commerçant est prévenu et valide la livraison lui-même. Annuler ou refuser la commande annule aussi sa livraison Denkma si elle n'est pas encore partie.

## Messages fréquents

- « Solde transport Denkma insuffisant » : rechargez le compte transport dans l'application Denkma (ou Denkma Pro sur le web) ; l'expédition pourra ensuite partir.
- « La position du client ou le point relais n'est pas confirmé chez Denkma » : le choix du client n'a pas pu être enregistré à temps ; contactez-le, puis créez la livraison dans Denkma Pro.
- « La connexion à Denkma n'est plus valable » : reconnectez Denkma dans Paramètres > Site e-commerce.
- « Compte Denkma Pro en attente de validation » : Denkma vérifie le commerce ; la livraison Denkma s'ouvrira dans la boutique dès la validation.
- « Ce numéro a déjà un compte Denkma » : utilisez « J'ai déjà un compte Denkma Pro » pour connecter ce compte, ou un autre numéro.
- « La vérification du numéro ne correspond pas ou a expiré » : recommencez l'envoi du SMS ; le code est valable quelques minutes.
- « Position trop imprécise » : placez-vous à l'extérieur ou près d'une fenêtre, puis relocalisez-vous.
- Les commandes passées sans livraison Denkma (adresse écrite) ne proposent pas « Livrer avec Denkma ».

## Disponibilité et annulation

La livraison Denkma est proposée aux commerces du Sénégal, avec des prix en francs CFA. Elle n'apparaît pas dans les réglages des autres commerces.

Annuler une commande annule aussi sa livraison tant que le livreur n'a pas collecté le colis, même après « Prête ». Si Denkma ne répond pas, la commande affiche « Annulation de la livraison en cours chez Denkma » et Stockman réessaie seul. Si le colis est déjà parti, la commande l'indique : la livraison continue et il faut contacter Denkma.
