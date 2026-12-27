import type { Balances, NetWorth, Totals } from "../data/reports";
import { type Currency, money } from "../lib/money";

export function greeting(hour = new Date().getHours()) {
  if (hour < 12) return "Good morning";
  return hour < 18 ? "Good afternoon" : "Good evening";
}

// Undefined until the server has worked them out. From the same report as the trend if possible, because the balances can
// be from before or after an edit that it has.
export const totalsNow = (
  netWorth: NetWorth | undefined,
  balances: Balances | undefined,
): { totals: Totals | undefined; leftOut: readonly Currency[] } => ({
  totals: netWorth?.points.at(-1)?.totals ?? balances?.totals ?? undefined,
  // Net worth also names those that are only missing in earlier months. Balances have no totals if any is missing today.
  leftOut: balances?.totals === null ? (netWorth?.leftOut ?? []) : [],
});

export const wholeText = (cents: number | undefined, home: Currency) =>
  cents === undefined ? "…" : money(cents, home, { whole: true });

// How much of the total something is, such as "19%".
export function shareText(value: number, total: number): string {
  if (total <= 0) return "—";
  const share = value / total;
  if (share > 0 && share < 0.005) return "<1%";
  // Multiplied first, because 0.575 × 100 is a little under 57.5.
  const whole = Math.round((Math.abs(value) * 100) / total);
  return `${share < 0 && whole ? "-" : ""}${whole}%`;
}
