import type { HouseholdClient, HouseholdState } from "@moneymap/client/data/client";
import type { SheetName } from "@moneymap/client/data/history";
import type { Edit, HouseholdSettings, Member } from "@moneymap/client/data/model";
import { refusedText } from "@moneymap/client/data/refusals";
import { householdClock, todayISO } from "@moneymap/client/lib/dates";
import type { Currency } from "@moneymap/client/lib/money";
import { dayStore } from "@moneymap/client/lib/today";
import { createContext, useContext } from "react";
import { useStore } from "zustand";
import { announce, toast } from "../ui/toast";
import { leftText } from "./undoText";

export interface Household {
  client: HouseholdClient;
  me: Member;
  people: Member[];
  // Both missing in local mode.
  id?: string;
  name?: string;
}

export const HouseholdContext = createContext<Household | null>(null);

export function useHousehold(): Household {
  const household = useContext(HouseholdContext);
  if (!household) throw new Error("There's no household open here");
  return household;
}

export const useHouseholdState = <T>(select: (state: HouseholdState) => T): T =>
  useStore(useHousehold().client.store, select);

export const useSettings = (): HouseholdSettings | undefined =>
  useHouseholdState((s) => s.records.householdSettings.values().next().value);

export const useHomeCurrency = (): Currency => useSettings()?.currency ?? "CAD";

const day = dayStore((look) => {
  document.addEventListener("visibilitychange", look);
  return () => document.removeEventListener("visibilitychange", look);
});

// Shows the page again once it's another day.
export function useToday(): string {
  useStore(day, (s) => s.today);
  // Not the store's, because that can be from before anything watched it.
  return todayISO();
}

// Shows the page again if the household moves to another time zone, or if its zone gets other rules.
export const useHouseholdClock = () => useStore(householdClock);

// The edits show before this resolves. If the server refuses any, they're taken back with a
// message.
export async function saveEdits(
  client: HouseholdClient,
  edits: Edit[],
  options?: { allOrNothing?: boolean },
): Promise<boolean> {
  if (!edits.length) return true;
  const { refused } = await client.save(edits, options);
  if (!refused.length) return true;
  toast(refusedText(refused), "error");
  return false;
}

export async function takeStep(
  { client, me, people }: Household,
  sheet: SheetName,
  isRedo: boolean,
) {
  const verb = isRedo ? "redo" : "undo";
  const done = isRedo ? "Redone" : "Undone";
  if (client.store.getState().status !== "live") {
    toast(`You can ${verb} once you’re connected to your home server again.`, "info");
    return;
  }
  const result = await (isRedo ? client.redo(sheet) : client.undo(sheet));
  if (!result) announce(`Nothing to ${verb}`);
  else if (!result.left.length) announce(done);
  else {
    const nameOf = (id: string | undefined) =>
      id === me.userId
        ? "you"
        : (people.find((p) => p.userId === id)?.name.split(" ")[0] ?? "someone");
    const start = result.done ? `${done}, except` : `Couldn’t ${verb}`;
    toast(`${start} ${leftText(result.left, nameOf)}`, "info");
  }
}
