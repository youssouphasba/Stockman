export type RestaurantServiceMode = 'table' | 'counter' | 'hybrid';

type FeatureLike = {
  is_restaurant?: boolean | null;
  sector?: string | null;
  restaurant_service_mode?: RestaurantServiceMode | null;
  kitchen_urgency_minutes?: number | null;
};

export function isRestaurantBusiness(features?: FeatureLike | null) {
  if (!features) return false;
  return Boolean(features.is_restaurant) || ['restaurant', 'fast_food', 'traiteur', 'boulangerie'].includes(features.sector || '');
}

export function getRestaurantServiceMode(features?: FeatureLike | null): RestaurantServiceMode {
  if (features?.restaurant_service_mode === 'counter' || features?.restaurant_service_mode === 'table' || features?.restaurant_service_mode === 'hybrid') {
    return features.restaurant_service_mode;
  }
  return features?.sector === 'fast_food' ? 'counter' : 'table';
}
