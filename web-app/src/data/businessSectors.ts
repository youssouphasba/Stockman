import { trWeb } from '../lib/webText';

﻿export const BUSINESS_SECTORS = [
    { key: 'epicerie', get label() { return trWeb('web_text.epicerie_superette_supermarche_dd4353', 'Épicerie / Supérette / Supermarché'); } },
    { key: 'pharmacie', get label() { return trWeb('web_text.pharmacie_parapharmacie_df44d6', 'Pharmacie / Parapharmacie'); } },
    { key: 'vetements', get label() { return trWeb('web_text.vetements_mode_couture_c2cc71', 'Vêtements / Mode / Couture'); } },
    { key: 'bambinerie', get label() { return trWeb('web_text.bambinerie_enfants_faa679', 'Bambinerie / Enfants'); } },
    { key: 'cosmetiques', get label() { return trWeb('web_text.cosmetiques_beaute_savonnerie_e2fd56', 'Cosmétiques / Beauté / Savonnerie'); } },
    { key: 'electronique', get label() { return trWeb('web_text.electronique_telephonie_310ecc', 'Électronique / Téléphonie'); } },
    { key: 'quincaillerie', get label() { return trWeb('web_text.quincaillerie_materiaux_bc9b11', 'Quincaillerie / Matériaux'); } },
    { key: 'automobile', get label() { return trWeb('web_text.pieces_auto_garage_f5b285', 'Pièces auto / Garage'); } },
    { key: 'papeterie', get label() { return trWeb('web_text.papeterie_imprimerie_bureautique_c8ea56', 'Papeterie / Imprimerie / Bureautique'); } },
    { key: 'artisanat', get label() { return trWeb('web_text.artisanat_atelier_fabrication_9ec663', 'Artisanat / Atelier / Fabrication'); } },
    { key: 'restaurant', get label() { return trWeb('web_text.restaurant_3585d7', 'Restaurant'); } },
    { key: 'fast_food', label: 'Fast-food / Snack' },
    { key: 'boulangerie', get label() { return trWeb('web_text.boulangerie_patisserie_f946a2', 'Boulangerie / Pâtisserie'); } },
    { key: 'traiteur', get label() { return trWeb('web_text.traiteur_evenementiel_00e191', 'Traiteur / Événementiel'); } },
    { key: 'autre', get label() { return trWeb('web_text.autre_43dacf', 'Autre'); } },
] as const;

const LEGACY_SECTOR_LABELS: Record<string, string> = {
    get supermarche() { return trWeb('web_text.epicerie_superette_supermarche_dd4353', 'Épicerie / Supérette / Supermarché'); },
    get grossiste() { return trWeb('web_text.fournisseur_grossiste_1fa521', 'Fournisseur / Grossiste'); },
    get couture() { return trWeb('web_text.vetements_mode_couture_c2cc71', 'Vêtements / Mode / Couture'); },
    get savonnerie() { return trWeb('web_text.cosmetiques_beaute_savonnerie_e2fd56', 'Cosmétiques / Beauté / Savonnerie'); },
    get imprimerie() { return trWeb('web_text.papeterie_imprimerie_bureautique_c8ea56', 'Papeterie / Imprimerie / Bureautique'); },
    get boissons() { return trWeb('web_text.artisanat_atelier_fabrication_9ec663', 'Artisanat / Atelier / Fabrication'); },
    get menuiserie() { return trWeb('web_text.artisanat_atelier_fabrication_9ec663', 'Artisanat / Atelier / Fabrication'); },
    get forge() { return trWeb('web_text.artisanat_atelier_fabrication_9ec663', 'Artisanat / Atelier / Fabrication'); },
};

export function getBusinessSectorLabel(key?: string | null) {
    if (!key) return trWeb('web_text.autre_43dacf', 'Autre');
    return BUSINESS_SECTORS.find((sector) => sector.key === key)?.label || LEGACY_SECTOR_LABELS[key] || trWeb('web_text.autre_43dacf', 'Autre');
}
