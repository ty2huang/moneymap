import { Code as ErrorCode } from "@connectrpc/connect";
import { codeOf } from "@moneymap/client/cloud/calls";
import {
  type Approving,
  keyId,
  StorageFailed,
  type Unlinked,
} from "@moneymap/client/cloud/devices";
import type { User } from "@moneymap/contract/cloud";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useKeepAwake } from "expo-keep-awake";
import { useState } from "react";
import { ActivityIndicator, AppState, StyleSheet, View } from "react-native";
import { Button, ButtonRow, TextLink } from "../ui/Button";
import { Outside } from "../ui/Outside";
import { Txt } from "../ui/Txt";
import { colors } from "../ui/theme";
import { toast } from "../ui/toast";
import { signOut } from "./api";
import { NoStorage } from "./NoStorage";
import { untilSignedOut } from "./session";
import { devicesOf, lookAtDevices, lookAtMe, problemOf } from "./useDevices";

function untilInFront(signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    if (AppState.currentState === "active") {
      resolve();
      return;
    }
    const stop = () => {
      watching.remove();
      reject(signal.reason);
    };
    const watching = AppState.addEventListener("change", (state) => {
      if (state !== "active") return;
      watching.remove();
      signal.removeEventListener("abort", stop);
      resolve();
    });
    signal.addEventListener("abort", stop, { once: true });
  });
}

// Asks for as long as a page uses this.
function useApproval(user: User, unlinked: Unlinked) {
  const [approving, setApproving] = useState<Approving>();
  const { data, error, isFetching, refetch } = useQuery({
    queryKey: ["approval", keyId(unlinked.key.publicKey)],
    async queryFn({ signal }) {
      try {
        const waiting = { onChange: setApproving, untilInFront, signal };
        const outcome = await devicesOf(user.id).waitForApproval(unlinked, waiting);
        if (outcome === "approved") await lookAtDevices(user.id);
        return outcome;
      } catch (error) {
        // Declining signs this device out.
        if (codeOf(error) === ErrorCode.Unauthenticated) void lookAtMe();
        throw error;
      }
    },
    retry: (_, error) =>
      !(error instanceof StorageFailed) && codeOf(error) !== ErrorCode.Unauthenticated,
    retryDelay: 3000,
    gcTime: 0,
    staleTime: Number.POSITIVE_INFINITY,
    networkMode: "always",
  });
  return {
    approving,
    hasTooManyWrong: data === "too-many-wrong" && !isFetching,
    hasNoStorage: error instanceof StorageFailed,
    again: () => void refetch(),
  };
}

interface Props {
  user: User;
  unlinked: Unlinked;
}

// Until one of the person's other devices lets this phone in.
export function NewDevice({ user, unlinked }: Props) {
  const [isLost, setIsLost] = useState(false);
  if (isLost) return <Lost user={user} unlinked={unlinked} onBack={() => setIsLost(false)} />;
  return (
    <ShowCode
      key={keyId(unlinked.key.publicKey)}
      user={user}
      unlinked={unlinked}
      onLost={() => setIsLost(true)}
    />
  );
}

const signOutButton = <Button label="Sign out" look="ghost" onPress={signOut} />;

function ShowCode({ user, unlinked, onLost }: Props & { onLost: () => void }) {
  const now = useApproval(user, unlinked);
  if (now.hasNoStorage) return <NoStorage onRetry={now.again} />;
  return (
    <Outside
      key="code"
      title="Approve this phone"
      {...(!now.hasTooManyWrong && {
        text: "Open MoneyMap on a device you already use, and type this code there.",
      })}
      footer={signOutButton}
    >
      {now.hasTooManyWrong ? (
        <>
          <Txt accessibilityLiveRegion="assertive">A wrong code was typed too many times.</Txt>
          <ButtonRow>
            <Button label="Show a new code" onPress={now.again} />
          </ButtonRow>
        </>
      ) : (
        <Code approving={now.approving} />
      )}
      <View style={styles.link}>
        <TextLink label="I’ve lost all my other devices" onPress={onLost} />
      </View>
    </Outside>
  );
}

function StayAwake() {
  // Otherwise leaving the page fails if the phone hasn’t begun to stay awake yet.
  useKeepAwake(undefined, { suppressDeactivateWarnings: true });
  return null;
}

function Code({ approving }: { approving: Approving | undefined }) {
  const code = approving?.code ?? "";
  const [first, setFirst] = useState("");
  if (code && !first) setFirst(code);
  return (
    <>
      {/* Not for the next ones, for when someone leaves the phone lying there. */}
      {code !== "" && code === first && <StayAwake />}
      <Txt
        testID="code"
        style={styles.code}
        isNumber
        numberOfLines={1}
        adjustsFontSizeToFit
        accessibilityLabel={`Code ${[...code].join(" ")}`}
      >
        {code && `${code.slice(0, 3)} ${code.slice(3)}`}
      </Txt>
      <View style={styles.waiting} accessibilityLiveRegion="polite">
        <ActivityIndicator size="small" color={colors.accent} />
        <Txt look="label" style={styles.waitingText}>
          {approving?.isLate
            ? "Can’t reach MoneyMap. Still trying…"
            : "Waiting for you to approve it…"}
        </Txt>
      </View>
    </>
  );
}

function Lost({ user, unlinked, onBack }: Props & { onBack: () => void }) {
  const startAgain = useMutation({
    mutationFn: () => devicesOf(user.id).startAgain(unlinked),
    onMutate: untilSignedOut,
    onSuccess: () => lookAtDevices(user.id),
    onError(error, _, isSignedIn) {
      if (!isSignedIn?.()) return;
      toast(problemOf(error, "That didn’t work."), "bad");
      // It may have started before the error.
      void lookAtDevices(user.id);
    },
  });
  const isBusy = startAgain.isPending;
  return (
    <Outside
      key="lost"
      title="Lost all your devices?"
      text="You can start again on this phone. An owner of each household has to let you back in, and your old devices stop working there."
      footer={signOutButton}
      onBack={() => !isBusy && onBack()}
    >
      <ButtonRow>
        <Button
          label={isBusy ? "Starting again…" : "Start again"}
          isDisabled={isBusy}
          onPress={() => startAgain.mutate()}
        />
      </ButtonRow>
      <ButtonRow>
        <Button label="I still have one" look="ghost" isDisabled={isBusy} onPress={onBack} />
      </ButtonRow>
    </Outside>
  );
}

const styles = StyleSheet.create({
  code: {
    paddingVertical: 18,
    borderRadius: 12,
    borderCurve: "continuous",
    backgroundColor: colors.surface3,
    fontSize: 36,
    lineHeight: 44,
    fontWeight: "700",
    letterSpacing: 4,
    textAlign: "center",
  },
  waiting: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10 },
  waitingText: { flexShrink: 1 },
  link: { alignItems: "center", paddingVertical: 4 },
});
