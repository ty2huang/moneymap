import type { HouseholdClient, HouseholdState, RefusedEdit } from "@moneymap/client/data/client";
import { canEditRecords } from "@moneymap/client/data/client";
import type { Edit, HouseholdSettings, Member } from "@moneymap/client/data/model";
import { refusedText } from "@moneymap/client/data/refusals";
import { reportQuery } from "@moneymap/client/data/reportQuery";
import { fetchBalances } from "@moneymap/client/data/reports";
import { lookupsOf } from "@moneymap/client/investments/lookups";
import { householdClock, todayISO } from "@moneymap/client/lib/dates";
import type { Currency } from "@moneymap/client/lib/money";
import { dayStore } from "@moneymap/client/lib/today";
import type { Household as HouseholdMessage, User } from "@moneymap/contract/cloud";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { createContext, use } from "react";
import { AppState } from "react-native";
import { useStore } from "zustand";
import type { UnsavedProblem } from "../device/unsaved";
import { toast } from "../ui/toast";
import type { Books, Views } from "./books";

export interface Household {
  id: string;
  name: string;
  client: HouseholdClient;
  // These ask first if there are unsaved changes.
  signOut: () => void;
  switchTo: (id: string) => void;
  user: User;
  me: Member;
  people: Member[];
  // What the computer with its records is called.
  computer: string;
  // The person's other households.
  others: readonly HouseholdMessage[];
  books: Books;
  views: Views;
}

export const HouseholdContext = createContext<Household | null>(null);

export function useHousehold(): Household {
  const household = use(HouseholdContext);
  if (!household) throw new Error("There's no household open here");
  return household;
}

export const useHouseholdState = <T>(select: (state: HouseholdState) => T): T =>
  useStore(useHousehold().client.store, select);

export const useTransactions = () => useHouseholdState(useHousehold().books.transactions);
export const useTransfers = () => useHouseholdState(useHousehold().books.transfers);
export function useTrades() {
  const { client, books } = useHousehold();
  const names = useStore(lookupsOf(client).securities.names);
  return useHouseholdState((s) => books.trades(s, names));
}

export const useCanEdit = () => useHouseholdState(canEditRecords);

// Keep a draft mounted through a disconnect. FormPage disables saving until the server is back.
export const useHasEditAccess = () => useHouseholdState((s) => s.role !== "viewer");

const settingsIn = (s: HouseholdState): HouseholdSettings | undefined =>
  s.records.householdSettings.values().next().value;
export const useSettings = () => useHouseholdState(settingsIn);
export const useHomeCurrency = (): Currency => useSettings()?.currency ?? "CAD";

const day = dayStore((look) => {
  const inFront = AppState.addEventListener("change", look);
  return () => inFront.remove();
});

// Shows the page again once it's another day.
export function useToday(): string {
  useStore(day, (s) => s.today);
  // Not the store's, because that can be from before anything watched it.
  return todayISO();
}

// Shows the page again if the household moves to another time zone, or if its zone gets other rules.
export const useHouseholdClock = () => useStore(householdClock);

// Undefined until the server first answers. After that it stays up to date by itself.
export const useReport = <T>(...report: Parameters<typeof useAnswer<T>>): T | undefined =>
  useAnswer(...report).data;

// For when it matters that the server can't answer.
export function useAnswer<T>(
  key: readonly (string | number)[],
  fetchReport: (client: HouseholdClient) => Promise<T>,
): { data: T | undefined; isError: boolean } {
  const { client } = useHousehold();
  const reportsVersion = useHouseholdState((s) => s.reportsVersion);
  const status = useHouseholdState((s) => s.status);
  const { data, isError } = useQuery({
    ...reportQuery(client, { reportsVersion, status }, key, fetchReport),
    placeholderData: keepPreviousData,
  });
  return { data, isError };
}

export const useBalances = () => useReport(["balances"], fetchBalances);

export const tellRefused = (refused: RefusedEdit[]) => toast(refusedText(refused), "bad");

const UNSAVED_PROBLEMS: Record<UnsavedProblem, string> = {
  "not-removed": "This phone couldn’t remove the copy. Check available storage and try again.",
  "retry-blocked":
    "This phone couldn’t pause unsaved changes. Check available storage and keep MoneyMap open to reconnect.",
  "not-kept": "This phone couldn’t keep your changes. Leave MoneyMap open until they’re saved.",
  lost: "Some changes from before were damaged and couldn’t be saved. Check your latest ones.",
};

export function tellUnsaved(problem: UnsavedProblem) {
  // Not at once, because the household is opened while React renders.
  setTimeout(() => toast(UNSAVED_PROBLEMS[problem], "bad"));
}

// The edits show before this resolves. If the server refuses any, they're taken back with a message.
export async function saveEdits(
  client: HouseholdClient,
  edits: Edit[],
  options?: Parameters<HouseholdClient["save"]>[1],
): Promise<boolean> {
  if (!edits.length) return true;
  const { refused } = await client.save(edits, options);
  if (refused.length) tellRefused(refused);
  return !refused.length;
}
