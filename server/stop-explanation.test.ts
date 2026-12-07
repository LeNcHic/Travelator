import test from "node:test";
import assert from "node:assert/strict";
import { createStopExplainer } from "./stop-explanation";
import { createYandexCompletion } from "./yandex-gpt";
import { stopExplanationInput } from "../src/lib/stop-explanation";
import { applyTripWishes } from "../src/lib/automatic-preferences";
import { defaultInput, generateRoutes } from "../src/lib/planner";

const signal = new AbortController().signal;
const input = applyTripWishes({ ...defaultInput(), days: 7 }, {
  interests: ["city", "nature"],
  placeWishes: [
    { label: "Великая стена", placeIds: ["bei-wall"], optional: false },
    { label: "Шанхай в деталях", placeIds: ["sha-tower"], optional: false },
  ],
});
const plan = generateRoutes(input).plans[0];
const query = stopExplanationInput(plan, input, "bei");

test("YandexGPT explains the selected stop using the actual programme and connection", async () => {
  assert.ok(query.requiredVisits.includes("bei-wall"));
  const explanation = "Один день оставили на Великую стену. Остальное время в Пекине распределено между городскими посещениями и отдыхом.";
  const complete = createYandexCompletion({ YANDEX_GPT_API_KEY: "test-key", YANDEX_FOLDER_ID: "test-folder" }, async (_url, init) => {
    const request = JSON.parse(String(init?.body));
    const facts = JSON.parse(request.messages[1].text);
    assert.equal(facts.город, "Пекин");
    assert.equal(facts.днейЗдесь, plan.days[plan.cities.indexOf("bei")]);
    assert.equal(facts.свободныеДни, query.days.filter(day => !day.length).length);
    assert.equal(facts.переезды[0].город, "Шанхай");
    assert.equal(facts.переезды[0].оценка, true);
    assert.ok(facts.программа.flatMap((day: { места: unknown[] }) => day.места)
      .some((place: { название: string; пожелание: string }) => place.название === "Великая китайская стена" && place.пожелание === "обязательное"));
    assert.ok(!request.messages[1].text.includes("Шанхай в деталях"));
    return Response.json({ result: { alternatives: [{ status: "ALTERNATIVE_STATUS_FINAL", message: { text: JSON.stringify({ explanation }) } }] } });
  });
  assert.deepEqual(await createStopExplainer(complete)(query, signal), { explanation });
});

test("incorrect stop data is rejected before generation and an empty reply triggers fallback", async () => {
  const noCall = createStopExplainer(async () => assert.fail("unexpected model request"));
  await assert.rejects(noCall({ ...query, days: [["sha-tower"]] }, signal), { code: "INVALID_STOP" });
  await assert.rejects(noCall({ ...query, days: [], requiredVisits: [] }, signal), { code: "INVALID_STOP" });
  await assert.rejects(createStopExplainer(async () => ({ explanation: " " }))(query, signal), { code: "INVALID_STOP_EXPLANATION" });
});
