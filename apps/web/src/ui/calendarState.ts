import { dateOn, dateParts, fmtDate, todayISO, toLocalDate } from "@moneymap/client/lib/dates";

const addDays = (date: string, n: number) => {
  const [y, m, d] = dateParts(date);
  return dateOn(y, m, d + n);
};
function addMonths(date: string, n: number) {
  const [y, m, d] = dateParts(date);
  const lastDay = dateParts(dateOn(y, m + n + 1, 0))[2];
  return dateOn(y, m + n, Math.min(d, lastDay));
}
const weekday = (date: string) => toLocalDate(date).getDay();

export interface Cell {
  date: string;
  from: string;
  to: string;
  label: string;
  name: string;
  isOut?: boolean;
}
interface View {
  title: (date: string) => string;
  cells: (date: string) => Cell[];
  across: (date: string, n: number) => string;
  down: (date: string, n: number) => string;
  page: (date: string, n: number) => string;
  unit: string;
  up?: ViewName;
  into?: ViewName;
}
export type ViewName = "days" | "months" | "years";

const YEARS = 12;
const firstYear = (date: string) => {
  const [y] = dateParts(date);
  return y - (y % YEARS);
};

export const VIEWS: Record<ViewName, View> = {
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

export interface CalendarState {
  view: ViewName;
  at: string;
  hasMoved: boolean;
  // The last day that can be picked. Empty if there's none.
  max: string;
}
export type CalendarStep = { state: CalendarState } | { chosen: string } | "closed";

const within = (date: string, max: string) => (max && date > max ? max : date);

export const openCalendar = (value: string, max = ""): CalendarState => ({
  view: "days",
  at: within(value || todayISO(), max),
  hasMoved: false,
  max,
});

export const turnPage = (state: CalendarState, n: number): CalendarState => ({
  ...state,
  at: within(VIEWS[state.view].page(state.at, n), state.max),
});

export function hasPage({ view, at, max }: CalendarState, n: number): boolean {
  const { cells, page } = VIEWS[view];
  return !max || cells(page(at, n)).some((cell) => !cell.isOut && cell.from <= max);
}

export function zoomOut(state: CalendarState): CalendarState {
  const { up } = VIEWS[state.view];
  return up ? { ...state, view: up } : state;
}

export function pickDate(state: CalendarState, date: string): CalendarStep {
  const { into } = VIEWS[state.view];
  return into ? { state: { ...state, view: into, at: within(date, state.max) } } : { chosen: date };
}

export function calendarKey(state: CalendarState, key: string): CalendarStep | null {
  const { at } = state;
  const view = VIEWS[state.view];
  if (key === "Escape") return "closed";
  if (key === "Enter") return state.hasMoved ? pickDate(state, at) : null;
  const moves: Record<string, () => string> = {
    ArrowLeft: () => view.across(at, -1),
    ArrowRight: () => view.across(at, 1),
    ArrowUp: () => view.down(at, -1),
    ArrowDown: () => view.down(at, 1),
    PageUp: () => view.page(at, -1),
    PageDown: () => view.page(at, 1),
    ...(state.view === "days" && {
      Home: () => addDays(at, -weekday(at)),
      End: () => addDays(at, 6 - weekday(at)),
    }),
  };
  const move = moves[key];
  return move ? { state: { ...state, at: within(move(), state.max), hasMoved: true } } : null;
}
