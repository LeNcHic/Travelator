import type { CityId, Interest, TripInput } from "../src/types";

export const maxWishLength = 800;
export const maxPlaceWishes = 6;
export const maxMatchesPerWish = 5;

export interface PlaceWish {
  label: string;
  placeIds: string[];
  optional: boolean;
}

export interface TripWishes {
  days?: number;
  budget?: number;
  interests?: Interest[];
  pace?: TripInput["pace"];
  transport?: TripInput["transport"];
  required?: CityId[];
  placeWishes?: PlaceWish[];
  unsupported?: string[];
}
