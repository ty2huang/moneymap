import { createStore } from "zustand/vanilla";
import type { HouseholdClient } from "../data/client";
import { fetchOwnSecurities, type Security, searchSecurities } from "../data/securities";
import type { Currency } from "../lib/money";
import { whileUsed } from "../lib/whileUsed";
import { readStock, type Stock, stockKey, type TradeRow } from "./rows";

const CBOE_CANADA = "CBOE CANADA";
const IN_CANADA = ["TSX", "TSXV", "CSE", CBOE_CANADA];
export const isAtHome = ({ exchange }: Stock, currency: Currency) =>
  IN_CANADA.includes(exchange) === (currency === "CAD");

const SYMBOL = /^[A-Z0-9][A-Z0-9./-]{0,19}$/;

export type TradedStock = Stock & Pick<TradeRow, "currency" | "date">;

const isSameList = (a: readonly Security[], b: readonly Security[]) =>
  a.length === b.length &&
  a.every((x, i) => stockKey(x) === stockKey(b[i] ?? x) && x.name === b[i]?.name);

// The stocks and funds that this page knows: the household's own, and those that searches found.
export class SecurityList {
  readonly #client: HouseholdClient;
  readonly #names = createStore<ReadonlyMap<string, string>>(() => new Map());
  // By stockKey.
  readonly names = whileUsed(this.#names, () => this.#follow());
  #own: readonly Security[] = [];
  readonly #found = new Map<string, Security>();
  // The symbols that were searched for by themselves, so that every listing of theirs is in #found.
  readonly #lookedUp = new Set<string>();
  // The latest search for what someone is typing.
  #typed: Promise<unknown> = Promise.resolve();

  constructor(client: HouseholdClient) {
    this.#client = client;
  }

  #follow() {
    let version: number | null = null;
    const refresh = () => {
      const { status, reportsVersion } = this.#client.store.getState();
      if (status !== "live" || reportsVersion === version) return;
      version = reportsVersion;
      void this.#load();
    };
    refresh();
    return this.#client.store.subscribe(refresh);
  }

  async #load() {
    let own: Security[];
    try {
      own = await fetchOwnSecurities(this.#client);
    } catch {
      // The names that are there stay, and the next change asks again.
      return;
    }
    if (isSameList(own, this.#own)) return;
    this.#own = own;
    this.#names.setState(new Map(own.map((x) => [stockKey(x), x.name])), true);
  }

  // For what someone is typing. It ends the search before it, because the home server only runs one for each app.
  search(text: string): Promise<Security[]> {
    const searching = this.#ask(text);
    this.#typed = searching.catch(() => undefined);
    return searching;
  }

  async #ask(text: string): Promise<Security[]> {
    const list = await searchSecurities(this.#client, text);
    for (const x of list) this.#found.set(stockKey(x), x);
    const { symbol, exchange } = readStock(text);
    if (!exchange) this.#lookedUp.add(symbol);
    return list;
  }

  nameOf(stock: Stock): string {
    const key = stockKey(stock);
    return this.#names.getState().get(key) ?? this.#found.get(key)?.name ?? "";
  }

  // Reads a symbol, or the whole name of a stock that a search found. The exchange is empty if the text doesn't say which.
  // Null if it's neither.
  read(text: string, currency: Currency, traded: readonly Stock[]): Stock | null {
    const { symbol, exchange = "" } = readStock(text);
    const name = text.trim().toLowerCase();
    const named = [...this.#found.values()].filter((x) => x.name.toLowerCase() === name);
    const best = named.find((x) => isAtHome(x, currency)) ?? named[0];
    if (best && best.symbol !== symbol) {
      const isOnOne = named.filter((x) => x.symbol === best.symbol).length === 1;
      return { symbol: best.symbol, exchange: isOnOne ? best.exchange : "" };
    }
    // The home server takes any text, so there can be older trades with others.
    const isSymbol = SYMBOL.test(symbol) || traded.some((x) => x.symbol === symbol);
    return isSymbol ? { symbol, exchange } : null;
  }

  // The exchange that a symbol is on when nobody says. T is Telus in a CAD account and AT&T in a USD one. Empty if it isn't
  // clear, because another company's price would be worse than none.
  exchangeFor(symbol: string, currency: Currency, traded: readonly TradedStock[]): string {
    let last: TradedStock | undefined;
    for (const x of traded) {
      const isSame = x.symbol === symbol && x.currency === currency && x.exchange;
      if (isSame && (!last || x.date > last.date)) last = x;
    }
    if (last) return last.exchange;
    if (!this.#lookedUp.has(symbol)) return "";
    const listings = [...this.#found.values()].filter((x) => x.symbol === symbol);
    const atHome = listings.filter((x) => isAtHome(x, currency));
    const main = atHome.find((x) => x.exchange !== CBOE_CANADA);
    if (main) return main.exchange;
    // Cboe Canada has Canadian depositary receipts with the symbols of US companies, at a fraction of their price. In a CAD
    // account it can be either.
    return (atHome.length === listings.length && atHome[0]?.exchange) || "";
  }

  // False if it couldn't be looked up. What someone types goes first.
  async lookUp(symbol: string): Promise<boolean> {
    while (true) {
      const typed = this.#typed;
      await typed;
      if (typed !== this.#typed) continue;
      try {
        await this.#ask(symbol);
        return true;
      } catch {
        if (typed === this.#typed) return false;
      }
    }
  }
}
