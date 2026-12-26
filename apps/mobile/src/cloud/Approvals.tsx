import { CODE_LENGTH, isSameKey, keyId } from "@moneymap/client/cloud/devices";
import {
  APPROVE_PROBLEMS,
  approvedElsewhereText,
  signedInText,
  someoneElseText,
} from "@moneymap/client/cloud/deviceWords";
import { KIND_ICONS } from "@moneymap/client/look/devices";
import type { DeviceApproval } from "@moneymap/contract/cloud";
import { useMutation } from "@tanstack/react-query";
import { openURL } from "expo-linking";
import { createContext, type ReactNode, use, useState } from "react";
import { StyleSheet, View } from "react-native";
import { Button, ButtonRow } from "../ui/Button";
import { Tile } from "../ui/Card";
import { CodeField } from "../ui/CodeField";
import { useIsAppInUse } from "../ui/inUse";
import { Sheet, SheetBody } from "../ui/Sheet";
import { Txt } from "../ui/Txt";
import { colors } from "../ui/theme";
import { toast } from "../ui/toast";
import { untilSignedOut } from "./session";
import { devicesOf, lookAtDevices, useLinked } from "./useDevices";

interface Asking {
  // Also while it waits until the person has finished what they're doing.
  isAsking: boolean;
  // Asks for the new device's code.
  ask: (approval: DeviceApproval) => void;
  decline: (approval: DeviceApproval) => void;
  isDeclining: boolean;
}

interface Question {
  approval: DeviceApproval;
  // Then it stays, to say what came of it.
  hasTried: boolean;
}

const ApprovalsContext = createContext<Asking | null>(null);

export function useApprovals(): Asking {
  const actions = use(ApprovalsContext);
  if (!actions) throw new Error("Approvals isn't around this");
  return actions;
}

// Asks about each new device as soon as it wants to be let in, whichever page is open.
export function Approvals({ children }: { children: ReactNode }) {
  const { user, linked } = useLinked();
  const [asking, setAsking] = useState<Question | null>(null);
  const [dismissed, setDismissed] = useState<Uint8Array[]>([]);
  const [isSomeoneElse, setIsSomeoneElse] = useState(false);
  const isAppInUse = useIsAppInUse();

  function close(approval: DeviceApproval) {
    setDismissed((before) => [...before, approval.deviceKey]);
    // It can be about another device by now.
    setAsking((now) => (now && isSameKey(now.approval.deviceKey, approval.deviceKey) ? null : now));
  }

  const declining = useMutation({
    mutationFn: ({ deviceKey }: DeviceApproval) => devicesOf(user.id).decline(deviceKey),
    onMutate: untilSignedOut,
    onSuccess(outcome, approval, isSignedIn) {
      if (!isSignedIn()) return;
      close(approval);
      if (outcome === "out") setIsSomeoneElse(true);
      else toast(approvedElsewhereText(approval.name), "bad");
    },
    onError: (_error, _approval, isSignedIn) =>
      isSignedIn?.() &&
      toast("That may not have worked. Check your connection and try again.", "bad"),
    onSettled() {
      // Not returned, because it would stay busy for as long as the cloud can't be reached.
      void lookAtDevices(user.id);
    },
  });
  const { mutate: decline, isPending: isDeclining } = declining;

  const isIn = (keys: Uint8Array[], { deviceKey }: DeviceApproval) =>
    keys.some((key) => isSameKey(key, deviceKey));
  const waiting = linked.approvals.map(({ deviceKey }) => deviceKey);
  if (asking) {
    const { approval, hasTried } = asking;
    const isOver = !hasTried && !isIn(waiting, approval);
    if (isOver || linked.identity.has(approval.deviceKey)) setAsking(null);
  }
  // So that it's asked about again if it comes back.
  if (dismissed.some((key) => !waiting.some((one) => isSameKey(one, key)))) {
    setDismissed(dismissed.filter((key) => waiting.some((one) => isSameKey(one, key))));
  }
  const ask = (approval: DeviceApproval) => setAsking({ approval, hasTried: false });
  const next = linked.approvals.find((one) => !isIn(dismissed, one));
  if (next && !asking && !isDeclining && !isSomeoneElse && !isAppInUse) ask(next);

  return (
    <ApprovalsContext
      value={{ isAsking: !!asking || !!next || isDeclining, ask, decline, isDeclining }}
    >
      {children}
      {asking && (
        <ApproveSheet
          key={keyId(asking.approval.deviceKey)}
          approval={asking.approval}
          isDeclining={isDeclining}
          onTry={() => setAsking({ ...asking, hasTried: true })}
          onDecline={() => decline(asking.approval)}
          onClose={() => close(asking.approval)}
        />
      )}
      {isSomeoneElse && <SomeoneElse households={[]} onClose={() => setIsSomeoneElse(false)} />}
    </ApprovalsContext>
  );
}

