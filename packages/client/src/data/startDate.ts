import { monthYearText } from "../lib/months";
import type { DatedPage, HouseholdSettings } from "./model";

// Where a page starts, or null for all dates.
export const startFor = (settings: HouseholdSettings | undefined, page: DatedPage) =>
  settings && !settings.startSkips.includes(page) ? settings.startFrom : null;

// In a sentence. `from` is a household's start date, such as "2025", "2025-06" or "last-12".
export function startText(from: string | null): string {
  if (!from) return "all dates";
  if (from === "this-year") return "this year";
  if (from === "last-12") return "the last 12 months";
  return from.length > 4 ? monthYearText(from) : from;
}
