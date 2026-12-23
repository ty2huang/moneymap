import { create } from "@bufbuild/protobuf";
import * as pb from "@moneymap/contract/home";
import type { HouseholdClient } from "./client";
import { answerTo } from "./reports";

// A stock or fund where it's listed.
export interface Security {
  symbol: string;
  exchange: string;
  // Empty if it's not known.
  name: string;
}

async function ask(client: HouseholdClient, query: string): Promise<Security[]> {
  const value = create(pb.SearchSecuritiesRequestSchema, { query });
  const answer = await answerTo(client, { case: "searchSecurities", value }, "securities");
  return answer.securities.map(({ symbol, exchange, name }) => ({ symbol, exchange, name }));
}

// Those that the home server has looked up for the household's trades.
export const fetchOwnSecurities = (client: HouseholdClient) => ask(client, "");

// Fails if Yahoo Finance doesn't answer, on servers up to 0.2.0, for viewers, and if another search starts meanwhile.
export async function searchSecurities(client: HouseholdClient, text: string): Promise<Security[]> {
  const query = text.trim();
  return query ? ask(client, query) : [];
}
