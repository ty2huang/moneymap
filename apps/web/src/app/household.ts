/* The open household, for any page: its records, who's using it, and saving. */
import { createContext, useContext } from "react";
import { useStore } from "zustand";
import type { HouseholdClient, HouseholdState } from "../data/client";
import type { Edit, Member } from "../data/model";
import { refusalText } from "../data/refusals";
import { toast } from "../ui/toast";

export interface Household {
  client: HouseholdClient;
  me: Member;
  people: Member[];
}

export const HouseholdContext = createContext<Household | null>(null);

export function useHousehold(): Household {
  const household = useContext(HouseholdContext);
  if (!household) throw new Error("There's no household open here");
  return household;
}

export const useHouseholdState = <T>(select: (state: HouseholdState) => T): T =>
  useStore(useHousehold().client.store, select);

/** Shows the edits at once and saves them. If the server refuses any, they go back to how they were, with a message. */
export async function saveEdits(
  client: HouseholdClient,
  edits: Edit[],
  options?: { allOrNothing?: boolean },
): Promise<boolean> {
  if (!edits.length) return true;
  const { refused } = await client.save(edits, options);
  const [first] = refused;
  if (!first) return true;
  const count = refused.length === 1 ? "A change" : `${refused.length} changes`;
  toast(`${count} couldn’t be saved. ${refusalText(first.errors[0])}`, "error");
  return false;
}
