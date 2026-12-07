import { useEffect, useRef, useState } from "react";
import { maxWishLength, type TripWishes as Wishes } from "../../shared/trip-wishes";
import { cities } from "../data/catalog";
import { attractionById } from "../data/attractions";
import { applyTripWishes, automaticPreferences, newTripInput } from "../lib/automatic-preferences";
import { daysText, money } from "../lib/format";
import { mandatoryCities } from "../lib/journey";
import type { TripInput } from "../types";

const interestLabels = { city: "города", nature: "природа", sea: "море" };
const paceLabels = { slow: "спокойный", balanced: "умеренный", active: "насыщенный" };
const transportLabels = { mixed: "короткие поезда и самолёты", train: "только поезда до двух часов", air: "самолёты" };

export default function TripWishes({ input, onApply, onReset }: {
  input: TripInput; onApply: (trip: TripInput) => void; onReset: (trip: TripInput) => void;
}) {
  const [text, setText] = useState(""), [loading, setLoading] = useState(false);
  const [preview, setPreview] = useState<{ wishes: Wishes; base: TripInput } | null>(null), [message, setMessage] = useState("");
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);

  async function parse() {
    const prompt = text.trim();
    if (!prompt || loading) return;
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    const base = newTripInput();
    onReset(base);
    setLoading(true); setPreview(null); setMessage("");
    try {
      const response = await fetch("/api/trip/wishes", { method: "POST", signal: controller.signal,
        headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: prompt }) });
      const reply = await response.json();
      if (!response.ok) throw new Error(reply.error?.message || "Сервис разбора пожеланий недоступен.");
      if (!controller.signal.aborted) setPreview({ wishes: reply, base });
    } catch (error) {
      if (!controller.signal.aborted) setMessage(error instanceof Error && !(error instanceof SyntaxError || error instanceof TypeError)
        ? error.message : "Не удалось получить ответ. Попробуйте ещё раз или заполните форму вручную.");
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }

  const wishes = preview?.wishes;
  const proposed = preview ? applyTripWishes(preview.base, preview.wishes) : null;
  const tooMany = proposed && mandatoryCities(proposed).length > 5;
  const placeWishes = wishes ? wishes.placeWishes ?? [] : input.journey?.placeWishes ?? [];
  const fields = wishes && proposed ? [
    wishes.days && ["Срок", daysText(wishes.days)],
    wishes.pace && ["Темп", paceLabels[wishes.pace]],
    wishes.interests && ["Интересы", proposed.interests.map(id => interestLabels[id]).join(", ")],
    wishes.budget && ["Жильё и переезды", money(wishes.budget)],
    wishes.transport && ["Транспорт", transportLabels[wishes.transport]],
    wishes.required && ["Добавить города", wishes.required.map(id => cities[id].name).join(", ")],
  ].filter((row): row is string[] => Array.isArray(row)) : [];

  return <section className="trip-wishes" aria-labelledby="trip-wishes-label">
      <label id="trip-wishes-label" htmlFor="trip-wishes-text">Опишите поездку своими словами</label>
      <textarea id="trip-wishes-text" value={text} maxLength={maxWishLength} rows={3}
        placeholder="Хочу увидеть Великую стену, мегаполис и природу. Если по пути можно посмотреть на панд, добавьте их."
        onChange={event => {
          pending.current?.abort(); setLoading(false); setPreview(null); setMessage(""); setText(event.target.value);
        }} />
      <p>YandexGPT предложит места из каталога. Каждый новый разбор сбрасывает предыдущие пожелания в форме.</p>
      <button type="button" className="tv-button" disabled={!text.trim() || loading} onClick={parse}>
        {loading ? "Разбираем пожелания…" : "Разобрать пожелания"}
      </button>
      <div aria-live="polite">
        {message && <p>{message}</p>}
        {placeWishes.length > 0 && <ul className="trip-wish-places" aria-label="Места для подбора маршрута">{placeWishes.map((wish, index) => (
          <li key={index}>
            <div><strong>{wish.label}</strong><small>{wish.optional ? "Если по пути" : "Одно из этих мест"}</small></div>
            <ul>{wish.placeIds.map(id => {
              const place = attractionById(id)!;
              return <li key={id}>{place.name} <span>· {cities[place.city].name}</span></li>;
            })}</ul>
            {!wishes && <button type="button" className="tv-button tv-secondary" onClick={() => {
              if (!input.journey) return;
              onApply(automaticPreferences({ ...input, journey: { ...input.journey, placeWishes: placeWishes.filter((_, i) => i !== index) } }));
              setMessage("");
            }}>Убрать «{wish.label}»</button>}
          </li>
        ))}</ul>}
        {wishes && <>
          {fields.length > 0 ? <dl>{fields.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
            : !placeWishes.length && <p>Не удалось выделить пожелания для подбора. Попробуйте назвать места или описать, что хотите увидеть.</p>}
          {wishes.unsupported && wishes.unsupported.length > 0 && <p>За пределами подбора · {wishes.unsupported.join(" · ")}</p>}
          {tooMany && <p>С учётом выбранных мест получается больше пяти городов. Уберите лишние города или измените текст.</p>}
          {(fields.length > 0 || placeWishes.length > 0) && <button type="button" className="tv-button tv-primary" disabled={Boolean(tooMany)}
            onClick={() => {
              if (!proposed || tooMany) return;
              onApply(proposed); setPreview(null); setMessage("Пожелания внесены в форму. Можно подбирать маршрут.");
            }}>Применить к форме</button>}
        </>}
      </div>
  </section>;
}
