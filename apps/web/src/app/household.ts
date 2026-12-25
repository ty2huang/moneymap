import type { HouseholdClient, HouseholdState } from "@moneymap/client/data/client";
import type { SheetName } from "@moneymap/client/data/history";
import type { DatedPage, Edit, HouseholdSettings, Member } from "@moneymap/client/data/model";
import { refusalText } from "@moneymap/client/data/refusals";
import type { Currency } from "@moneymap/client/lib/money";
import { createContext, useContext } from "react";
import { useStore } from "zustand";
import { announce, toast } from "../ui/toast";
import { leftText } from "./undoText";

export interface Household {
  client: HouseholdClient;
  me: Member;
  people: Member[];
  // Missing in local mode, where a household has no name.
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

// Where a page starts, or null for all dates.
export const startFor = (settings: HouseholdSettings | undefined, page: DatedPage) =>
  settings && !settings.startSkips.includes(page) ? settings.startFrom : null;

export const useHomeCurrency = (): Currency => useSettings()?.currency ?? "CAD";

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
  // With allOrNothing, the edits that nothing was wrong with are refused too, without an error.
  const [error] = refused.flatMap(({ errors }) => errors);
  const count = refused.length === 1 ? "A change" : `${refused.length} changes`;
  toast(`${count} couldn’t be saved. ${refusalText(error)}`, "error");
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
