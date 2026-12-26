import { groupOf } from "../data/accounts";
import { type Plan, planOf } from "../data/edits";
import { planForm } from "../data/formEdit";
import type { Records, Trade } from "../data/model";
import { uuidv7 } from "../lib/uuid";
import type { TradePatch, TradeRow } from "./rows";

export const MOST_SYMBOL = 20;

const inCapitals = (text: string) => text.trim().toUpperCase();

// The same rules as the server's, which has the last word. Checking here gives a reason right
// away, so change both together.
export function tradeError(t: Trade, { account, trade }: Records): string | null {
  const own = account.get(t.accountId);
  if (!own) return "Choose an account.";
  if (own.disabledOn && trade.get(t.id)?.accountId !== own.id) return `${own.name} is disabled.`;
  if (groupOf(own) !== "investment") return `${own.name} isn’t an investment account.`;
  if (t.symbol.length > MOST_SYMBOL) return "That symbol is too long.";
  if (t.exchange.length > MOST_SYMBOL) return "That exchange is too long.";
  return null;
}

export function planEdit(
  id: string | null,
  from: Omit<Trade, "id">,
  patch: TradePatch,
  records: Records,
): Plan {
  const before: Trade = {
    id: id ?? uuidv7(),
    date: from.date,
    side: from.side,
    accountId: from.accountId,
    symbol: from.symbol,
    exchange: from.exchange,
    shares: from.shares,
    price: from.price,
    fee: from.fee,
    description: from.description,
  };
  const next = { ...before, ...patch };
  next.symbol = inCapitals(next.symbol);
  next.exchange = inCapitals(next.exchange);
  const error = tradeError(next, records);
  return error ? { error } : planOf("trade", id === null, before, next);
}

export const planFormEdit = (opened: TradeRow, values: TradePatch, records: Records): Plan =>
  opened.isNew
    ? planEdit(null, opened, values, records)
    : planForm(
        {
          kind: "trade",
          noun: "trade",
          opened,
          values,
          alongWith: (changed) => ("symbol" in changed ? ["exchange"] : []),
          planEdit: (from, patch) => planEdit(opened.id, from, patch, records),
        },
        records,
      );
