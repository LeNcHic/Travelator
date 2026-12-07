import test from "node:test";
import assert from "node:assert/strict";
import { createWishParser as wishParser } from "./trip-wishes";
import { createYandexCompletion } from "./yandex-gpt";
import { applyTripWishes, automaticPreferences, newTripInput, toggleAutomaticPlace } from "../src/lib/automatic-preferences";
import { defaultInput, generateRoutes, schedule, totals } from "../src/lib/planner";
import { assignVisit, cityDays, reconcileCityPlans } from "../src/lib/city-planner";
import { isPlan, parseSaved } from "../src/lib/storage";
import { wishCoverage } from "../src/lib/wish-places";
import { tripKey } from "../shared/trip-key";

const settings = { YANDEX_GPT_API_KEY: "test-only", YANDEX_FOLDER_ID: "test-folder" };
const createWishParser = (env: Record<string, string>, request: typeof fetch) => wishParser(createYandexCompletion(env, request));
const signal = new AbortController().signal;
const requestBody = { text: "На неделю в Санью, море и отдых без спешки. На жильё и транспорт 6000 юаней." };
const alternative = (text: string, status = "ALTERNATIVE_STATUS_FINAL") =>
  ({ alternatives: [{ message: { text }, status }] });

test("YandexGPT wish proposal goes through the same form and planner as manual input", async () => {
  const expected = { days: 7, interests: ["sea"], required: ["san"], pace: "slow", budget: 6000 };
  const parse = createWishParser(settings, async (url, options) => {
    assert.equal(url, "https://ai.api.cloud.yandex.net/foundationModels/v1/completion");
    assert.equal(new Headers(options?.headers).get("Authorization"), "Api-Key test-only");
    const completion = JSON.parse(String(options?.body));
    assert.equal(completion.modelUri, "gpt://test-folder/yandexgpt-5.1");
    assert.deepEqual(completion.messages[1], { role: "user", text: requestBody.text });
    return Response.json({ result: alternative(JSON.stringify(expected)) });
  });
  const wishes = await parse(requestBody, signal);
  assert.deepEqual(wishes, expected);
  const previous = automaticPreferences(defaultInput());
  const next = applyTripWishes(previous, wishes);
  assert.deepEqual(previous.required, []);
  assert.equal(next.budget, 6000);
  assert.equal(next.days, 7);
  const plans = generateRoutes(next).plans;
  assert.ok(plans.length);
  assert.ok(plans.every(plan => plan.cities.includes("san")));
});

test("partial wishes preserve exact dates, manual places and existing city selections", async () => {
  const base = automaticPreferences({ ...defaultInput(), required: ["sha"], budget: 7500 });
  const before = { ...base, journey: { ...base.journey!, flexibleDates: false, requiredPlaces: ["bei-wall"] } };
  const parse = createWishParser(settings, async () => Response.json(alternative('{"required":["sha","xan"],"unsupported":["вид на реку"]}')));
  const next = applyTripWishes(before, await parse({ text: "Шанхай и Сиань, вид на реку" }, signal));
  assert.deepEqual(next.required, ["sha", "xan"]);
  assert.equal(next.startDate, before.startDate);
  assert.equal(next.journey?.flexibleDates, false);
  assert.deepEqual(next.journey?.requiredPlaces, ["bei-wall"]);
  assert.equal(next.budget, 7500);
  assert.equal(next.days, before.days);
  assert.ok(!("unsupported" in next));
});

test("the trip graph chooses among concrete matches and keeps a panda-only city off the route", async () => {
  const placeWishes = [
    { label: "Великая стена", placeIds: ["bei-wall", "qhd-pass"], optional: false },
    { label: "Мегаполис", placeIds: ["sha-tower", "sha-bund"], optional: false },
    { label: "Природа", placeIds: ["han-westlake", "zjj-yuanjiajie"], optional: false },
    { label: "Панды по пути", placeIds: ["che-pandas"], optional: true },
  ];
  const parse = createWishParser(settings, async (_url, init) => {
    const request = JSON.parse(String(init?.body));
    for (const { placeIds } of placeWishes) {
      for (const id of placeIds) assert.ok(request.messages[0].text.includes(id));
    }
    return Response.json(alternative(JSON.stringify({ placeWishes, interests: ["city", "nature"] })));
  });
  const before = automaticPreferences({ ...defaultInput(), days: 10, startDate: "2027-03-15" });
  const wishes = await parse({ text: "Хочу увидеть Великую стену, мегаполис и природу. Панд только если по пути." }, signal);
  const input = applyTripWishes(before, wishes);
  assert.notEqual(tripKey(input), tripKey(applyTripWishes(before, { interests: wishes.interests })));
  const result = generateRoutes(input);
  assert.ok(result.plans.length, result.errors.join());
  for (const plan of result.plans) {
    const matches = wishCoverage(plan, input);
    assert.ok(matches.filter(match => !match.wish.optional).every(match => match.place));
    assert.equal(matches.find(match => match.wish.optional)?.place, undefined);
    assert.ok(!plan.cities.includes("che"));
    assert.ok(!plan.cities.includes("san"));
    assert.ok(totals(plan, input).total <= input.budget);
    assert.ok(isPlan(plan, input));
    const wall = matches[0].place!;
    const wallCity = plan.cities.find(city => plan.visits?.[city]?.flat().includes(wall))!;
    assert.equal(assignVisit(plan, input, wallCity, wall, null), null);
    assert.deepEqual(parseSaved(JSON.stringify([{ id: "wish-trip", savedAt: "2026-12-06T15:00:00Z", input, plan }]))[0]?.input, input);
  }
});

