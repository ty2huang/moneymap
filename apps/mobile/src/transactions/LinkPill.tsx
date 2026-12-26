import { money } from "@moneymap/client/lib/money";
import { linkStateOf, type TransactionRow } from "@moneymap/client/transactions/rows";
import { Pill, type Tone } from "../ui/Pill";

function pillOf(row: TransactionRow): { parts: string[]; tone: Tone } | null {
  const state = linkStateOf(row);
  const amount = (cents: number) => money(cents, row.currency);
  switch (state?.is) {
    case "owed":
      return {
        parts: [amount(state.owed), state.isPartlyPaid ? "still owed" : "owed back"],
        tone: "warning",
      };
    case "paidBack":
      return { parts: ["Paid back"], tone: "good" };
    case "paysBack":
      return { parts: ["Pays back", amount(state.amount)], tone: "accent" };
    default:
      return null;
  }
}

// Says what's owed back or paid back, if anything.
export function LinkPill({ row, isLarge = false }: { row: TransactionRow; isLarge?: boolean }) {
  const pill = pillOf(row);
  return pill && <Pill {...pill} isLarge={isLarge} />;
}