// Longer than it waits for the new device.
const TAKES_MS = 45_000;

interface SheetProps {
  approval: DeviceApproval;
  isDeclining: boolean;
  onTry: () => void;
  onDecline: () => void;
  onClose: () => void;
}

function ApproveSheet({ approval, isDeclining, onTry, onDecline, onClose }: SheetProps) {
  const { user } = useLinked();
  const { name, kind, deviceKey } = approval;
  const [code, setCode] = useState("");
  const [problem, setProblem] = useState<string>();
  const approve = useMutation({
    mutationFn: () => devicesOf(user.id).approve(deviceKey, code, AbortSignal.timeout(TAKES_MS)),
    onMutate: untilSignedOut,
    onSuccess(outcome, _, isSignedIn) {
      if (!isSignedIn()) return;
      if (outcome === "wrong-code" || outcome === "no-answer") {
        setProblem(APPROVE_PROBLEMS[outcome]);
        if (outcome === "wrong-code") setCode("");
        return;
      }
      if (outcome === "approved") toast(`${name} is approved`);
      else toast(`${name} isn’t waiting any more. Open MoneyMap on it for a new code.`, "info");
      onClose();
    },
    onError: () => setProblem("That couldn’t be sent. Check your connection and try again."),
    onSettled() {
      void lookAtDevices(user.id);
    },
  });
  const isBusy = approve.isPending || isDeclining;
  const isWhole = code.length === CODE_LENGTH;
  const submit = () => {
    if (!isWhole || isBusy) return;
    onTry();
    approve.mutate();
  };
  return (
    <Sheet title="Is this your new device?" isBusy={isBusy} onClose={onClose}>
      <SheetBody>
        <View style={styles.device}>
          <Tile icon={KIND_ICONS[kind]} />
          <View style={styles.about}>
            <Txt look="strong">{name}</Txt>
            <Txt look="small">{signedInText(approval)}</Txt>
          </View>
        </View>
        <CodeField
          label="Type the code it shows"
          length={CODE_LENGTH}
          isNumeric
          value={code}
          error={problem}
          isReadOnly={isBusy}
          onChange={(typed) => {
            setCode(typed);
            setProblem(undefined);
          }}
          onSubmit={submit}
        />
        <ButtonRow>
          <Button label="It’s not me" look="secondary" isDisabled={isBusy} onPress={onDecline} />
          <Button
            label={approve.isPending ? "Approving…" : "Approve"}
            isDisabled={!isWhole || isBusy}
            onPress={submit}
          />
        </ButtonRow>
      </SheetBody>
    </Sheet>
  );
}

interface SomeoneElseProps {
  // The names of those that let them in.
  households: string[];
  onClose: () => void;
}

export const SomeoneElse = ({ households, onClose }: SomeoneElseProps) => (
  <Sheet title="Someone else signed in as you" onClose={onClose}>
    <SheetBody>
      <Txt color={colors.text2}>{someoneElseText(households)}</Txt>
      <ButtonRow>
        <Button
          label="Open Google security"
          icon="external"
          onPress={() => {
            openURL("https://myaccount.google.com/security").catch(() =>
              toast("Your browser couldn’t be opened.", "bad"),
            );
            onClose();
          }}
        />
      </ButtonRow>
    </SheetBody>
  </Sheet>
);

const styles = StyleSheet.create({
  device: { flexDirection: "row", alignItems: "center", gap: 12 },
  about: { flex: 1 },
});
