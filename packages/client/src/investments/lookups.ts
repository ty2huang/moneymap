import type { HouseholdClient } from "../data/client";
import type { Records } from "../data/model";
import type { Currency } from "../lib/money";
import { ExchangeFinder } from "./ExchangeFinder";
import type { TradePatch, TradeRow } from "./rows";
import { SecurityList } from "./SecurityList";

export interface Lookups {
  securities: SecurityList;
  finder: ExchangeFinder;
}

// The home server runs one search at a time for each app, so everything in an app has to share these.
const lookups = new WeakMap<HouseholdClient, Lookups>();
export function lookupsOf(client: HouseholdClient): Lookups {
  const known = lookups.get(client);
  if (known) return known;
  const securities = new SecurityList(client);
  const added = { securities, finder: new ExchangeFinder(client, securities) };
  lookups.set(client, added);
  return added;
}

export const currencyOf = (account: Records["account"], accountId: string): Currency =>
  account.get(accountId)?.currency ?? "CAD";

// Adds the exchange of a symbol that was entered without one, if it's clear.
export function withExchange(
  row: TradeRow,
  patch: TradePatch,
  rows: readonly TradeRow[],
  account: Records["account"],
  securities: SecurityList,
): TradePatch {
  if (!patch.symbol || patch.exchange) return patch;
  const currency = currencyOf(account, patch.accountId ?? row.accountId);
  return { ...patch, exchange: securities.exchangeFor(patch.symbol, currency, rows) };
}
