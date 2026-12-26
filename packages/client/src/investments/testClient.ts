import { create } from "@bufbuild/protobuf";
import * as pb from "@moneymap/contract/home";
import { createStore } from "zustand/vanilla";
import type { HouseholdClient } from "../data/client";
import { noRecords, type Records, type Trade } from "../data/model";
import { account, byId } from "../data/testRecords";
import { E8 } from "../lib/shares";

export const trade: Trade = {
  id: "t",
  date: "2026-12-01",
  side: "buy",
  accountId: "tfsa",
  symbol: "MADEUP",
  exchange: "TSX",
  shares: 10 * E8,
  price: 5 * E8,
  fee: 100,
  description: "",
};
export const records: Records = {
  ...noRecords(),
  account: byId([
    account("tfsa", { type: "tfsa" }),
    account("old", { type: "rrsp", disabledOn: "2026-06-01" }),
    account("chequing"),
  ]),
  trade: byId([trade]),
};

export type Found = [exchange: string, symbol: string, name: string][];
// Fails for anything that isn't in found, like a server that Yahoo Finance doesn't answer.
export function clientThatFinds(found: Record<string, Found>): HouseholdClient {
  const store = createStore(() => ({ status: "live", reportsVersion: 1, role: "owner", records }));
  const client = {
    store,
    onLive: (listener: () => void) =>
      store.subscribe((now, before) => {
        if (now.status === "live" && before.status !== "live") listener();
      }),
    async ask(message: pb.ClientMessage["message"]): Promise<pb.ServerMessage["message"]> {
      const list = message.case === "searchSecurities" && found[message.value.query];
      if (!list) return { case: "error", value: create(pb.ErrorSchema) };
      const securities = list.map(([exchange, symbol, name]) => ({ exchange, symbol, name }));
      return {
        case: "securities",
        value: create(pb.SearchSecuritiesResponseSchema, { securities }),
      };
    },
  };
  return client as unknown as HouseholdClient;
}

export const LISTINGS: Record<string, Found> = {
  T: [
    ["NYSE", "T", "AT&T Inc."],
    ["TSX", "T", "TELUS Corporation"],
  ],
  AAPL: [
    ["NASDAQ", "AAPL", "Apple Inc."],
    ["TSX", "AAPL", "APPLE CDR (CAD HEDGED)"],
  ],
  MSFT: [["NASDAQ", "MSFT", "Microsoft Corporation"]],
  ETHC: [["CBOE CANADA", "ETHC", "A fund on Cboe Canada"]],
  microsoft: [["NASDAQ", "MSFT", "Microsoft Corporation"]],
  shopify: [
    ["NASDAQ", "SHOP", "Shopify Inc."],
    ["TSX", "SHOP", "Shopify Inc."],
  ],
};
