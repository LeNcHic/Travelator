import { HotelApiError } from "./hotels.ts";

type CompletionOptions = {
  instructions: string;
  input: string;
  maxTokens: number;
  invalidReply: () => HotelApiError;
};

export type YandexCompletion = (options: CompletionOptions, signal: AbortSignal) => Promise<unknown>;

export function createYandexCompletion(env: Record<string, string | undefined>, request = fetch): YandexCompletion {
  const key = env.YANDEX_GPT_API_KEY?.trim(), folder = env.YANDEX_FOLDER_ID?.trim();
  let active = 0;
  let recent: number[] = [];

  return async ({ instructions, input, maxTokens, invalidReply }, signal) => {
    if (!key || !folder) throw new HotelApiError(503, "YAGPT_NOT_CONFIGURED", "YandexGPT пока не подключён.");
    const now = Date.now();
    recent = recent.filter(time => now - time < 60000);
    if (recent.length >= 12 || active >= 2) throw new HotelApiError(429, "YAGPT_BUSY", "Сейчас много запросов. Повторите через минуту.");
    recent.push(now);
    active++;
    const timeout = AbortSignal.timeout(20000);
    try {
      const response = await request("https://ai.api.cloud.yandex.net/foundationModels/v1/completion", {
        method: "POST", redirect: "error", signal: AbortSignal.any([signal, timeout]),
        headers: { Authorization: `Api-Key ${key}`, "Content-Type": "application/json", "x-data-logging-enabled": "false" },
        body: JSON.stringify({ modelUri: `gpt://${folder}/yandexgpt-5.1`,
          completionOptions: { stream: false, temperature: 0, maxTokens: String(maxTokens) }, jsonObject: true,
          messages: [{ role: "system", text: instructions }, { role: "user", text: input }] }),
      });
      if (!response.ok) {
        console.warn("YandexGPT completion returned HTTP %d", response.status);
        if (response.status === 401 || response.status === 403)
          throw new HotelApiError(502, "YAGPT_ACCESS_DENIED", "YandexGPT отклонил доступ. Проверьте API-ключ, права сервисного аккаунта и платёжный аккаунт.");
        if (response.status === 429) throw new HotelApiError(429, "YAGPT_RATE_LIMIT", "Лимит YandexGPT исчерпан. Попробуйте позже.");
        throw new HotelApiError(502, "YAGPT_UNAVAILABLE", "YandexGPT сейчас недоступен. Попробуйте позже.");
      }
      const payload = await response.json();
      const alternative = (payload?.result ?? payload)?.alternatives?.[0];
      if (alternative?.status !== "ALTERNATIVE_STATUS_FINAL" || typeof alternative.message?.text !== "string") throw invalidReply();
      return JSON.parse(alternative.message.text);
    } catch (error) {
      if (error instanceof HotelApiError) throw error;
      if (error instanceof SyntaxError) throw invalidReply();
      if (timeout.aborted) throw new HotelApiError(504, "YAGPT_TIMEOUT", "YandexGPT не успел ответить. Попробуйте ещё раз.");
      throw new HotelApiError(502, "YAGPT_UNAVAILABLE", "Не удалось связаться с YandexGPT. Попробуйте позже.");
    } finally { active--; }
  };
}
