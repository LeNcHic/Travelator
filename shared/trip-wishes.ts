import type { CityId, Interest, TripInput } from "../src/types";

export const maxWishLength = 800;

export interface TripWishes {
  days?: number;
  budget?: number;
  interests?: Interest[];
  pace?: TripInput["pace"];
  transport?: TripInput["transport"];
  required?: CityId[];
  unsupported?: string[];
}
