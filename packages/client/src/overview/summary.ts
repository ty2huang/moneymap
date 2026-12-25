import { groupOf, isOwed } from "../data/accounts";
import type { Records } from "../data/model";
import type { Balances, NetWorth, Totals } from "../data/reports";
import { type Currency, money } from "../lib/money";

export function greeting(hour = new Date().getHours()) {
  if (hour < 12) return "Good morning";
  return hour < 18 ? "Good afternoon" : "Good evening";
}

const counted = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function countsOf({ account, asset }: Pick<Records, "account" | "asset">) {
  const accounts = [...account.values()].filter((a) => !a.disabledOn);
  const owed = accounts.filter((a) => isOwed(groupOf(a))).length;
  const assets = [...asset.values()].filter((a) => !a.soldOn).length;
  return {
    owned: `${counted(accounts.length - owed, "account", "accounts")} · ${counted(assets, "asset", "assets")}`,
    owed: counted(owed, "card or loan", "cards & loans"),
  };
}

// Without an exchange rate for every account, net worth leaves out the ones without. Undefined until the server has
// worked them out.
export const totalsNow = (
  balances: Balances | undefined,
  netWorth: NetWorth | undefined,
): { totals: Totals | undefined; leftOut: readonly Currency[] } => ({
  totals: balances && (balances.totals ?? netWorth?.points.at(-1)?.totals),
  leftOut: balances && !balances.totals ? (netWorth?.leftOut ?? []) : [],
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
