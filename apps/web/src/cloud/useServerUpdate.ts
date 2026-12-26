import { householdKey, startUpdating, UPDATE_PROBLEMS } from "@moneymap/client/cloud/household";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { households } from "./api";
import { useHouseholdChange } from "./householdDetails";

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
        problems: UPDATE_PROBLEMS,
      }),
    lookAgain: () => look.mutate(),
    isLooking: look.isPending,
  };
}
