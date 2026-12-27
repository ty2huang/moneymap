import { type Currency, money } from "@moneymap/client/lib/money";
import { percent } from "@moneymap/client/lib/percent";
import { colors } from "./theme";

export const changeColor = (cents: number) =>
  !cents ? colors.text3 : cents > 0 ? colors.success : colors.down;

// With how much that is of what it changed from, if that's known.
export function changeText(cents: number, currency: Currency, of?: number | null): string {
  if (!cents) return "No change";
  const amount = money(cents, currency, { signed: true });
  return of ? `${amount} (${percent(Math.abs(cents / of))})` : amount;
}
