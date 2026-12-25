import type { Household, User } from "@moneymap/contract/cloud";
import { useMutation } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { queries } from "../device/queries";
import { Button, ButtonRow } from "../ui/Button";
import { Outside } from "../ui/Outside";
import { Txt } from "../ui/Txt";
import { toast } from "../ui/toast";
import { households } from "./api";
import { JoinForm } from "./JoinForm";
import { signOutNow } from "./signOutNow";

interface Props {
  user: User;
  waitingFor: readonly Household[];
}

export function NoHousehold({ user, waitingFor }: Props) {
  const footer = <Button label="Sign out" look="ghost" onPress={() => void signOutNow()} />;
  const [household] = waitingFor;
  if (household) return <Waiting household={household} footer={footer} />;
  return (
    <Outside
      icon="key"
      title="Join your household"
      text="Ask an owner of the household for its invite code or link. One of its owners then lets you in."
      footer={footer}
    >
      <JoinForm email={user.email} />
      <Txt look="small">
        To start a new household, open MoneyMap in a browser on the computer that will keep its
        records.
      </Txt>
    </Outside>
  );
}

function Waiting({ household: { id, name }, footer }: { household: Household; footer: ReactNode }) {
  const cancel = useMutation({
    mutationFn: () => households.cancelJoinRequest({ householdId: id }),
    onError: () => toast("That couldn’t be cancelled. Try again.", "bad"),
    onSettled: () => queries.invalidateQueries({ queryKey: ["me"] }),
  });
  return (
    <Outside
      icon="clock"
      title={`Waiting for ${name}`}
      text="You’ll have access once one of its owners lets you in. This page changes when they do."
      footer={footer}
    >
      <ButtonRow>
        <Button
          label="Cancel request"
          look="secondary"
          isDisabled={cancel.isPending}
          onPress={() => cancel.mutate()}
        />
      </ButtonRow>
    </Outside>
  );
}
