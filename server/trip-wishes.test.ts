import test from "node:test";
import assert from "node:assert/strict";
import { createWishParser } from "./trip-wishes";
import { applyTripWishes, automaticPreferences } from "../src/lib/automatic-preferences";
import { defaultInput, generateRoutes } from "../src/lib/planner";

const settings = { YANDEX_GPT_API_KEY: "test-only", YANDEX_FOLDER_ID: "test-folder" };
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
    alternative('{"required":["san","san"]}'), alternative('{"startDate":"2027-01-01"}'), alternative('{"days":7}', "ALTERNATIVE_STATUS_TRUNCATED_FINAL")]) {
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
