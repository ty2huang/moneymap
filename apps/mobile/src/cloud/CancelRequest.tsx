import type { Household } from "@moneymap/contract/cloud";
import { useMutation } from "@tanstack/react-query";
import { Button, ButtonRow } from "../ui/Button";
import { toast } from "../ui/toast";
import { households } from "./api";
import { untilSignedOut } from "./session";
import { lookAtMe } from "./useDevices";

export function CancelRequest({ household: { id } }: { household: Household }) {
  const cancel = useMutation({
    mutationFn: () => households.cancelJoinRequest({ householdId: id }),
    onMutate: untilSignedOut,
    onError: (_error, _nothing, isSignedIn) =>
      isSignedIn?.() && toast("That couldn’t be cancelled. Try again.", "bad"),
    onSettled: lookAtMe,
  });
  return (
    <ButtonRow>
      <Button
        label="Cancel request"
        look="secondary"
        isDisabled={cancel.isPending || cancel.isSuccess}
        onPress={() => cancel.mutate()}
      />
    </ButtonRow>
  );
}
