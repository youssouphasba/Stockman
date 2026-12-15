import {
  getDefaultServiceMode,
  isRestaurantSector,
  type RestaurantServiceMode,
} from '../../shared/restaurant';

export type { RestaurantServiceMode };

type FeatureLike = {
  is_restaurant?: boolean | null;
  sector?: string | null;
  restaurant_service_mode?: RestaurantServiceMode | null;
  kitchen_urgency_minutes?: number | null;
};

export function isRestaurantBusiness(features?: FeatureLike | null) {
  if (!features) return false;
  return Boolean(features.is_restaurant) || isRestaurantSector(features.sector);
}

export function getRestaurantServiceMode(features?: FeatureLike | null): RestaurantServiceMode {
  if (features?.restaurant_service_mode === 'counter' || features?.restaurant_service_mode === 'table' || features?.restaurant_service_mode === 'hybrid') {
    return features.restaurant_service_mode;
  }
  return getDefaultServiceMode(features?.sector);
}
