import { moveText } from "@moneymap/client/cloud/moving";
import { isServerOnline, needsUpdate, updateSteps } from "@moneymap/client/cloud/serverStates";
import { type HomeServer, type ServerMove, ServerState } from "@moneymap/contract/cloud";
import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { DOWNLOAD_PAGE } from "../device/build";
import { Button, ButtonRow } from "../ui/Button";
import { Rows } from "../ui/Card";
import { Icon } from "../ui/Icon";
import { Outside } from "../ui/Outside";
import { Txt } from "../ui/Txt";
import { colors } from "../ui/theme";
import { useServerUpdate } from "./householdDetails";

// Whether the household can't be opened because its server is updating, or has to. While it's offline, that comes first.
export const blocksRecords = (server: HomeServer) =>
  server.state === ServerState.UPDATING || (isServerOnline(server) && needsUpdate(server));

interface Props {
  householdId: string;
  name: string;
  server: HomeServer;
  // Set while the records move to another computer. It can't be updated then.
  move: ServerMove | undefined;
  // Who can update it, or null if this person can.
  owners: string | null;
  onRetry: () => void;
  footer: ReactNode;
}

// In place of the household while it can't be opened for this.
export function ServerUpdate(props: Props) {
  const { householdId, name, server, move, owners, onRetry, footer } = props;
  const update = useServerUpdate(householdId);
  const { label, version, state, canUpdate } = server;
  if (state === ServerState.UPDATING) {
    return (
      <Outside
        icon="server"
        title={`Updating ${name}’s server`}
        text="This takes about a minute. You don’t need to keep the app open."
        footer={footer}
      >
        <Steps server={server} />
      </Outside>
    );
  }
  if (move) {
    return (
      <Outside
        icon="transfer"
        title={`${name} is moving to ${move.serverLabel}`}
        text={moveText(move, label)}
        footer={footer}
      />
    );
  }
  const tooOld = `${label} has MoneyMap Server ${version}, which is too old to open this household’s records. They’re safe`;
  if (state === ServerState.UPDATE_FAILED && owners === null) {
    return (
      <Outside
        icon="server"
        isOff
        title="The update didn’t work"
        text={`${tooOld}.`}
        footer={footer}
      >
        <Txt color={colors.text2}>
          Restart {label} and check that it has at least 1 GB of free space, then try again. If it
          still doesn’t work, install MoneyMap Server on it again from {DOWNLOAD_PAGE}. The records
          stay where they are.
        </Txt>
        <ButtonRow>
          <Button label="Try again" onPress={update} />
        </ButtonRow>
      </Outside>
    );
  }
  const can = owners === null && canUpdate;
  return (
    <Outside
      icon="server"
      isOff
      title={`${name}’s server needs an update`}
      text={`${tooOld}, and will be back once it’s updated.`}
      footer={footer}
    >
      <Txt color={colors.text2}>
        {owners !== null
          ? `Ask ${owners || "an owner"} to update it.`
          : can
            ? "Updating backs the records up first, and takes about a minute."
            : `On ${label}, open ${DOWNLOAD_PAGE} and install MoneyMap Server over the old version. From then on, it updates itself.`}
      </Txt>
      <ButtonRow>
        <Button label={can ? "Update now" : "Try again"} onPress={can ? update : onRetry} />
      </ButtonRow>
    </Outside>
  );
}

const Steps = ({ server }: { server: HomeServer }) => (
  <Rows inset={54}>
    {updateSteps(server).map((step, i) => {
      const isDone = i < server.updateStep;
      const isNow = i === server.updateStep;
      return (
        <View
          key={step}
          style={styles.step}
          accessible
          accessibilityLabel={`${step}${isDone ? ", done" : isNow ? ", now" : ""}`}
          accessibilityLiveRegion={isNow ? "polite" : "none"}
        >
          <View style={[styles.mark, isDone && styles.done, isNow && styles.now]}>
            {isDone && <Icon name="check" size={14} color="#ffffff" />}
          </View>
          <Txt look={isNow ? "strong" : "body"} color={isDone || isNow ? undefined : colors.text3}>
            {step}
          </Txt>
        </View>
      );
    })}
  </Rows>
);

const styles = StyleSheet.create({
  step: {
    minHeight: 52,
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  mark: {
    width: 24,
    height: 24,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 2,
    borderColor: colors.borderStrong,
    borderRadius: 12,
  },
  done: { borderColor: colors.accent, backgroundColor: colors.accent },
  now: { borderColor: colors.accent },
});
