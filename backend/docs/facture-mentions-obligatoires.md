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
depuis la facture d'origine en citant son numéro et sa date.

## Export hybride Factur-X (PDF/A-3 + XML EN 16931)

Pour les établissements établis en **France, DOM-TOM et Union européenne**, depuis
le web (*Factur-X (PDF/A-3)* et *XML CII*) et depuis l'application mobile (bouton
vert sur chaque facture synchronisée), toute facture ou avoir peut être téléchargé
au format hybride **Factur-X EN 16931** contenant le fichier structuré
`factur-x.xml` validé par schéma XSD. Un contrôle préalable signale les champs
recommandés éventuellement absents sans inventer de données. Hors de cette zone,
le PDF classique reste proposé directement comme action principale.
