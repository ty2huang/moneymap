import type { Records } from "../data/model";
import type { Security } from "../data/securities";
import { type Currency, centsText, parseMoney } from "../lib/money";
import { e8Text, parseE8 } from "../lib/shares";
import { numberError } from "../lib/typedNumber";
import { currencyOf } from "./lookups";
import { cashChange, NEW_ROW, type Stock, stockKey, type TradePatch, type TradeRow } from "./rows";
import type { SecurityList } from "./SecurityList";
import { inOrder, notASymbol, stocksIn } from "./stocks";

// What's typed in the form.
export interface TradeFields
  extends Pick<TradeRow, "side" | "symbol" | "exchange" | "date" | "accountId" | "description"> {
  // Rather than one that came with a suggestion, which another symbol takes away.
  isExchangeTyped: boolean;
  shares: string;
  price: string;
  fee: string;
}

export interface TradeProblem {
  field: "symbol" | "shares" | "price" | "fee" | "date" | "account";
  message: string;
}

export const blankTrade = (
  account: Records["account"],
  date: string,
  accountId: string,
): TradeRow => ({
  id: NEW_ROW,
  isNew: true,
  date,
  side: "buy",
  accountId,
  symbol: "",
  exchange: "",
  shares: null,
  price: null,
  fee: 0,
  description: "",
  currency: currencyOf(account, accountId),
  name: "",
  isUnclear: false,
});

export const fieldsOf = (row: TradeRow): TradeFields => ({
  side: row.side,
  symbol: row.symbol,
  exchange: row.exchange,
  isExchangeTyped: false,
  shares: row.shares === null ? "" : e8Text(row.shares),
  price: row.price === null ? "" : e8Text(row.price, 2),
  fee: row.fee ? centsText(row.fee) : "",
  date: row.date,
  accountId: row.accountId,
  description: row.description,
});

export const withSymbol = (fields: TradeFields, symbol: string): Partial<TradeFields> => ({
  symbol,
  ...(!fields.isExchangeTyped && { exchange: "" }),
});
export const withStock = (fields: TradeFields, chosen: Stock): Partial<TradeFields> =>
  chosen.exchange
    ? { symbol: chosen.symbol, exchange: chosen.exchange, isExchangeTyped: false }
    : withSymbol(fields, chosen.symbol);
export const withExchangeTyped = (exchange: string): Partial<TradeFields> => ({
  exchange,
  isExchangeTyped: exchange !== "",
});

export interface StockContext {
  // The trade as it was when the form opened.
  row: TradeRow;
  rows: readonly TradeRow[];
  securities: SecurityList;
  // Of the chosen account.
  currency: Currency;
}

// An exchange that's typed in the symbol field counts before one in its own field.
export function readStockFields(
  fields: Pick<TradeFields, "symbol" | "exchange">,
  { row, rows, securities, currency }: StockContext,
): Stock | null {
  const exchange = fields.exchange.trim().toUpperCase();
  if (row.symbol && fields.symbol === row.symbol) return { symbol: row.symbol, exchange };
  const stock = securities.read(fields.symbol, currency, stocksIn(rows));
  return stock && { symbol: stock.symbol, exchange: stock.exchange || exchange };
}

// Splits what was typed as "TSX:TD" into its two fields.
export function tidyStock(fields: TradeFields, context: StockContext): Partial<TradeFields> {
  const stock = readStockFields(fields, context);
  if (!stock) return {};
  const isSame = stock.exchange === fields.exchange.trim().toUpperCase();
  return { ...stock, isExchangeTyped: fields.isExchangeTyped && isSame };
}

export interface StockGuess {
  // Of the company or fund. Empty if it's not known.
  name: string;
  // Where it's probably listed. Empty if it isn't clear.
  exchange: string;
  // Where it could be, if someone has to say.
  exchanges: string[];
}

export function guessStock(fields: TradeFields, context: StockContext): StockGuess {
  const { securities, currency, rows } = context;
  const stock = readStockFields(fields, context);
  if (!stock) return { name: "", exchange: "", exchanges: [] };
  const exchange = securities.exchangeFor(stock.symbol, currency, rows);
  return {
    name: securities.nameOf({ ...stock, exchange: stock.exchange || exchange }),
    exchange,
    exchanges:
      stock.exchange || exchange
        ? []
        : securities.listingsOf(stock.symbol).map((listing) => listing.exchange),
  };
}

// The household's own stocks come first, then what a search found.
export function suggestedStocks(
  symbol: string,
  found: readonly Security[],
  { rows, securities, currency }: Omit<StockContext, "row">,
): Map<string, Security> {
  const own = stocksIn(rows).map((x) => ({ ...x, name: securities.nameOf(x) }));
  return new Map([...own, ...inOrder(found, symbol, currency)].map((x) => [stockKey(x), x]));
}

const feeOf = ({ fee }: TradeFields) => (fee.trim() ? parseMoney(fee) : { cents: 0 });

// Null until there's enough to work it out.
export function totalOf(fields: TradeFields) {
  const fee = feeOf(fields);
  if (!fee) return null;
  return cashChange({
    side: fields.side,
    shares: parseE8(fields.shares)?.size ?? null,
    price: parseE8(fields.price)?.size ?? null,
    fee: Math.abs(fee.cents),
  });
}

export function readTrade(
  fields: TradeFields,
  context: StockContext,
): { patch: TradePatch } | { problem: TradeProblem } {
  const fail = (field: TradeProblem["field"], message: string) => ({
    problem: { field, message },
  });
  if (!fields.symbol.trim()) return fail("symbol", "Enter a symbol.");
  const stock = readStockFields(fields, context);
  if (!stock) return fail("symbol", notASymbol(fields.symbol.trim()));
  const shares = parseE8(fields.shares);
  if (!shares?.size) return fail("shares", numberError(fields.shares, "Enter how many shares."));
  const price = parseE8(fields.price);
  if (!price || price.isNegative) {
    return fail("price", numberError(fields.price, "Enter a price. Use 0 for a split."));
  }
  const fee = feeOf(fields);
  if (!fee) return fail("fee", numberError(fields.fee, "Enter an amount, or leave it empty."));
  if (!fields.date) return fail("date", "Choose a date.");
  return {
    patch: {
      side: fields.side,
      ...stock,
      shares: shares.size,
      price: price.size,
      fee: Math.abs(fee.cents),
      date: fields.date,
      accountId: fields.accountId,
      description: fields.description.trim(),
    },
  };
}
