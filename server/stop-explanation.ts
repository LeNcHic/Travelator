import { maxStopExplanationLength, type StopExplanationInput, type StopExplanationResult } from "../shared/stop-explanation.ts";
import { attractionById, attractionsIn } from "../src/data/attractions.ts";
import { cities } from "../src/data/catalog.ts";
import { preferredStay } from "../src/data/destination-profiles.ts";
import { interestNames } from "../src/lib/journey.ts";
import { HotelApiError } from "./hotels.ts";
import type { YandexCompletion } from "./yandex-gpt.ts";

const instructions = `Ты поясняешь уже выбранную остановку Travelator. Верни JSON вида {"explanation":"2–3 коротких предложения на русском, без Markdown"}.
Начни с ответа, почему в этом плане на город отведено именно столько дней. Свяжи назначенные посещения, свободные дни и выбранный темп.
Если выезд занимает значительную часть дня, упомяни конкретное место. Если расписание оставляет много свободного времени, так и скажи.
Учитывай переезд, когда он влияет на программу. Указывай длительности как оценки. Пустой список посещений означает свободный день.
Используй только факты из переданного плана. Не добавляй места, даты, расписания, цены или гарантии. Не представляй обычный диапазон остановки как обязательный и не утверждай, что такая длительность единственно верна.`;

const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
const integer = (value: unknown, min: number, max: number): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;
const cityId = (value: unknown): value is StopExplanationInput["city"] =>
  typeof value === "string" && Object.hasOwn(cities, value);

function isStopExplanationInput(body: unknown): body is StopExplanationInput {
  if (!isRecord(body) || !cityId(body.city) || !integer(body.tripDays, 1, 28)
    || !Array.isArray(body.days) || body.days.length < 1 || body.days.length > body.tripDays
    || typeof body.pace !== "string" || !["slow", "balanced", "active"].includes(body.pace)
    || !Array.isArray(body.interests) || body.interests.length > 3
    || !body.interests.every(kind => typeof kind === "string" && Object.hasOwn(interestNames, kind))
    || typeof body.requiredCity !== "boolean"
    || body.firstDayMinutes !== undefined && !integer(body.firstDayMinutes, 0, 1440)) return false;
  const places = new Set(attractionsIn(body.city).map(place => place.id));
  if (!body.days.every(day => Array.isArray(day) && day.length <= places.size
    && day.every(id => typeof id === "string" && places.has(id)))) return false;
  const scheduled = body.days.flat();
  if (new Set(scheduled).size !== scheduled.length) return false;
  const matches = (value: unknown) => Array.isArray(value) && value.length <= scheduled.length && value.every(id => scheduled.includes(id));
  return matches(body.requiredVisits) && matches(body.optionalVisits)
    && Array.isArray(body.connections) && body.connections.length <= 2
    && body.connections.every(leg => isRecord(leg) && cityId(leg.city) && leg.city !== body.city
      && (leg.direction === "arrival" || leg.direction === "departure")
      && (leg.mode === "air" || leg.mode === "train") && integer(leg.minutes, 1, 1440) && typeof leg.estimated === "boolean");
}

export function createStopExplainer(complete: YandexCompletion) {
  const invalidReply = () => new HotelApiError(502, "INVALID_STOP_EXPLANATION", "YandexGPT вернул неполное пояснение.");
  const paces = { slow: "спокойный", balanced: "умеренный", active: "насыщенный" };
  return async (body: unknown, signal: AbortSignal): Promise<StopExplanationResult> => {
    if (!isStopExplanationInput(body)) throw new HotelApiError(400, "INVALID_STOP", "Не удалось прочитать данные остановки.");
    const facts = {
      город: cities[body.city].name,
      длительностьПоездкиВДнях: body.tripDays,
      днейЗдесь: body.days.length,
      темп: paces[body.pace],
      интересы: body.interests.map(kind => interestNames[kind]),
      ориентирДнейВГороде: preferredStay(body.city, body.pace),
      обязательныйГород: body.requiredCity,
      свободныеДни: body.days.filter(day => !day.length).length,
      программа: body.days.map((day, index) => ({ день: index + 1, места: day.map(id => {
        const place = attractionById(id)!;
        return { название: place.name, примернаяДлительностьВМинутах: place.minutes,
          пожелание: body.requiredVisits.includes(id) ? "обязательное" : body.optionalVisits.includes(id) ? "если по пути" : undefined };
      }) })),
      минутНаПрогулкиВДеньПриезда: body.firstDayMinutes,
      переезды: body.connections.map(leg => ({
        направление: leg.direction === "arrival" ? "откуда приезжаем" : "куда едем дальше",
        город: cities[leg.city].name, транспорт: leg.mode === "train" ? "поезд" : "самолёт",
        минутВТранспорте: leg.minutes, оценка: leg.estimated,
      })),
    };
    const result = await complete({ instructions, input: JSON.stringify(facts), maxTokens: 330, invalidReply }, signal);
    if (!isRecord(result) || typeof result.explanation !== "string") throw invalidReply();
    const explanation = result.explanation.trim();
    if (!explanation || explanation.length > maxStopExplanationLength) throw invalidReply();
    return { explanation };
  };
}
