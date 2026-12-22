// Métadonnées légères pour les boutiques publiques (/shop/[slug]) :
// évite d'embarquer les 1,16 Mo des 77 documents par défaut de ecommerceThemeContract.json
// dans le bundle JS téléchargé par chaque visiteur.
import schema from './ecommerceStorefrontSchema.json';
import type { EcommerceModel } from './ecommerceThemes';

export const STOREFRONT_SECTION_SPECS = schema.sections;

const STOREFRONT_MODELS: Readonly<Record<string, EcommerceModel>> = Object.freeze(
  Object.fromEntries(
    Object.entries(schema.model_index).map(([id, model]) => [
      id,
      Object.freeze({
        id,
        name: model.name,
        version: model.version,
        schemaVersion: schema.schema_version,
      }),
    ]),
  ),
);

const BASIC_STOREFRONT_MODEL = STOREFRONT_MODELS['legacy-v1'];

export function resolveStorefrontModel(modelId?: string | null): EcommerceModel {
  return (
    (modelId && Object.prototype.hasOwnProperty.call(STOREFRONT_MODELS, modelId)
      ? STOREFRONT_MODELS[modelId]
      : null) || BASIC_STOREFRONT_MODEL
  );
}
