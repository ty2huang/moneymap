/*
 * Picks a date, in the style of the app's menus. Clicking the month's name lists the months, and then the years, for dates
 * further back. Dates can always be typed instead. Touch screens keep the picker the phone or tablet has.
 */
import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { dateOn, dateParts, fmtDate, todayISO, toLocalDate, WEEKDAYS } from "../lib/dates";
import { Icon } from "./Icon";

/* ---------- Dates ---------- */

const addDays = (date: string, n: number) => {
  const [y, m, d] = dateParts(date);
  return dateOn(y, m, d + n);
};
/** The same day of another month, or that month's last. */
function addMonths(date: string, n: number) {
  const [y, m, d] = dateParts(date);
  const lastDay = dateParts(dateOn(y, m + n + 1, 0))[2];
  return dateOn(y, m + n, Math.min(d, lastDay));
}
const weekday = (date: string) => toLocalDate(date).getDay();

/* ---------- What each view shows ---------- */

interface Cell {
  /** The date it moves to. */
  date: string;
  /** The days it covers. */
  from: string;
  to: string;
  label: string;
  name: string;
  isOut?: boolean;
}
interface View {
  title: (date: string) => string;
  cells: (date: string) => Cell[];
  /** How far left and right go, up and down, and the buttons at the top. */
  across: (date: string, n: number) => string;
  down: (date: string, n: number) => string;
  page: (date: string, n: number) => string;
  unit: string;
  up?: ViewName;
  into?: ViewName;
}
type ViewName = "days" | "months" | "years";

const YEARS = 12; /* at a time */
const firstYear = (date: string) => {
  const [y] = dateParts(date);
  return y - (y % YEARS);
};

const VIEWS: Record<ViewName, View> = {
  days: {
    title: (date) => fmtDate(date, { month: "long", year: "numeric" }),
    cells(date) {
      const [y, m] = dateParts(date);
      const start = dateOn(y, m, 1 - weekday(dateOn(y, m, 1)));
      return Array.from({ length: 42 }, (_, i) => {
        const day = addDays(start, i);
        return {
          date: day,
          from: day,
          to: day,
          label: String(Number(day.slice(8))),
          name: fmtDate(day, { weekday: "long", month: "long", day: "numeric", year: "numeric" }),
          isOut: day.slice(0, 7) !== date.slice(0, 7),
        };
      });
    },
    across: addDays,
    down: (date, n) => addDays(date, 7 * n),
    page: addMonths,
    unit: "month",
    up: "months",
  },
  months: {
    title: (date) => date.slice(0, 4),
    cells(date) {
      const [y, now] = dateParts(date);
      return Array.from({ length: 12 }, (_, i) => {
        const from = dateOn(y, i + 1, 1);
        return {
          date: addMonths(date, i + 1 - now),
          from,
          to: dateOn(y, i + 2, 0),
          label: fmtDate(from, { month: "short" }),
          name: fmtDate(from, { month: "long", year: "numeric" }),
        };
      });
    },
    across: addMonths,
    down: (date, n) => addMonths(date, 3 * n),
    page: (date, n) => addMonths(date, 12 * n),
    unit: "year",
    up: "years",
    into: "days",
  },
  years: {
    title: (date) => `${firstYear(date)} – ${firstYear(date) + YEARS - 1}`,
    cells(date) {
      const [now] = dateParts(date);
      return Array.from({ length: YEARS }, (_, i) => {
        const y = firstYear(date) + i;
        const name = String(y);
        const moved = addMonths(date, 12 * (y - now));
        return { date: moved, from: dateOn(y, 1, 1), to: dateOn(y, 12, 31), label: name, name };
      });
    },
    across: (date, n) => addMonths(date, 12 * n),
    down: (date, n) => addMonths(date, 36 * n),
    page: (date, n) => addMonths(date, 12 * YEARS * n),
    unit: `${YEARS} years`,
    into: "months",
  },
};

/* ---------- The calendar ---------- */

interface Props {
  anchor: Element;
  /** What opened it, so pressing it again isn't a click outside. */
  button: RefObject<Element | null>;
  value: string;
  /** Leaves focus where it is, for a cell being edited. The arrow keys still work, and then Enter. */
  keepFocus?: boolean;
  onChoose: (date: string) => void;
  onClose: () => void;
}

