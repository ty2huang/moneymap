import type { HouseholdClient } from "../data/client";
import type { Edit } from "../data/model";
import type { SecurityList } from "./SecurityList";

const FIRST_RETRY_MS = 60_000;
const LONGEST_RETRY_MS = 30 * 60_000;

// Adds the exchange to trades that were entered without it. Only shares whose exchange is known get prices, and people
// often type or paste just the symbol. If it isn't clear which exchange it is, the trade stays as it was entered.
export class ExchangeFinder {
  readonly #client: HouseholdClient;
  readonly #securities: SecurityList;
  readonly #waiting = new Set<string>();
  #isRunning = false;
  #retryMs = FIRST_RETRY_MS;
  #cancelRetry: () => void = () => undefined;

  constructor(client: HouseholdClient, securities: SecurityList) {
    this.#client = client;
    this.#securities = securities;
  }

  find(ids: readonly string[]) {
    for (const id of ids) this.#waiting.add(id);
    void this.#run();
  }

  #lacking() {
    const { trade } = this.#client.store.getState().records;
    return [...this.#waiting]
      .flatMap((id) => trade.get(id) ?? [])
      .filter(({ symbol, exchange }) => symbol && !exchange);
  }

  async #run() {
    if (this.#isRunning) return;
    this.#isRunning = true;
    this.#cancelRetry();
    for (let [next] = this.#lacking(); next; [next] = this.#lacking()) {
      const { symbol } = next;
      if (!(await this.#securities.lookUp(symbol))) {
        this.#runLater();
        break;
      }
      this.#retryMs = FIRST_RETRY_MS;
      this.#add(symbol);
    }
    this.#isRunning = false;
  }

  #add(symbol: string) {
    const { account } = this.#client.store.getState().records;
    const edits: Edit[] = [];
    for (const trade of this.#lacking()) {
      if (trade.symbol !== symbol) continue;
      this.#waiting.delete(trade.id);
      const currency = account.get(trade.accountId)?.currency;
      const exchange = currency && this.#securities.exchangeFor(symbol, currency, []);
      if (!exchange) continue;
      const expected = { symbol, exchange: "" };
      edits.push({ op: "update", kind: "trade", id: trade.id, patch: { exchange }, expected });
    }
    // If it's refused, someone has changed the trade since, so there's nothing to say.
    void this.#client.save(edits, { partOf: "symbol" });
  }

  #runLater() {
    const { store } = this.#client;
    if (store.getState().status === "live") {
      const timer = setTimeout(() => void this.#run(), this.#retryMs);
      this.#cancelRetry = () => clearTimeout(timer);
      this.#retryMs = Math.min(this.#retryMs * 2, LONGEST_RETRY_MS);
    } else {
      this.#cancelRetry = store.subscribe(({ status }) => {
        if (status === "live") void this.#run();
      });
    }
  }
}
