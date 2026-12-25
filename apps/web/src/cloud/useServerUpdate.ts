import { Code } from "@connectrpc/connect";
import type { HouseholdDetails } from "@moneymap/client/cloud/members";
import { ServerState } from "@moneymap/contract/cloud";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { households } from "./api";
import { householdKey, useHouseholdChange } from "./householdDetails";

export function useServerUpdate(householdId: string) {
  const queries = useQueryClient();
  const { change } = useHouseholdChange(householdId);
  const look = useMutation({
    mutationFn: () => queries.refetchQueries({ queryKey: householdKey(householdId) }),
  });
  return {
    update: () =>
      change({
        save: () => households.updateServer({ householdId }),
        expect: startUpdating,
        problems: {
          [Code.FailedPrecondition]:
            "The server can’t update right now. Check that its computer is on and online.",
        },
      }),
    lookAgain: () => look.mutate(),
    isLooking: look.isPending,
  };
}

function startUpdating(now: HouseholdDetails): HouseholdDetails {
  const { household } = now;
  if (!household?.server) return now;
  const server = { ...household.server, state: ServerState.UPDATING, updateStep: 0 };
  return { ...now, household: { ...household, server } };
}
