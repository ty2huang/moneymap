import type { HouseholdClient, HouseholdState, RefusedEdit } from "@moneymap/client/data/client";
import type { Edit, HouseholdSettings, Member } from "@moneymap/client/data/model";
import { refusedText } from "@moneymap/client/data/refusals";
import { reportQuery } from "@moneymap/client/data/reportQuery";
import { fetchBalances } from "@moneymap/client/data/reports";
import { msUntilTomorrow, todayISO } from "@moneymap/client/lib/dates";
import type { Currency } from "@moneymap/client/lib/money";
import { whileUsed } from "@moneymap/client/lib/whileUsed";
import type { Household as HouseholdMessage, User } from "@moneymap/contract/cloud";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { createContext, use } from "react";
import { AppState } from "react-native";
import { useStore } from "zustand";
import { createStore } from "zustand/vanilla";
import type { UnsavedProblem } from "../device/unsaved";
import type { TransactionBook } from "../transactions/book";
import type { ListView } from "../transactions/view";
import { toast } from "../ui/toast";

export interface Household {
  id: string;
  name: string;
  client: HouseholdClient;
  // Asks first if it has unsaved changes.
  signOut: () => void;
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

const dayStore = createStore(() => ({ today: todayISO() }));
const day = whileUsed(dayStore, () => {
  let timer: ReturnType<typeof setTimeout>;
  // Phones hold timers back while the app isn't on screen.
  const look = () => {
    clearTimeout(timer);
    timer = setTimeout(look, msUntilTomorrow());
    dayStore.setState({ today: todayISO() });
  };
  look();
  const inFront = AppState.addEventListener("change", look);
  return () => {
    clearTimeout(timer);
    inFront.remove();
  };
});

// Shows the page again once it's another day.
export function useToday(): string {
  useStore(day, (s) => s.today);
  // Not the store's, because that doesn't know when the household's time zone changes.
  return todayISO();
}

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

const UNSAVED_PROBLEMS: Record<UnsavedProblem, string> = {
  "not-kept": "This phone couldn’t keep your changes. Leave MoneyMap open until they’re saved.",
  unreadable: "Some changes from before can’t be read right now. Close MoneyMap and open it again.",
  lost: "Some changes from before were damaged and couldn’t be saved. Check your latest ones.",
};

export function tellUnsaved(problem: UnsavedProblem) {
  // Not at once, because the household is opened while React renders.
  setTimeout(() => toast(UNSAVED_PROBLEMS[problem], "bad"));
}

// The edits show before this resolves. If the server refuses any, they're taken back with a message.
export async function saveEdits(client: HouseholdClient, edits: Edit[]): Promise<boolean> {
  if (!edits.length) return true;
  const { refused } = await client.save(edits);
  if (refused.length) tellRefused(refused);
  return !refused.length;
}

// Nobody should think that their latest edits are saved while they're still only on this phone.
export function onceSaved(client: HouseholdClient, action: () => void) {
  if (client.store.getState().unsaved) {
    toast("You can switch once your changes are saved.", "info");
  } else action();
}
