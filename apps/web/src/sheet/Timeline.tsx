/*
 * Picks a range of years or months, like a timeline in Excel: a tile for each, with an end to drag on either side of what's
 * chosen. Pressing a tile picks it, and dragging picks several. Dragging only shows what it would pick: it's chosen when let
 * go, so the page behind it changes once.
 */
import {
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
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
} from "./months";

export type TimeUnit = "years" | "months";
const UNITS = { years: "Years", months: "Months" };

interface Props {
  /** Every date there is, in any order. */
  dates: readonly string[];
  /** Null for all the months. */
  chosen: Months | null;
  onChoose: (months: Months | null) => void;
  unit: TimeUnit;
  onUnit: (unit: TimeUnit) => void;
}

export function Timeline({ dates, chosen, onChoose, unit, onUnit }: Props) {
  const id = useId();
  const months = useMemo(() => monthsOf(dates), [dates]);
  const [draft, setDraft] = useState<Months | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const first = useRef<HTMLInputElement>(null);
  const last = useRef<HTMLInputElement>(null);

  /* Each tile is a list of months: one, or a year of them. */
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
  const nameOf = ([month = ""]: Months) =>
    unit === "years" ? month.slice(0, 4) : monthYearText(month, "long");

  /* The first and last tiles with anything chosen. With nothing chosen, all of them, so there's something to move. */
  const tileOf = (month: string | undefined, otherwise: number) =>
    month ? periods.findIndex((period) => period.includes(month)) : otherwise;
  const from = tileOf(on[0], 0);
  const to = tileOf(on.at(-1), periods.length - 1);

  /** Scrolls just enough to show a tile, and a bit of the next one. */
  function reveal(i: number) {
    const box = scroller.current;
    const tile = box?.querySelectorAll<HTMLElement>(".time-tile")[i];
    if (!box || !tile) return;
    const spare = tile.offsetWidth / 2;
    box.scrollLeft = Math.max(
      tile.offsetLeft + tile.offsetWidth + spare - box.clientWidth,
      Math.min(tile.offsetLeft - spare, box.scrollLeft),
    );
  }
  // biome-ignore lint/correctness/useExhaustiveDependencies: only when it opens or the unit changes
  useLayoutEffect(() => {
    reveal(from);
    reveal(to);
  }, [unit]);

  const between = (a: number, b: number) => periods.slice(a, b + 1).flat();
  function choose(next: Months) {
    const now = chosen ? months.filter((m) => includesMonth(chosen, m)) : months;
    if (next.join() === now.join()) return;
    onChoose(next.length < months.length ? chooseMonths(next, unit === "years") : null);
  }

  /** For the keyboard: moves one end, as far as the other one. */
  function setEnd(which: "from" | "to", i: number) {
    if (which === "from") choose(between(Math.min(i, to), to));
    else choose(between(from, Math.max(i, from)));
    reveal(i);
  }

  /*
   * Dragging an end, or pressing Shift, keeps the other end where it is. Near either edge, the timeline scrolls along. On a
   * touch screen, dragging scrolls instead, unless it's an end.
   */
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
    /* Letting go chooses what's shown. If the browser takes the pointer away instead, nothing changes. */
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

  /* Tiles next to each other share one outline. */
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
    // biome-ignore lint/a11y/useSemanticElements: a fieldset can't be laid out like this
    <div className="timeline" role="group" aria-label="Years and months shown">
      <div className="time-info">
        <div className="time-range">
          <strong>{rangeText(months, on, unit === "years")}</strong>
        </div>
        <div className="segmented" role="radiogroup" aria-label="Choose by">
          {(Object.keys(UNITS) as TimeUnit[]).map((value) => (
            <label key={value}>
              <input
                type="radio"
                name={id}
                value={value}
                checked={unit === value}
                onChange={() => onUnit(value)}
              />
              <span>{UNITS[value]}</span>
            </label>
          ))}
        </div>
      </div>
      <div className="time-scroll" ref={scroller}>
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
    </div>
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
  /* The months it has, or the chosen ones. */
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
