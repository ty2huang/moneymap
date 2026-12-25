import {
  chooseMonths,
  endsNow,
  includesMonth,
  isInOneGo,
  type Months,
  monthsOf,
  monthText,
  monthYearText,
  rangeText,
} from "@moneymap/client/lib/months";
import {
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import { Icon } from "../ui/Icon";

export type TimeUnit = "years" | "months";
const UNITS = { years: "Years", months: "Months" };

export interface TimelineProps {
  dates: readonly string[];
  chosen: Months | null;
  onChoose: (months: Months | null) => void;
  unit: TimeUnit;
  onUnit: (unit: TimeUnit) => void;
  // The household's own choice, for a button that goes between it and all the months. Null if
  // that's all of them.
  preset?: Months | null;
}

function reveal(box: HTMLElement, tile: HTMLElement) {
  const spare = tile.offsetWidth / 2;
  box.scrollLeft = Math.max(
    tile.offsetLeft + tile.offsetWidth + spare - box.clientWidth,
    Math.min(tile.offsetLeft - spare, box.scrollLeft),
  );
}

function revealChosen(box: HTMLElement) {
  const chosen = box.querySelectorAll<HTMLElement>(".time-tile.is-on");
  for (const tile of [chosen[0], chosen[chosen.length - 1]]) if (tile) reveal(box, tile);
}

export function Timeline({ dates, chosen, onChoose, unit, onUnit, preset }: TimelineProps) {
  const id = useId();
  const months = useMemo(() => monthsOf(dates), [dates]);
  const [draft, setDraft] = useState<Months | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const attachScroller = useCallback((box: HTMLDivElement | null) => {
    scroller.current = box;
    if (box) revealChosen(box);
  }, []);
  const track = useRef<HTMLDivElement>(null);
  const first = useRef<HTMLInputElement>(null);
  const last = useRef<HTMLInputElement>(null);

  const years = useMemo(
    () =>
      [...new Set(months.map((m) => m.slice(0, 4)))].map((y) =>
        months.filter((m) => m.startsWith(y)),
      ),
    [months],
  );
  const periods = useMemo(
    () => (unit === "years" ? years : months.map((m) => [m])),
    [unit, years, months],
  );
  const on = draft ?? (chosen ? months.filter((m) => includesMonth(chosen, m)) : months);
  const isOn = new Set(on);
  const isAll = on.length === months.length;
  const presetLabel = isAll ? "Back to the household’s dates" : "Show all months";
  const nameOf = ([month = ""]: Months) =>
    unit === "years" ? month.slice(0, 4) : monthYearText(month, "long");

  const tileOf = (month: string | undefined, otherwise: number) =>
    month ? periods.findIndex((period) => period.includes(month)) : otherwise;
  const from = tileOf(on[0], 0);
  const to = tileOf(on.at(-1), periods.length - 1);

  const between = (a: number, b: number) => periods.slice(a, b + 1).flat();
  function choose(next: Months) {
    const now = chosen ? months.filter((m) => includesMonth(chosen, m)) : months;
    if (next.join() === now.join()) return;
    onChoose(next.length < months.length ? chooseMonths(next, unit === "years") : null);
  }

  function setEnd(which: "from" | "to", i: number) {
    if (which === "from") choose(between(Math.min(i, to), to));
    else choose(between(from, Math.max(i, from)));
    const box = scroller.current;
    const tile = box?.querySelectorAll<HTMLElement>(".time-tile")[i];
    if (box && tile) reveal(box, tile);
  }

  function onPress(e: ReactPointerEvent<HTMLDivElement>) {
    const el = track.current;
    const box = scroller.current;
    if (e.button || !el || !box) return;
    const tileAt = (x: number) => {
      const r = el.getBoundingClientRect();
      const i = Math.floor(((x - r.left) / r.width) * periods.length);
      return Math.max(0, Math.min(periods.length - 1, i));
    };
    const grabbed = (e.target as HTMLElement).dataset.end;
    const pressed = tileAt(e.clientX);

    const drag = new AbortController();
    const { signal } = drag;
    if (e.pointerType === "touch" && !grabbed) {
      const done = (event: PointerEvent) => {
        drag.abort();
        if (event.type === "pointerup") choose(between(pressed, pressed));
      };
      el.addEventListener("pointerup", done, { signal });
      el.addEventListener("pointercancel", done, { signal });
      return;
    }

    let anchor = pressed;
    if (grabbed) anchor = grabbed === "from" ? to : from;
    else if (e.shiftKey) anchor = pressed < from ? to : from;
    const edges = box.getBoundingClientRect();
    let x = e.clientX;
    let frame = 0;
    let lastFrame = 0;
    let picked: Months | null = null;
    const pick = () => {
      const i = tileAt(Math.max(edges.left, Math.min(edges.right - 1, x)));
      picked = between(Math.min(anchor, i), Math.max(anchor, i));
      setDraft(picked);
    };
    const follow = (now: number) => {
      const ms = Math.min(50, lastFrame ? now - lastFrame : 16);
      frame = 0;
      lastFrame = now;
      const past = x < edges.left + 16 ? x - edges.left - 16 : Math.max(0, x - edges.right + 16);
      const before = box.scrollLeft;
      box.scrollLeft += Math.max(-0.7, Math.min(0.7, past / 50)) * ms;
      if (box.scrollLeft === before) {
        lastFrame = 0;
        return;
      }
      pick();
      frame = requestAnimationFrame(follow);
    };
    const onMove = (event: PointerEvent) => {
      x = event.clientX;
      pick();
      if (!frame) frame = requestAnimationFrame(follow);
    };
    const onStop = (event: PointerEvent) => {
      cancelAnimationFrame(frame);
      drag.abort();
      setDraft(null);
      if (picked && event.type === "pointerup") choose(picked);
    };
    e.preventDefault();
    el.setPointerCapture(e.pointerId);
    (grabbed === "from" ? first : last).current?.focus({ preventScroll: true });
    if (!grabbed) pick();
    el.addEventListener("pointermove", onMove, { signal });
    el.addEventListener("pointerup", onStop, { signal });
    el.addEventListener("pointercancel", onStop, { signal });
  }

  const bands: [from: number, to: number][] = [];
  periods.forEach((period, i) => {
    if (!period.some((m) => isOn.has(m))) return;
    const band = bands.at(-1);
    if (band?.[1] === i) band[1] = i + 1;
    else bands.push([i, i + 1]);
  });

  const end = (which: "from" | "to", label: string) => {
    const i = which === "from" ? from : to;
    const isCurrent = which === "to" && on.length > 0 && endsNow(on, unit === "years");
    return (
      <>
        <input
          ref={which === "from" ? first : last}
          type="range"
          min={0}
          max={periods.length - 1}
          value={i}
          aria-label={`${label} ${unit === "years" ? "year" : "month"}`}
          aria-valuetext={`${nameOf(periods[i] ?? [])}${isCurrent ? ", current" : ""}`}
          onChange={(e) => setEnd(which, Number(e.target.value))}
        />
        <span className={`time-end is-${which}`} data-end={which} />
      </>
    );
  };

  if (!months.length) return null;
  const style = { "--count": periods.length, "--from": from, "--to": to + 1 } as CSSProperties;
  return (
    <fieldset className="timeline" aria-label="Years and months shown">
      <div className="time-info">
        <div className="time-range">
          <strong>{rangeText(months, on, unit === "years")}</strong>
          {preset !== undefined && (!isAll || preset) && (
            <button
              type="button"
              className="icon-btn"
              aria-label={presetLabel}
              title={presetLabel}
              onClick={() => onChoose(isAll ? preset : null)}
            >
              <Icon name={isAll ? "undo" : "x"} size={14} />
            </button>
          )}
        </div>
        <div className="segmented" role="radiogroup" aria-label="Choose by">
          {(Object.keys(UNITS) as TimeUnit[]).map((value) => (
            <label key={value}>
              <input
                type="radio"
                name={id}
                value={value}
                checked={unit === value}
                onChange={() => {
                  flushSync(() => onUnit(value));
                  if (scroller.current) revealChosen(scroller.current);
                }}
              />
              <span>{UNITS[value]}</span>
            </label>
          ))}
        </div>
      </div>
      <div className="time-scroll" ref={attachScroller}>
        <div className="time-slots">
          <div
            className={`time-track is-${unit}`}
            ref={track}
            style={style}
            onPointerDown={onPress}
          >
            <div>
              {bands.map(([a, b]) => (
                <span
                  key={a}
                  className="time-chosen"
                  style={{ "--from": a, "--to": b } as CSSProperties}
                />
              ))}
            </div>
            {periods.map((period) => (
              <Tile
                key={period[0]}
                name={nameOf(period)}
                period={period}
                on={period.filter((m) => isOn.has(m))}
                months={months}
                unit={unit}
              />
            ))}
            {unit === "months" && (
              <div className="time-years" aria-hidden="true">
                {years.map((year) => (
                  <span key={year[0]} style={{ "--months": year.length } as CSSProperties}>
                    <span>{year[0]?.slice(0, 4)}</span>
                  </span>
                ))}
              </div>
            )}
            {end("from", "First")}
            {end("to", "Last")}
          </div>
        </div>
      </div>
    </fieldset>
  );
}

interface TileProps {
  name: string;
  period: Months;
  on: Months;
  months: Months;
  unit: TimeUnit;
}
function Tile({ name, period, on, months, unit }: TileProps) {
  const [month = ""] = period;
  const of = on.length ? on : period;
  const ends = [...new Set([of[0] ?? "", of.at(-1) ?? ""])];
  const isJanuary = month.endsWith("-01");
  return (
    <span
      className={`time-tile ${isJanuary ? "is-january" : ""} ${on.length ? "is-on" : ""}`}
      title={name}
    >
      {unit === "years" ? (
        <>
          <strong>{month.slice(0, 4)}</strong>
          <small>
            {isInOneGo(months, of) ? ends.map(monthText).join(" – ") : `${of.length} months`}
          </small>
        </>
      ) : (
        monthText(month)
      )}
    </span>
  );
}
