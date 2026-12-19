// Gabarits produit et collection du thème (contrat v5) : le commerçant choisit, par produit
// et par collection, le gabarit default ou alternate ; le document de thème publié peut contenir
// une page kind product/collection par gabarit, dont les sections entourent le contenu.
// Absent, inconnu ou modèle Basic : repli propre sur le rendu habituel.
import type { ThemeDocumentData, ThemePageData, ThemeSectionData } from './types';

export type TemplateKind = 'product' | 'collection';
export type TemplateName = 'default' | 'alternate';

// Toute valeur autre que alternate (absente, ancienne, inconnue) vaut default.
export function normalizeTemplateName(value: unknown): TemplateName {
    return value === 'alternate' ? 'alternate' : 'default';
}

// Page de gabarit du document pour ce type et ce choix ; alternate absent retombe sur default,
// default absent ne rend rien (repli sur le rendu habituel, jamais de page vide).
export function templatePage(
    document: ThemeDocumentData | null | undefined,
    kind: TemplateKind,
    template: unknown,
): ThemePageData | null {
    const pages = Array.isArray(document?.pages) ? document.pages : [];
    const wanted = normalizeTemplateName(template);
    const exact = pages.find((page) => page?.kind === kind && normalizeTemplateName(page.template) === wanted);
    if (exact) return exact;
    if (wanted === 'alternate') {
        return pages.find((page) => page?.kind === kind && normalizeTemplateName(page.template) === 'default') || null;
    }
    return null;
}

// Sections visibles d'une page de gabarit ; une section masquée n'existe pas pour les visiteurs.
export function templateSections(page: ThemePageData | null | undefined): ThemeSectionData[] {
    return (Array.isArray(page?.sections) ? page.sections : []).filter((section) => section && !section.hidden);
}

// Le catalogue complet de la collection est indispensable : seule une section catalog le porte
// (grille limitée et collection mise en avant ne montrent qu'une partie des produits).
export function hasCatalogSection(sections: ThemeSectionData[]): boolean {
    return sections.some((section) => section.type === 'catalog');
}
