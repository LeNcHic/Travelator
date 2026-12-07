import { maxStopExplanationLength, type StopExplanationInput } from "../../shared/stop-explanation";
import { cityDays } from "./city-planner";
import { placesFor } from "./journey";
import { schedule } from "./planner";
import { wishCoverage } from "./wish-places";
import type { CityId, RoutePlan, TripInput } from "../types";

export function stopExplanationInput(plan: RoutePlan, input: TripInput, city: CityId): StopExplanationInput {
  const index = plan.cities.indexOf(city);
  const rows = schedule(plan, input);
  const legs = [
    { direction: "arrival" as const, row: rows[index - 1], city: plan.cities[index - 1] },
    { direction: "departure" as const, row: rows[index], city: plan.cities[index + 1] },
  ];
  const days = cityDays(plan, input, city), visited = new Set(days.flat());
  const matches = wishCoverage(plan, input);
  const required = new Set(placesFor(input, city).map(place => place.id));
  const optional = new Set<string>();
  for (const { wish, place } of matches) {
    if (place) (wish.optional ? optional : required).add(place);
  }
  return {
    city, tripDays: input.days, pace: input.pace, interests: input.interests,
    days, requiredCity: input.required.includes(city),
    requiredVisits: [...required].filter(id => visited.has(id)),
    optionalVisits: [...optional].filter(id => visited.has(id)),
    firstDayMinutes: rows[index].arrival?.availableMinutes,
    connections: legs.flatMap(({ direction, row, city }) => row?.ticket ? [{
      direction, city, mode: row.ticket.mode, minutes: row.ticket.minutes,
      estimated: !row.trainQuote && !row.flightQuote,
    }] : []),
  };
}

const recentExplanations = new Map<string, Promise<string>>();

export function loadStopExplanation(body: string): Promise<string> {
  const cached = recentExplanations.get(body);
  if (cached) return cached;

  const pending = (async () => {
    const response = await fetch("/api/trip/stop-explanation", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
      signal: AbortSignal.timeout(25000),
    });
    if (!response.ok) throw new Error("Пояснение YandexGPT недоступно.");
    const { explanation } = await response.json();
    if (typeof explanation !== "string" || !explanation.trim() || explanation.length > maxStopExplanationLength)
      throw new Error("Пояснение YandexGPT недоступно.");
    return explanation.trim();
  })();
  recentExplanations.set(body, pending);
  if (recentExplanations.size > 48) recentExplanations.delete(recentExplanations.keys().next().value!);
  void pending.catch(() => {
    if (recentExplanations.get(body) === pending) recentExplanations.delete(body);
  });
  return pending;
}
