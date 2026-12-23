import { createStore } from "zustand/vanilla";
import type { HouseholdClient } from "../data/client";
import { fetchOwnSecurities, type Security, searchSecurities } from "../data/securities";
import type { Currency } from "../lib/money";
import { whileUsed } from "../lib/whileUsed";
import { readStock, type Stock, stockKey } from "./rows";

const IN_CANADA = ["TSX", "TSXV", "CSE", "CBOE CANADA"];
export const isAtHome = ({ exchange }: Stock, currency: Currency) =>
  IN_CANADA.includes(exchange) === (currency === "CAD");

const SYMBOL = /^[A-Z0-9][A-Z0-9.-]{0,19}$/;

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

  async search(text: string): Promise<Security[]> {
    const list = await searchSecurities(this.#client, text);
    for (const x of list) this.#found.set(stockKey(x), x);
    return list;
  }

  nameOf(stock: Stock): string {
    const key = stockKey(stock);
    return this.#names.getState().get(key) ?? this.#found.get(key)?.name ?? "";
  }

  // Reads a symbol, with or without its exchange, or the whole name of a stock that a search found. Null if it's neither.
  read(text: string, currency: Currency, traded: readonly Stock[]): Stock | null {
    const { symbol, exchange } = readStock(text);
    const typed = text.trim().toLowerCase();
    const named = [...this.#found.values()].find((x) => x.name.toLowerCase() === typed);
    if (named && named.symbol !== symbol) return { symbol: named.symbol, exchange: named.exchange };
    if (!SYMBOL.test(symbol)) return null;
    return { symbol, exchange: exchange ?? this.exchangeFor(symbol, currency, traded) };
  }

  // The exchange that a symbol is on when nobody says. T is Telus in a CAD account and AT&T in a USD one. Empty if the
  // symbol isn't known.
  exchangeFor(symbol: string, currency: Currency, traded: readonly Stock[]): string {
    const known = [...traded, ...this.#found.values()].filter(
      (x) => x.symbol === symbol && x.exchange,
    );
    return (known.find((x) => isAtHome(x, currency)) ?? known[0])?.exchange ?? "";
  }

  // False if it couldn't be looked up.
  async lookUp(symbol: string): Promise<boolean> {
    // Someone typing in another cell ends this search, so it gets a second try.
    for (let tries = 0; tries < 2; tries++) {
      try {
        await this.search(symbol);
        return true;
      } catch {}
    }
    return false;
  }
}
