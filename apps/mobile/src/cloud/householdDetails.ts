import { kept } from "@moneymap/client/cloud/calls";
import {
  type HouseholdChange,
  householdKey,
  isNoLongerIn,
  lookAgainIn,
  startUpdating,
  UPDATE_PROBLEMS,
  updatedText,
  whyNotSaved,
} from "@moneymap/client/cloud/household";
import { type HouseholdDetails, withPeople } from "@moneymap/client/cloud/members";
import { useMutation, useMutationState, useQuery } from "@tanstack/react-query";
import { queries } from "../device/queries";
import { toast } from "../ui/toast";
import { households } from "./api";
import { untilClosed } from "./chosenHousehold";
import { untilSignedOut } from "./session";
import { lookAtMe } from "./useDevices";

interface Change extends HouseholdChange {
  // What it has changed, if that's only shown once it's saved.
  after?: HouseholdChange["expect"];
  // Said once it's saved.
  done?: string;
}

export function useHouseholdDetails(householdId: string, { isWatched = false } = {}) {
  const queryKey = householdKey(householdId);
  const expected = useMutationState({
    filters: { mutationKey: queryKey, status: "pending" },
    select: ({ state }) => (state.variables as Change).expect,
  });
  const query = useQuery({
    queryKey,
    async queryFn({ signal }): Promise<HouseholdDetails> {
      try {
        const before = queries.getQueryData<HouseholdDetails>(queryKey);
        const now = withPeople(await households.getHousehold({ householdId }, { signal }));
        const updated = before && updatedText(before, now);
        if (updated) toast(updated);
        return now;
      } catch (error) {
        if (isNoLongerIn(error)) void lookAtMe();
        throw error;
      }
    },
    ...kept,
    refetchInterval: ({ state }) => lookAgainIn(state.data, isWatched),
  });
  // Shown on top rather than put in the cache, so that a change that fails leaves nothing behind.
  const data =
    query.data &&
    expected.reduce((now, expect) => (expect ? withPeople(expect(now)) : now), query.data);
  return { data, failureCount: query.failureCount, fetchStatus: query.fetchStatus };
}

export function useHouseholdChange(householdId: string) {
  const queryKey = householdKey(householdId);
  const { mutate, isPending } = useMutation({
    mutationKey: queryKey,
    // One at a time, because the last of two changes to a role has to win.
    scope: { id: queryKey.join(" ") },
    mutationFn: ({ save }: Change) => save(),
    onMutate: () => ({ isSignedIn: untilSignedOut(), canTell: untilClosed() }),
    async onSuccess(_, { expect, after = expect, done }, { isSignedIn, canTell }) {
      if (!isSignedIn()) return;
      if (done && canTell()) toast(done);
      if (!after) return;
      // An answer from before it was saved would undo this.
      await queries.cancelQueries({ queryKey });
      queries.setQueryData<HouseholdDetails>(queryKey, (now) => now && withPeople(after(now)));
    },
    onError: (error, { problems }, during) =>
      during?.isSignedIn() && toast(whyNotSaved(error, problems), "bad"),
    onSettled(_, _error, _change, during) {
      if (!during?.isSignedIn()) return;
      // Not returned, because it would stay busy for as long as the cloud can't be reached.
      void lookAtMe();
      void queries.invalidateQueries({ queryKey });
    },
  });
  return { change: mutate, isSaving: isPending };
}

export function useServerUpdate(householdId: string) {
  const { change } = useHouseholdChange(householdId);
  return () =>
    change({
      save: () => households.updateServer({ householdId }),
      expect: startUpdating,
      problems: UPDATE_PROBLEMS,
    });
}
