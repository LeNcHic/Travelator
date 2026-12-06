import type { CityId, Interest, Mode, TripInput } from "../src/types";

export const maxStopExplanationLength = 750;

export interface StopExplanationInput {
  city: CityId;
  tripDays: number;
  pace: TripInput["pace"];
  interests: Interest[];
  days: string[][];
  requiredVisits: string[];
  optionalVisits: string[];
  requiredCity: boolean;
  firstDayMinutes?: number;
  connections: { direction: "arrival" | "departure"; city: CityId; mode: Mode; minutes: number; estimated: boolean }[];
}

export interface StopExplanationResult {
  explanation: string;
}
