import type { Household } from "@moneymap/contract/cloud";
import { StyleSheet, View } from "react-native";
import { Button } from "../ui/Button";
import { Outside } from "../ui/Outside";
import { Txt } from "../ui/Txt";
import { signOut } from "./api";
import { BackIn } from "./BackIn";
import { CancelRequest } from "./CancelRequest";
import { openHousehold } from "./chosenHousehold";
import { DevicesButton } from "./DevicesButton";
import { JoinForm } from "./JoinForm";

interface Props {
  // The ones whose computers don't know this phone.
  lockedOut: readonly Household[];
  waitingFor: readonly Household[];
}

export function NoHousehold({ lockedOut, waitingFor }: Props) {
  const footer = (
    <>
      <DevicesButton />
      <Button label="Sign out" look="ghost" onPress={signOut} />
    </>
  );
  if (lockedOut.length) {
    return (
      <BackIn
        lockedOut={lockedOut}
        waitingFor={waitingFor}
        onOpen={openHousehold}
        frame={({ key, title, text, content, onBack }) => (
          <Outside key={key} title={title} text={text} footer={footer} onBack={onBack}>
            {content}
          </Outside>
        )}
      />
    );
  }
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
          <View key={household.id} style={styles.request}>
            {many && <Txt look="strong">{household.name}</Txt>}
            <CancelRequest household={household} />
          </View>
        ))}
      </Outside>
    );
  }
  return (
    <Outside
      icon="key"
      title="Join your household"
      text="Ask one of its owners for an invite link. An owner then lets you in."
      footer={footer}
    >
      <JoinForm />
      <Txt look="small">
        To start a new household, open MoneyMap in a browser on the computer that will keep its
        records.
      </Txt>
    </Outside>
  );
}

const styles = StyleSheet.create({ request: { gap: 8 } });
