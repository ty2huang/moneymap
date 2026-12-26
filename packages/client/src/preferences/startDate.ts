import type { DatedPage, HouseholdSettings, Records } from "../data/model";
import { todayISO } from "../lib/dates";
import { monthsOf, startMonthOf } from "../lib/months";
import type { IconName } from "../look/icons";

export const DATED_PAGES: { page: DatedPage; label: string; icon: IconName }[] = [
  { page: "transactions", label: "Transactions", icon: "list" },
  { page: "transfers", label: "Transfers", icon: "transfer" },
  { page: "investments", label: "Investments", icon: "trending" },
  { page: "incomeExpenses", label: "Income & expenses", icon: "bars" },
  { page: "netWorth", label: "Net worth", icon: "lineChart" },
];

export type StartKind = "all" | "this-year" | "last-12" | "year" | "month";

export const START_KINDS: Record<StartKind, string> = {
  all: "All dates",
  "this-year": "This year",
  "last-12": "Last 12 months",
  year: "A specific year",
  month: "A specific month",
};

export function kindOf(from: string | null): StartKind {
  if (!from) return "all";
  if (from === "this-year" || from === "last-12") return from;
  return from.length === 4 ? "year" : "month";
}

// Every month from the first record up to this one.
export function recordedMonths({ transaction, transfer, trade }: Records): string[] {
  const today = todayISO();
  const dates = [transaction, transfer, trade].flatMap((records) =>
    [...records.values()].map(({ date }) => date).filter((date) => date <= today),
  );
  return monthsOf(dates.length ? dates : [today]);
}

// The start date that choosing a kind begins with. Of years and months, it's as near as it can be to the one there is now.
export function startOf(
  kind: StartKind,
  startFrom: string | null,
  months: readonly string[],
): string | null {
  if (kind === "all") return null;
  if (kind !== "year" && kind !== "month") return kind;
  const start = startFrom ? startMonthOf(startFrom) : "";
  const month = months.find((m) => m >= start) ?? todayISO().slice(0, 7);
  return kind === "year" ? month.slice(0, 4) : month;
}

// The latest first. What's chosen is there even if its records have gone since.
const latestFirst = (list: readonly string[], startFrom: string | null) =>
  [...new Set([...list, ...(startFrom ? [startFrom] : [])])].sort().reverse();

export const startYears = (months: readonly string[], startFrom: string | null): string[] =>
  latestFirst(
    months.map((month) => month.slice(0, 4)),
    // "this-year" and "last-12" are for no year in particular.
    /^\d{4}/.exec(startFrom ?? "")?.[0] ?? null,
  );
export const startMonthsIn = (
  year: string,
  months: readonly string[],
  startFrom: string | null,
): string[] => latestFirst(months, startFrom).filter((month) => month.startsWith(`${year}-`));

export const skipsWith = (
  { startSkips }: HouseholdSettings,
  page: DatedPage,
  isApplied: boolean,
): DatedPage[] =>
  isApplied ? startSkips.filter((x) => x !== page) : [...new Set([...startSkips, page])];
