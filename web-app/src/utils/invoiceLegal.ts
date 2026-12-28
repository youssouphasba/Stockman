import { trWeb } from '../lib/webText';

// Mentions obligatoires de facture, par pays de l'établissement.
// Aucun numéro n'est inventé : seuls les champs saisis sont affichés.
export type InvoiceLegalValues = Record<string, string | boolean | number | null | undefined>;

export const EUROZONE_COUNTRIES = [
  'AT', 'BE', 'BG', 'CY', trWeb('web_text.de_ce3e4b', 'DE'), 'EE', 'ES', 'FI', 'FR', 'GR', 'HR',
  'IE', 'IT', 'LT', 'LU', 'LV', 'MT', 'NL', 'PT', trWeb('web_text.si_2cd845', 'SI'), 'SK',
];

export type InvoiceLegalField = {
  key: string;
  label: string;
  hint?: string;
  kind?: 'text' | 'boolean' | 'number';
  countries: 'all' | 'FR' | 'SN' | 'eurozone-other' | 'not-sn';
};

export const INVOICE_LEGAL_FIELDS: InvoiceLegalField[] = [
  { key: 'invoice_country_code', get label() { return trWeb('web_text.pays_de_l_etablissement_code_ex_b18b9b', 'Pays de l\'établissement (code, ex. FR, SN, BE)'); }, get hint() { return trWeb('web_text.determine_les_mentions_affichees_sur_la_e048cb', 'Détermine les mentions affichées sur la facture.'); }, countries: 'all' },
  { key: 'invoice_legal_form', label: 'Forme juridique (EI, SARL, SAS, SUARL…)', countries: 'all' },
  { key: 'invoice_capital', get label() { return trWeb('web_text.capital_social_si_societe_ex_10_a2a93e', 'Capital social (si société, ex. 10 000 €)'); }, countries: 'all' },
  { key: 'invoice_siren', label: 'SIREN (9 chiffres)', countries: 'FR' },
  { key: 'invoice_siret', get label() { return trWeb('web_text.siret_de_l_etablissement_14_chiffres_292f46', 'SIRET de l’établissement (14 chiffres)'); }, countries: 'FR' },
  { key: 'invoice_ninea', label: 'NINEA', countries: 'SN' },
  { key: 'invoice_rccm_number', get label() { return trWeb('web_text.numero_rccm_si_immatricule_798904', 'Numéro RCCM (si immatriculé)'); }, countries: 'SN' },
  { key: 'invoice_rccm_place', label: 'Lieu d’immatriculation RCCM', countries: 'SN' },
  { key: 'invoice_entreprenant_declaration', get label() { return trWeb('web_text.numero_de_declaration_d_activite_entreprenant_0b7cf3', 'Numéro de déclaration d’activité (entreprenant)'); }, countries: 'SN' },
  { key: 'invoice_entreprenant_exempt', get label() { return trWeb('web_text.entreprenant_dispense_d_immatriculation_au_rccm_20b4a8', 'Entreprenant dispensé d’immatriculation au RCCM'); }, kind: 'boolean', countries: 'SN' },
  { key: 'invoice_tax_regime', get label() { return trWeb('web_text.regime_fiscal_cgu_reel_franchise_tva_19a85e', 'Régime fiscal (cgu, reel, franchise_tva…)'); }, get hint() { return trWeb('web_text.senegal_cgu_pas_de_tva_facture_0b9223', 'Sénégal : cgu = pas de TVA, facture TTC. France : franchise_tva si en franchise.'); }, countries: 'all' },
  { key: 'invoice_vat_number', get label() { return trWeb('web_text.numero_de_tva_intracommunautaire_940829', 'Numéro de TVA intracommunautaire'); }, countries: 'not-sn' },
  { key: 'invoice_registry_label', get label() { return trWeb('web_text.nom_du_registre_national_ex_rcs_5bbc79', 'Nom du registre national (ex. RCS, HRB, KBO)'); }, countries: 'eurozone-other' },
  { key: 'invoice_registry_id', get label() { return trWeb('web_text.numero_au_registre_national_5c2f56', 'Numéro au registre national'); }, countries: 'eurozone-other' },
  { key: 'invoice_vat_franchise', get label() { return trWeb('web_text.franchise_en_base_de_tva_mention_f1fba1', 'Franchise en base de TVA (mention art. 293 B du CGI)'); }, kind: 'boolean', countries: 'FR' },
  { key: 'invoice_vat_on_debits', get label() { return trWeb('web_text.option_tva_d_apres_les_debits_310ea9', 'Option TVA d’après les débits'); }, kind: 'boolean', countries: 'FR' },
  { key: 'invoice_operation_nature', get label() { return trWeb('web_text.nature_des_operations_biens_services_ou_0351a9', 'Nature des opérations (biens, services ou mixte)'); }, countries: 'FR' },
  { key: 'invoice_payment_due_days', get label() { return trWeb('web_text.delai_de_paiement_jours_apres_emission_fedd04', 'Délai de paiement (jours après émission)'); }, kind: 'number', countries: 'all' },
  { key: 'invoice_late_penalty_terms', get label() { return trWeb('web_text.penalites_de_retard_texte_libre_58707a', 'Pénalités de retard (texte libre)'); }, get hint() { return trWeb('web_text.france_entre_professionnels_a_defaut_trois_7948c7', 'France, entre professionnels : à défaut, trois fois le taux d’intérêt légal et indemnité de 40 € sont mentionnés.'); }, countries: 'not-sn' },
  { key: 'invoice_early_discount_terms', get label() { return trWeb('web_text.escompte_pour_paiement_anticipe_a39c90', 'Escompte pour paiement anticipé'); }, get hint() { return trWeb('web_text.france_neant_est_mentionne_si_ce_04ba60', 'France : « néant » est mentionné si ce champ est vide.'); }, countries: 'not-sn' },
  { key: 'invoice_exemption_reference', get label() { return trWeb('web_text.mention_d_exoneration_ou_d_autoliquidation_686029', 'Mention d’exonération ou d’autoliquidation (si applicable)'); }, countries: 'all' },
  { key: 'invoice_specific_tax_mention', get label() { return trWeb('web_text.taxe_specifique_applicable_si_applicable_6a56de', 'Taxe spécifique applicable (si applicable)'); }, countries: 'SN' },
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
