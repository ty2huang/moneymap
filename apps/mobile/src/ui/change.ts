import { type Currency, money } from "@moneymap/client/lib/money";
import { percent } from "@moneymap/client/lib/percent";
import { colors } from "./theme";

// Less than half a dollar would show as $0.
const LEAST = 50;

export const changeColor = (cents: number) =>
  Math.abs(cents) < LEAST ? colors.text3 : cents > 0 ? colors.success : colors.down;

// With how much that is of what it changed from, if that's known.
export function changeText(cents: number, currency: Currency, of?: number | null): string {
  if (Math.abs(cents) < LEAST) return "No change";
  const amount = money(cents, currency, { whole: true, signed: true });
  return of ? `${amount} (${percent(Math.abs(cents / of))})` : amount;
}
