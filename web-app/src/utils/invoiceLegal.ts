// Mentions obligatoires de facture, par pays de l'établissement.
// Aucun numéro n'est inventé : seuls les champs saisis sont affichés.
export type InvoiceLegalValues = Record<string, string | boolean | number | null | undefined>;

export const EUROZONE_COUNTRIES = [
  'AT', 'BE', 'BG', 'CY', 'DE', 'EE', 'ES', 'FI', 'FR', 'GR', 'HR',
  'IE', 'IT', 'LT', 'LU', 'LV', 'MT', 'NL', 'PT', 'SI', 'SK',
];

export type InvoiceLegalField = {
  key: string;
  label: string;
  hint?: string;
  kind?: 'text' | 'boolean' | 'number';
  countries: 'all' | 'FR' | 'SN' | 'eurozone-other' | 'not-sn';
};

export const INVOICE_LEGAL_FIELDS: InvoiceLegalField[] = [
  { key: 'invoice_country_code', label: "Pays de l'établissement (code, ex. FR, SN, BE)", hint: 'Détermine les mentions affichées sur la facture.', countries: 'all' },
  { key: 'invoice_legal_form', label: 'Forme juridique (EI, SARL, SAS, SUARL…)', countries: 'all' },
  { key: 'invoice_capital', label: 'Capital social (si société, ex. 10 000 €)', countries: 'all' },
  { key: 'invoice_siren', label: 'SIREN (9 chiffres)', countries: 'FR' },
  { key: 'invoice_siret', label: 'SIRET de l’établissement (14 chiffres)', countries: 'FR' },
  { key: 'invoice_ninea', label: 'NINEA', countries: 'SN' },
  { key: 'invoice_rccm_number', label: 'Numéro RCCM (si immatriculé)', countries: 'SN' },
  { key: 'invoice_rccm_place', label: 'Lieu d’immatriculation RCCM', countries: 'SN' },
  { key: 'invoice_entreprenant_declaration', label: 'Numéro de déclaration d’activité (entreprenant)', countries: 'SN' },
  { key: 'invoice_entreprenant_exempt', label: 'Entreprenant dispensé d’immatriculation au RCCM', kind: 'boolean', countries: 'SN' },
  { key: 'invoice_tax_regime', label: 'Régime fiscal (cgu, reel, franchise_tva…)', hint: 'Sénégal : cgu = pas de TVA, facture TTC. France : franchise_tva si en franchise.', countries: 'all' },
  { key: 'invoice_vat_number', label: 'Numéro de TVA intracommunautaire', countries: 'not-sn' },
  { key: 'invoice_registry_label', label: 'Nom du registre national (ex. RCS, HRB, KBO)', countries: 'eurozone-other' },
  { key: 'invoice_registry_id', label: 'Numéro au registre national', countries: 'eurozone-other' },
  { key: 'invoice_vat_franchise', label: 'Franchise en base de TVA (mention art. 293 B du CGI)', kind: 'boolean', countries: 'FR' },
  { key: 'invoice_vat_on_debits', label: 'Option TVA d’après les débits', kind: 'boolean', countries: 'FR' },
  { key: 'invoice_operation_nature', label: 'Nature des opérations (biens, services ou mixte)', countries: 'FR' },
  { key: 'invoice_payment_due_days', label: 'Délai de paiement (jours après émission)', kind: 'number', countries: 'all' },
  { key: 'invoice_late_penalty_terms', label: 'Pénalités de retard (texte libre)', hint: 'France, entre professionnels : à défaut, trois fois le taux d’intérêt légal et indemnité de 40 € sont mentionnés.', countries: 'not-sn' },
  { key: 'invoice_early_discount_terms', label: 'Escompte pour paiement anticipé', hint: 'France : « néant » est mentionné si ce champ est vide.', countries: 'not-sn' },
  { key: 'invoice_exemption_reference', label: 'Mention d’exonération ou d’autoliquidation (si applicable)', countries: 'all' },
  { key: 'invoice_specific_tax_mention', label: 'Taxe spécifique applicable (si applicable)', countries: 'SN' },
];

export function invoiceCountry(values: InvoiceLegalValues, fallback?: string | null): string {
  const code = String(values.invoice_country_code || fallback || 'SN').trim().toUpperCase();
  return /^[A-Z]{2}$/.test(code) ? code : 'SN';
}

export function invoiceLegalFieldsFor(country: string): InvoiceLegalField[] {
  return INVOICE_LEGAL_FIELDS.filter((field) => {
    if (field.countries === 'all') return true;
    if (field.countries === 'FR') return country === 'FR';
    if (field.countries === 'SN') return country === 'SN';
    if (field.countries === 'not-sn') return country !== 'SN';
    return EUROZONE_COUNTRIES.includes(country) && country !== 'FR';
  });
}

export function invoiceLegalPayload(values: InvoiceLegalValues): Record<string, string | boolean | number | null> {
  const payload: Record<string, string | boolean | number | null> = {};
  for (const field of INVOICE_LEGAL_FIELDS) {
    const value = values[field.key];
    if (field.kind === 'boolean') payload[field.key] = Boolean(value);
    else if (field.kind === 'number') payload[field.key] = value === '' || value == null ? null : Number(value);
    else payload[field.key] = String(value || '').trim();
  }
  if (payload.invoice_country_code) {
    payload.invoice_country_code = String(payload.invoice_country_code).toUpperCase();
  }
  return payload;
}
