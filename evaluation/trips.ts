import { cityDays } from "../src/lib/city-planner";
import { routeRecoveries } from "../src/lib/route-recovery";
import { cities } from "../src/data/catalog";
import { automaticPreferences } from "../src/lib/automatic-preferences";
import { defaultInput, generateRoutes, schedule, totals } from "../src/lib/planner";
import { defaultVariant, groupRouteOptions } from "../src/lib/route-options";
import type { TripInput } from "../src/types";

type Scenario = Pick<TripInput, "days" | "budget" | "interests" | "required" | "transport" | "pace">;
const cases: Record<string, Scenario> = {
  "Императорский Китай": { days: 8, budget: 12000, interests: ["city"], required: ["bei", "xan", "sha"], transport: "mixed", pace: "active" },
  "Сады Цзяннани": { days: 5, budget: 6000, interests: ["city", "nature"], required: ["sha", "han", "suz"], transport: "train", pace: "active" },
  "Неделя у моря": { days: 7, budget: 6000, interests: ["sea"], required: ["san"], transport: "mixed", pace: "slow" },
  "Природа без заданных городов": { days: 10, budget: 5000, interests: ["nature"], required: [], transport: "mixed", pace: "balanced" },
  "Без перелётов": { days: 7, budget: 8000, interests: ["city", "sea"], required: ["bei", "san"], transport: "train", pace: "balanced" },
};

const results = Object.entries(cases).map(([name, wishes]) => {
  const input = automaticPreferences({ ...defaultInput(), ...wishes, startDate: "2027-03-15" });
  const result = generateRoutes(input);
  const groups = groupRouteOptions(result.plans, input);
  const plan = groups[0] && defaultVariant(groups[0], input.priority).plan;
  return {
    name, wishes, options: groups.length, errors: result.errors,
    ...(!plan && { changes: routeRecoveries(input).map(option => option.label) }),
    ...(plan && {
      stops: plan.cities.map((id, i) => ({ city: cities[id].name, days: plan.days[i], visitsByDay: cityDays(plan, input, id).map(day => day.length) })),
      transfers: schedule(plan, input).flatMap(row => row.ticket ? [{
        from: cities[row.ticket.from].name, to: cities[row.ticket.to].name,
        mode: row.ticket.mode, minutes: row.ticket.minutes,
      }] : []),
      estimatedYuan: totals(plan, input).total,
    }),
  };
});

console.log(JSON.stringify(results, null, 2));
