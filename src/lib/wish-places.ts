import { maxMatchesPerWish, maxPlaceWishes, type PlaceWish } from "../../shared/trip-wishes";
import { attractionById, attractions } from "../data/attractions";
import { publishedBaseIds } from "../data/destination-catalog";
import type { CityId, RoutePlan, TripInput } from "../types";

const publishedPlaces = new Set(attractions.filter(place => publishedBaseIds.includes(place.city)).map(place => place.id));

export function validPlaceWishes(value: unknown): value is PlaceWish[] {
  return Array.isArray(value) && value.length <= maxPlaceWishes && value.every(wish =>
    wish && typeof wish === "object" && !Array.isArray(wish)
    && Object.keys(wish).length === 3 && typeof wish.optional === "boolean"
    && typeof wish.label === "string" && wish.label.trim().length > 0 && wish.label.length <= 100
    && Array.isArray(wish.placeIds) && wish.placeIds.length > 0 && wish.placeIds.length <= maxMatchesPerWish
    && new Set(wish.placeIds).size === wish.placeIds.length
    && wish.placeIds.every((id: unknown) => typeof id === "string" && publishedPlaces.has(id)));
}

export const requiredPlaceWishes = (input: TripInput) => input.journey?.placeWishes?.filter(wish => !wish.optional) ?? [];
export const citiesForWish = (wish: PlaceWish) => [...new Set(wish.placeIds.map(id => attractionById(id)!.city))];

export function wishCoverage(plan: RoutePlan, input: TripInput) {
  const visited = new Set(Object.values(plan.visits ?? {}).flat(2));
  return (input.journey?.placeWishes ?? []).map(wish => ({
    wish, place: wish.placeIds.find(id => visited.has(id)),
  }));
}
