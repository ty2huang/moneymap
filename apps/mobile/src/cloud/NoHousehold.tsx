import type { Household, User } from "@moneymap/contract/cloud";
import { useMutation } from "@tanstack/react-query";
import { StyleSheet, View } from "react-native";
import { queries } from "../device/queries";
import { Button, ButtonRow } from "../ui/Button";
import { Outside } from "../ui/Outside";
import { Txt } from "../ui/Txt";
import { toast } from "../ui/toast";
import { households } from "./api";
import { JoinForm } from "./JoinForm";
import { signOut } from "./signOut";

interface Props {
  user: User;
  waitingFor: readonly Household[];
}

export function NoHousehold({ user, waitingFor }: Props) {
  const footer = <Button label="Sign out" look="ghost" onPress={() => signOut()} />;
  const [first, ...rest] = waitingFor;
  if (first) {
    const many = rest.length > 0;
    return (
      <Outside
        icon="clock"
        title={`Waiting for ${many ? `${waitingFor.length} households` : first.name}`}
        text={`You’ll have access once one of ${many ? "their" : "its"} owners lets you in. This page changes when they do.`}
        footer={footer}
      >
        {waitingFor.map((household) => (
          <Request key={household.id} household={household} isNamed={many} />
        ))}
      </Outside>
    );
  }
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

interface RequestProps {
  household: Household;
  isNamed: boolean;
}

function Request({ household: { id, name }, isNamed }: RequestProps) {
  const cancel = useMutation({
    mutationFn: () => households.cancelJoinRequest({ householdId: id }),
    onError: () => toast("That couldn’t be cancelled. Try again.", "bad"),
    onSettled: () => queries.invalidateQueries({ queryKey: ["me"] }),
  });
  return (
    <View style={styles.request}>
      {isNamed && <Txt look="strong">{name}</Txt>}
      <ButtonRow>
        <Button
          label="Cancel request"
          look="secondary"
          isDisabled={cancel.isPending}
          onPress={() => cancel.mutate()}
        />
      </ButtonRow>
    </View>
  );
}

const styles = StyleSheet.create({ request: { gap: 8 } });