export function Calendar({ anchor, button, value, keepFocus = false, onChoose, onClose }: Props) {
  const today = todayISO();
  const [viewName, setViewName] = useState<ViewName>("days");
  /* Where the arrow keys are. Its month is the one shown. */
  const [at, setAt] = useState(value || today);
  const [hasMoved, setHasMoved] = useState(false);
  const element = useRef<HTMLDivElement>(null);
  const view = VIEWS[viewName];

  const pick = (date: string) => {
    if (!view.into) {
      onChoose(date);
      return;
    }
    setViewName(view.into);
    setAt(date);
  };

  useLayoutEffect(() => {
    const el = element.current;
    if (!el) return;
    /* Under the anchor, or above it if there's more room. */
    const r = anchor.getBoundingClientRect();
    const below = r.bottom + 4;
    const fits = below + el.offsetHeight <= window.innerHeight - 8;
    const top = fits ? below : r.top - el.offsetHeight - 4;
    const left = Math.min(r.left, window.innerWidth - el.offsetWidth - 8);
    el.style.left = `${Math.max(8, left)}px`;
    el.style.top = `${Math.max(8, Math.min(top, window.innerHeight - el.offsetHeight - 8))}px`;
  }, [anchor]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: focus follows the date
  useLayoutEffect(() => {
    if (!keepFocus) {
      element.current
        ?.querySelector<HTMLElement>('.cal-cell[tabindex="0"]')
        ?.focus({ preventScroll: true });
    }
  }, [at, viewName, keepFocus]);

  const latest = useRef({ onKey: (_: KeyboardEvent) => {}, onClose });
  useLayoutEffect(() => {
    latest.current = { onKey, onClose };
  });
  useEffect(() => {
    const key = (e: KeyboardEvent) => latest.current.onKey(e);
    const outside = (e: Event) => {
      const target = e.target as Node;
      if (element.current?.contains(target) || button.current?.contains(target)) return;
      latest.current.onClose();
    };
    const close = () => latest.current.onClose();
    document.addEventListener("keydown", key, true);
    document.addEventListener("pointerdown", outside, true);
    window.addEventListener("scroll", outside, true);
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("keydown", key, true);
      document.removeEventListener("pointerdown", outside, true);
      window.removeEventListener("scroll", outside, true);
      window.removeEventListener("resize", close);
    };
  }, [button]);

  function onKey(e: KeyboardEvent) {
    const take = () => {
      e.preventDefault();
      e.stopPropagation();
    };
    if (e.key === "Escape") {
      take();
      onClose();
      return;
    }
    if (e.key === "Tab") {
      if (keepFocus) {
        onClose();
        return;
      }
      const stops = [
        ...(element.current?.querySelectorAll<HTMLElement>('button:not([tabindex="-1"])') ?? []),
      ];
      const now = stops.indexOf(document.activeElement as HTMLElement);
      take();
      stops[(now + (e.shiftKey ? -1 : 1) + stops.length) % stops.length]?.focus();
      return;
    }
    if (!keepFocus && !document.activeElement?.matches(".cal-cell")) return;
    const moves: Record<string, () => string> = {
      ArrowLeft: () => view.across(at, -1),
      ArrowRight: () => view.across(at, 1),
      ArrowUp: () => view.down(at, -1),
      ArrowDown: () => view.down(at, 1),
      PageUp: () => view.page(at, -1),
      PageDown: () => view.page(at, 1),
      ...(viewName === "days" && {
        Home: () => addDays(at, -weekday(at)),
        End: () => addDays(at, 6 - weekday(at)),
      }),
    };
    const move = moves[e.key];
    if (move && !e.altKey) {
      take();
      setAt(move());
      setHasMoved(true);
    } else if (e.key === "Enter" && (hasMoved || !keepFocus)) {
      take();
      pick(at);
    }
  }

  const turn = (n: number, label: string) => (
    <button
      type="button"
      className="icon-btn"
      aria-label={`${label} ${view.unit}`}
      onClick={() => setAt(view.page(at, n))}
    >
      <Icon name={n < 0 ? "chevronLeft" : "chevronRight"} size={16} />
    </button>
  );
  const has = (cell: Cell, date: string) => date !== "" && date >= cell.from && date <= cell.to;

  return createPortal(
    <div
      ref={element}
      className="menu date-pop"
      role="dialog"
      aria-label="Choose a date"
      onMouseDown={keepFocus ? (e) => e.preventDefault() : undefined}
    >
      <div className="cal-head">
        <button
          type="button"
          className="cal-title"
          aria-live="polite"
          disabled={!view.up}
          title={view.up && `Choose a ${view.unit}`}
          onClick={() => view.up && setViewName(view.up)}
        >
          {view.title(at)}
          {view.up && <Icon name="chevronDown" size={14} />}
        </button>
        {turn(-1, "Previous")}
        {turn(1, "Next")}
      </div>
      <div className={`cal-grid is-${viewName}`}>
        {viewName === "days" &&
          WEEKDAYS.map((day) => (
            <abbr key={day} className="cal-weekday" title={day}>
              {day.slice(0, 2)}
            </abbr>
          ))}
        {view.cells(at).map((cell) => (
          <button
            key={cell.from}
            type="button"
            className={[
              "cal-cell",
              cell.isOut && "is-out",
              has(cell, today) && "is-now",
              has(cell, value) && "is-on",
              keepFocus && hasMoved && cell.date === at && "is-at",
            ]
              .filter(Boolean)
              .join(" ")}
            tabIndex={cell.date === at ? 0 : -1}
            aria-label={cell.name}
            aria-pressed={has(cell, value)}
            aria-current={has(cell, today) ? "date" : undefined}
            onClick={() => pick(cell.date)}
          >
            {cell.label}
          </button>
        ))}
      </div>
      <div className="cal-foot">
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => onChoose(today)}>
          Today
        </button>
      </div>
    </div>,
    document.body,
  );
}
