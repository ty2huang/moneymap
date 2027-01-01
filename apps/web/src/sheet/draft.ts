import { sameAccountName } from "@moneymap/client/data/accounts";
import { parseDate } from "@moneymap/client/lib/dates";
import { type CalendarState, openCalendar } from "../ui/calendarState";
import type { Column, Option, SheetRow } from "./types";

export interface Draft<P> {
  text: string;
  isTypedOver: boolean;
  isDirty: boolean;
  options: Option<P>[];
  // From the column's search. Until the next answer, those for the text before stay if they fit.
  found: Option<P>[];
  picked: number | null;
  error: string | null;
  calendar: CalendarState | null;
}

export function openDraft<R extends SheetRow, P>(
  column: Column<R, P>,
  row: R,
  typed: string | undefined,
): Draft<P> {
  return {
    text: typed ?? (column.editText ?? column.text)(row),
    isTypedOver: typed !== undefined,
    isDirty: typed !== undefined,
    options: column.options?.(row) ?? [],
    found: [],
    picked: null,
    error: null,
    calendar: null,
  };
}

export const typeText = <P>(draft: Draft<P>, text: string): Draft<P> => ({
  ...draft,
  text,
  isDirty: true,
  found: draft.found.filter(
    (option) => text.trim() && rank(option, text.trim().toLowerCase()) >= 0,
  ),
  picked: null,
  error: null,
  calendar: null,
});

export const draftDate = <R, P>(column: Column<R, P>, row: R, { text }: Draft<P>) =>
  parseDate(text) ?? column.text(row);

export const toggleCalendar = <R, P>(column: Column<R, P>, row: R, draft: Draft<P>): Draft<P> => ({
  ...draft,
  calendar: draft.calendar ? null : openCalendar(draftDate(column, row, draft)),
});

export const queryOf = <P>({ isDirty, text }: Draft<P>) =>
  isDirty ? text.trim().toLowerCase() : "";

function rank({ label, also }: Option<unknown>, q: string): number {
  const text = label.toLowerCase();
  if (text === q) return 0;
  if (text.startsWith(q)) return 1;
  if (text.split(/[\s&-]+/).some((word) => word.startsWith(q))) return 2;
  if (text.includes(q)) return 3;
  return also?.toLowerCase().includes(q) ? 4 : -1;
}
// After the column's own options, except for exactly what someone typed: T may be in the names of many others.
const rankFound = (option: Option<unknown>, q: string) => (rank(option, q) === 0 ? 0 : 5);

const MOST_SUGGESTIONS = 8;

export function listedOptions<R, P>(column: Column<R, P>, draft: Draft<P>): Option<P>[] {
  const q = queryOf(draft);
  const listed = q
    ? [
        ...draft.options.map((option) => ({
          option,
          rank: column.isAccount && sameAccountName(option.label, draft.text) ? 0 : rank(option, q),
        })),
        ...draft.found.map((option) => ({ option, rank: rankFound(option, q) })),
      ]
        .filter((x) => x.rank >= 0)
        .sort((a, b) => a.rank - b.rank)
        .map((x) => x.option)
    : draft.options.filter((x) => !x.isSearchOnly);
  return column.isFree ? listed.slice(0, MOST_SUGGESTIONS) : listed;
}

export function activeOption<R, P>(
  column: Column<R, P>,
  draft: Draft<P>,
  listed: Option<P>[],
): number {
  if (draft.picked !== null) return draft.picked;
  if (column.isFree || (column.isAccount && draft.isDirty)) return -1;
  if (queryOf(draft)) return listed.length ? 0 : -1;
  return draft.isDirty ? -1 : listed.findIndex((x) => x.isCurrent);
}

export function moveOption<R, P>(column: Column<R, P>, draft: Draft<P>, step: 1 | -1): Draft<P> {
  const listed = listedOptions(column, draft);
  const at = activeOption(column, draft, listed);
  const next = at < 0 && step < 0 ? listed.length - 1 : at + step;
  return { ...draft, picked: (next + listed.length) % listed.length, error: null };
}

export function readDraft<R extends SheetRow, P>(
  column: Column<R, P>,
  row: R,
  draft: Draft<P>,
  chosen?: Option<P>,
): { patch: P | null } | { error: string } {
  const alone = { signed: false, covered: [], given: [] };
  const choose = ({ label, patch }: Option<P>) =>
    patch ? { patch } : column.parse(label, row, alone);
  if (chosen) return choose(chosen);
  const text = draft.text.trim();
  const listed = listedOptions(column, draft);
  const active = listed[activeOption(column, draft, listed)];
  const isMatch = Boolean(text) && draft.isDirty && !column.isFree;
  if (active && (draft.picked !== null || isMatch)) return choose(active);
  if (!draft.isDirty) return { patch: null };
  if (text) return column.parse(text, row, alone);
  if (row.isNew) return { patch: null };
  const patch = column.clear(row, alone);
  return patch || !column.required ? { patch } : { error: column.required };
}