test("a panda visit is scheduled when the trip already stops in Chengdu", () => {
  const input = applyTripWishes({ ...defaultInput(), days: 7 }, {
    required: ["che"],
    interests: ["city", "nature"],
    placeWishes: [
      { label: "Чайная и парк", placeIds: ["che-people"], optional: false },
      { label: "Панды по пути", placeIds: ["che-pandas"], optional: true },
    ],
  });
  const result = generateRoutes(input);
  assert.ok(result.plans.length, result.errors.join());
  assert.deepEqual(result.plans[0].cities, ["che"]);
  assert.deepEqual(wishCoverage(result.plans[0], input).map(match => match.place), ["che-people", "che-pandas"]);
});

test("a 21-day beach trip to Shenzhen includes Dameisha without requiring a transfer", () => {
  for (const interests of [["sea"], ["city", "nature", "sea"]] as const) {
    const input = applyTripWishes(newTripInput(), {
      days: 21, interests: [...interests], required: ["she"], transport: "train",
      placeWishes: [{ label: "Пляжный отдых в Шэньчжэне", placeIds: ["she-dameisha"], optional: false }],
    });
    const result = generateRoutes(input);
    assert.ok(result.plans.length, result.errors.join());
    const plan = result.plans[0];
    assert.deepEqual(plan.cities, ["she"]);
    assert.equal(totals(plan, input).tripDays, 21);
    assert.ok(totals(plan, input).total <= input.budget);
    assert.equal(wishCoverage(plan, input)[0].place, "she-dameisha");
    assert.ok(isPlan(plan, input));
  }
  const manual = toggleAutomaticPlace(automaticPreferences(newTripInput(), { days: 21, interests: ["sea"] }), "she-dameisha", "she", true);
  const plan = generateRoutes(manual).plans[0];
  assert.ok(plan?.cities.includes("she"));
  assert.ok(cityDays(reconcileCityPlans(plan, manual), manual, "she").flat().includes("she-dameisha"));
  assert.equal(totals(plan, manual).tripDays, 21);
});

test("a broader interest can add a connected stop while keeping the specified visit", () => {
  const input = applyTripWishes(newTripInput(), {
    days: 10, interests: ["city", "nature"], required: ["sha"], transport: "train",
    placeWishes: [{ label: "Шанхайская башня", placeIds: ["sha-tower"], optional: false }],
  });
  const result = generateRoutes(input);
  assert.ok(result.plans.length, result.errors.join());
  for (const plan of result.plans) {
    assert.ok(plan.cities.length > 1);
    assert.equal(wishCoverage(plan, input)[0].place, "sha-tower");
    assert.ok(schedule(plan, input).every(row => !row.ticket || row.ticket.mode === "train" && row.ticket.minutes <= 120));
    assert.ok(isPlan(plan, input));
  }
});

test("invalid input and missing credentials are handled before contacting the provider", async () => {
  const parse = createWishParser({}, async () => assert.fail("unexpected network request"));
  for (const body of [{ text: " " }, { text: "а".repeat(801) }, {}]) {
    await assert.rejects(parse(body, signal), { code: "INVALID_WISHES" });
  }
  await assert.rejects(parse(requestBody, signal), { status: 503, code: "YAGPT_NOT_CONFIGURED" });
});

test("incomplete or invalid output never becomes a form update", async () => {
  for (const reply of [alternative("broken"), alternative('{"days":50}'), alternative('{"required":["unknown"]}'),
    alternative('{"pace":["slow"]}'), alternative('{"budget":"5000"}'), alternative('{"interests":["sea","sea"]}'),
    alternative('{"required":["san","san"]}'), alternative('{"startDate":"2027-01-01"}'),
    alternative('{"placeWishes":[{"label":"Место","placeIds":["invented-place"],"optional":false}]}'),
    alternative('{"days":7}', "ALTERNATIVE_STATUS_TRUNCATED_FINAL")]) {
    const parse = createWishParser(settings, async () => Response.json({ result: reply }));
    await assert.rejects(parse(requestBody, signal), { code: "INVALID_WISHES_REPLY" });
  }
});

test("provider failures return safe, retryable errors", async () => {
  for (const [status, code] of [[429, "YAGPT_RATE_LIMIT"], [403, "YAGPT_ACCESS_DENIED"], [500, "YAGPT_UNAVAILABLE"]] as const) {
    const parse = createWishParser(settings, async () => new Response("private diagnostic", { status }));
    await assert.rejects(parse(requestBody, signal), { code, message: /^(?!.*private)/ });
  }
});
