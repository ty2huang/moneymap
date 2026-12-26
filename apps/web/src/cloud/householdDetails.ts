import { kept } from "@moneymap/client/cloud/calls";
import {
  type HouseholdChange,
  householdKey,
  isNoLongerIn,
  lookAgainIn,
  updatedText,
  whyNotSaved,
} from "@moneymap/client/cloud/household";
import { type HouseholdDetails, withPeople } from "@moneymap/client/cloud/members";
import { useMutation, useMutationState, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { toast } from "../ui/toast";
import { households } from "./api";

export function useHouseholdDetails(householdId: string, { isWatched = false } = {}) {
  const queries = useQueryClient();
  const expected = useMutationState({
    filters: { mutationKey: householdKey(householdId), status: "pending" },
    select: ({ state }) => (state.variables as Change).expect,
  });
  const { data: saved, failureCount } = useQuery({
    queryKey: householdKey(householdId),
    async queryFn({ signal }): Promise<HouseholdDetails> {
      try {
        const before = queries.getQueryData<HouseholdDetails>(householdKey(householdId));
        const now = withPeople(await households.getHousehold({ householdId }, { signal }));
        const updated = before && updatedText(before, now);
        if (updated) toast(updated);
        return now;
      } catch (error) {
        if (isNoLongerIn(error)) void queries.invalidateQueries({ queryKey: ["me"] });
        throw error;
      }
    },
    ...kept,
    refetchInterval: ({ state }) => lookAgainIn(state.data, isWatched),
  });
  // Shown on top rather than put in the cache, so that a change that fails leaves nothing behind.
  const data =
    saved && expected.reduce((now, expect) => (expect ? withPeople(expect(now)) : now), saved);
  return { data, failureCount };
}

interface Change extends HouseholdChange {
  // Said once it's saved.
  done?: ReactNode;
}

export function useHouseholdChange(householdId: string) {
  const queries = useQueryClient();
  const queryKey = householdKey(householdId);
  const lookAgain = () => {
    void queries.invalidateQueries({ queryKey: ["me"] });
    return queries.invalidateQueries({ queryKey });
  };
  const { mutate, isPending } = useMutation({
    mutationKey: queryKey,
    // One at a time, because the last of two changes to a role has to win.
    scope: { id: queryKey.join(" ") },
    mutationFn: ({ save }: Change) => save(),
    onSuccess(_, { done }) {
      if (done) toast(done);
      return lookAgain();
    },
    onError(error, { problems }) {
      toast(whyNotSaved(error, problems), "error");
      // Not returned, because it would stay busy for as long as the cloud can't be reached.
      void lookAgain();
    },
  });
  return { change: mutate, isSaving: isPending };
}
