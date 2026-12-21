export const BUSINESS_SECTORS = [
    { key: 'epicerie', label: 'Épicerie / Supérette / Supermarché' },
    { key: 'pharmacie', label: 'Pharmacie / Parapharmacie' },
    { key: 'vetements', label: 'Vêtements / Mode / Couture' },
    { key: 'bambinerie', label: 'Bambinerie / Enfants' },
    { key: 'cosmetiques', label: 'Cosmétiques / Beauté / Savonnerie' },
    { key: 'electronique', label: 'Électronique / Téléphonie' },
    { key: 'quincaillerie', label: 'Quincaillerie / Matériaux' },
    { key: 'automobile', label: 'Pièces auto / Garage' },
    { key: 'papeterie', label: 'Papeterie / Imprimerie / Bureautique' },
    { key: 'artisanat', label: 'Artisanat / Atelier / Fabrication' },
    { key: 'restaurant', label: 'Restaurant' },
    { key: 'fast_food', label: 'Fast-food / Snack' },
    { key: 'boulangerie', label: 'Boulangerie / Pâtisserie' },
    { key: 'traiteur', label: 'Traiteur / Événementiel' },
    { key: 'autre', label: 'Autre' },
] as const;

const LEGACY_SECTOR_LABELS: Record<string, string> = {
    supermarche: 'Épicerie / Supérette / Supermarché',
    grossiste: 'Fournisseur / Grossiste',
    couture: 'Vêtements / Mode / Couture',
    savonnerie: 'Cosmétiques / Beauté / Savonnerie',
    imprimerie: 'Papeterie / Imprimerie / Bureautique',
    boissons: 'Artisanat / Atelier / Fabrication',
    menuiserie: 'Artisanat / Atelier / Fabrication',
    forge: 'Artisanat / Atelier / Fabrication',
};

export function getBusinessSectorLabel(key?: string | null) {
    if (!key) return 'Autre';
    return BUSINESS_SECTORS.find((sector) => sector.key === key)?.label || LEGACY_SECTOR_LABELS[key] || 'Autre';
}
