import { useEffect, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import { maxWishLength, type TripWishes as Wishes } from "../../shared/trip-wishes";
import { cities } from "../data/catalog";
import { applyTripWishes } from "../lib/automatic-preferences";
import { daysText, money } from "../lib/format";
import { mandatoryCities } from "../lib/journey";
import type { TripInput } from "../types";

const interestLabels = { city: "города", nature: "природа", sea: "море" };
const paceLabels = { slow: "спокойный", balanced: "умеренный", active: "насыщенный" };
const transportLabels = { mixed: "короткие поезда и самолёты", train: "только поезда до двух часов", air: "самолёты" };

export default function TripWishes({ input, onApply }: { input: TripInput; onApply: (trip: TripInput) => void }) {
  const [text, setText] = useState(""), [loading, setLoading] = useState(false);
  const [wishes, setWishes] = useState<Wishes | null>(null), [message, setMessage] = useState("");
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);

  async function parse() {
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    setLoading(true); setWishes(null); setMessage("");
    try {
      const response = await fetch("/api/trip/wishes", { method: "POST", signal: controller.signal,
        headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text }) });
      const reply = await response.json();
      if (!response.ok) throw new Error(reply.error?.message || "Сервис разбора пожеланий недоступен.");
      if (!controller.signal.aborted) setWishes(reply);
    } catch (error) {
      if (!controller.signal.aborted) setMessage(error instanceof Error && !(error instanceof SyntaxError || error instanceof TypeError)
        ? error.message : "Не удалось получить ответ. Попробуйте ещё раз или заполните форму вручную.");
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }

  const proposed = wishes ? applyTripWishes(input, wishes) : null;
  const tooMany = proposed && mandatoryCities(proposed).length > 5;
  const fields = wishes && proposed ? [
    wishes.days && ["Срок", daysText(wishes.days)],
    wishes.pace && ["Темп", paceLabels[wishes.pace]],
    wishes.interests && ["Интересы", proposed.interests.map(id => interestLabels[id]).join(", ")],
    wishes.budget && ["Жильё и переезды", money(wishes.budget)],
    wishes.transport && ["Транспорт", transportLabels[wishes.transport]],
    wishes.required && ["Добавить города", wishes.required.map(id => cities[id].name).join(", ")],
  ].filter((row): row is string[] => Array.isArray(row)) : [];

  return <details className="simple-extra trip-wishes">
    <summary><span>Описать поездку своими словами</span><ChevronDown /></summary>
    <div className="simple-extra-body">
      <label htmlFor="trip-wishes-text">Каким вы представляете путешествие?</label>
      <textarea id="trip-wishes-text" value={text} maxLength={maxWishLength} rows={3}
        placeholder="Хочу на неделю к морю в Санью, в спокойном темпе. На жильё и переезды до 6000 юаней."
        onChange={event => {
          pending.current?.abort(); setLoading(false); setWishes(null); setMessage(""); setText(event.target.value);
        }} />
      <p>По кнопке текст отправится в YandexGPT. Вы сможете проверить параметры до применения.</p>
      <button type="button" className="tv-button" disabled={!text.trim() || loading} onClick={parse}>
        {loading ? "Разбираем пожелания…" : "Разобрать пожелания"}
      </button>
      <div aria-live="polite">
        {message && <p>{message}</p>}
        {wishes && <>
          {fields.length > 0 ? <dl>{fields.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
            : <p>Не удалось выделить параметры формы. Уточните срок, интересы или темп.</p>}
          {wishes.unsupported && wishes.unsupported.length > 0 && <p>За пределами подбора · {wishes.unsupported.join(" · ")}</p>}
          {tooMany && <p>С учётом выбранных мест получается больше пяти городов. Уберите лишние города или измените текст.</p>}
          {fields.length > 0 && <button type="button" className="tv-button tv-primary" disabled={Boolean(tooMany)}
            onClick={() => {
              if (!proposed || tooMany) return;
              onApply(proposed); setWishes(null); setMessage("Пожелания внесены в форму. Можно подбирать маршрут.");
            }}>Применить к форме</button>}
        </>}
      </div>
    </div>
  </details>;
}
