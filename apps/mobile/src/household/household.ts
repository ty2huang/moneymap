import type { HouseholdClient, HouseholdState, RefusedEdit } from "@moneymap/client/data/client";
import type { Edit, HouseholdSettings, Member } from "@moneymap/client/data/model";
import { refusedText } from "@moneymap/client/data/refusals";
import { reportQuery } from "@moneymap/client/data/reportQuery";
import { fetchBalances } from "@moneymap/client/data/reports";
import type { Currency } from "@moneymap/client/lib/money";
import type { Household as HouseholdMessage, User } from "@moneymap/contract/cloud";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { createContext, use } from "react";
import { useStore } from "zustand";
import type { TransactionBook } from "../transactions/book";
import type { ListView } from "../transactions/view";
import { toast } from "../ui/toast";

export interface Household {
  id: string;
  name: string;
  client: HouseholdClient;
  user: User;
  me: Member;
  people: Member[];
  // The person's other households.
  others: readonly HouseholdMessage[];
  book: TransactionBook;
  // How the list of transactions is searched and filtered.
  view: ListView;
}

export const HouseholdContext = createContext<Household | null>(null);

export function useHousehold(): Household {
  const household = use(HouseholdContext);
  if (!household) throw new Error("There's no household open here");
  return household;
}

export const useHouseholdState = <T>(select: (state: HouseholdState) => T): T =>
  useStore(useHousehold().client.store, select);

export const useCanEdit = () => useHouseholdState((s) => s.role !== "viewer");

const settingsIn = (s: HouseholdState): HouseholdSettings | undefined =>
  s.records.householdSettings.values().next().value;
export const useSettings = () => useHouseholdState(settingsIn);
export const useHomeCurrency = (): Currency => useSettings()?.currency ?? "CAD";

// Undefined until the server first answers. After that it stays up to date by itself.
export function useReport<T>(
  key: readonly (string | number)[],
  fetchReport: (client: HouseholdClient) => Promise<T>,
): T | undefined {
  const { client } = useHousehold();
  const reportsVersion = useHouseholdState((s) => s.reportsVersion);
  const status = useHouseholdState((s) => s.status);
  return useQuery({
    ...reportQuery(client, { reportsVersion, status }, key, fetchReport),
    placeholderData: keepPreviousData,
  }).data;
}

export const useBalances = () => useReport(["balances"], fetchBalances);

export const tellRefused = (refused: RefusedEdit[]) => toast(refusedText(refused), "bad");

// The edits show before this resolves. If the server refuses any, they're taken back with a message.
export async function saveEdits(client: HouseholdClient, edits: Edit[]): Promise<boolean> {
  if (!edits.length) return true;
  const { refused } = await client.save(edits);
  if (refused.length) tellRefused(refused);
  return !refused.length;
}

// For actions that close the household, so that nobody thinks their latest edits are saved while they're still only on this phone.
export function onceSaved(client: HouseholdClient, what: string, action: () => void) {
  if (client.store.getState().unsaved) {
    toast(`You can ${what} once your changes are saved.`, "info");
  } else action();
}
