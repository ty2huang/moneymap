import type { Household } from "@moneymap/contract/cloud";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "../ui/toast";
import { households } from "./api";

export function useCancelRequest(householdId: string) {
  const queries = useQueryClient();
  return useMutation({
    mutationFn: () => households.cancelJoinRequest({ householdId }),
    onError: () => toast("That couldn’t be cancelled. Try again.", "error"),
    onSettled() {
      // Not returned, because it would stay busy for as long as the cloud can't be reached.
      void queries.invalidateQueries({ queryKey: ["me"] });
    },
  });
}

export function CancelRequest({ household: { id, name } }: { household: Household }) {
  const cancel = useCancelRequest(id);
  return (
    <button
      type="button"
      className="btn btn-secondary"
      aria-label={`Cancel your request to join ${name}`}
      disabled={cancel.isPending || cancel.isSuccess}
      onClick={() => cancel.mutate()}
    >
      Cancel request
    </button>
  );
}
