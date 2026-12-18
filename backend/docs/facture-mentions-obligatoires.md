# Facture : mentions obligatoires par pays

Dans les réglages de la boutique (mobile et web, section documents/facture),
renseignez le pays de l'établissement puis vos vrais numéros. Stockman ne
crée aucun numéro : un champ vide n'apparaît pas sur la facture.

- France : forme juridique et capital si société, SIREN, SIRET, TVA
  intracommunautaire, franchise de TVA (art. 293 B du CGI), option TVA sur
  les débits, nature des opérations, délai de paiement, escompte (néant à
  défaut), pénalités de retard et indemnité forfaitaire de 40 € entre
  professionnels.
- Sénégal : NINEA, RCCM (numéro et lieu) si immatriculé, déclaration
  d'activité et dispense d'immatriculation pour l'entreprenant, régime
  fiscal (CGU : pas de TVA, facture TTC ; réel : TVA par taux), taxe
  spécifique si applicable.
- Zone euro : forme juridique et capital, TVA intracommunautaire, registre
  national (nom et numéro), pénalités et escompte si renseignés.
- Tous pays : mention d'exonération ou d'autoliquidation si applicable,
  délai de paiement, numérotation unique chronologique et continue par
  boutique, dates d'émission et de vente/prestation, prix unitaires HT,
  taux de TVA par ligne, totaux HT, TVA par taux et TTC, remises.

Sur une facture libre, l'adresse du client, son identifiant professionnel
(SIREN en France, NINEA au Sénégal, TVA intracommunautaire en zone euro),
le bon de commande et l'échéance peuvent être renseignés. Un avoir se crée
comme facture libre en indiquant le numéro de la facture d'origine
(champ API `original_invoice_number`).
