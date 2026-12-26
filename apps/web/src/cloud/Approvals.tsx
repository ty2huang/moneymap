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
import { createContext, type ReactNode, use, useState } from "react";
import { Dialog, Field } from "../ui/Dialog";
import { focusOnMount } from "../ui/focus";
import { Icon } from "../ui/Icon";
import { useIsPageInUse } from "../ui/inUse";
import { toast } from "../ui/toast";
import { CodeInput } from "./CodeInput";
import { devicesOf, useLinked, useLookAtDevices } from "./useDevices";

interface Actions {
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

const ApprovalsContext = createContext<Actions | null>(null);

export function useApprovals(): Actions {
  const actions = use(ApprovalsContext);
  if (!actions) throw new Error("Approvals isn't around this");
  return actions;
}

// Asks about each new device as soon as it wants to be let in, whichever page is open. The number beside the person's name
// says so while they're in the middle of something.
export function Approvals({ children }: { children: ReactNode }) {
  const { user, linked } = useLinked();
  const lookAgain = useLookAtDevices(user.id);
  const [asking, setAsking] = useState<Question | null>(null);
  const [dismissed, setDismissed] = useState<Uint8Array[]>([]);
  const [isSomeoneElse, setIsSomeoneElse] = useState(false);
  const isPageInUse = useIsPageInUse();

  function close(approval: DeviceApproval) {
    setDismissed((before) => [...before, approval.deviceKey]);
    // It can be about another device by now.
    setAsking((now) => (now && isSameKey(now.approval.deviceKey, approval.deviceKey) ? null : now));
  }

  const declining = useMutation({
    mutationFn: ({ deviceKey }: DeviceApproval) => devicesOf(user.id).decline(deviceKey),
    onSuccess(outcome, approval) {
      close(approval);
      if (outcome === "out") setIsSomeoneElse(true);
      else toast(approvedElsewhereText(approval.name), "error");
    },
    onError: () => toast("That may not have worked. Check your connection and try again.", "error"),
    onSettled() {
      // Not returned, because it would stay busy for as long as the cloud can't be reached.
      void lookAgain();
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
  if (next && !asking && !isDeclining && !isSomeoneElse && !isPageInUse) ask(next);

  return (
    <ApprovalsContext
      value={{ isAsking: !!asking || !!next || isDeclining, ask, decline, isDeclining }}
    >
      {children}
      {asking && (
        <ApproveDialog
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

// Longer than it waits for the new device's next request, and then for its answer.
const TAKES_MS = 45_000;

interface DialogProps {
  approval: DeviceApproval;
  isDeclining: boolean;
  onTry: () => void;
  onDecline: () => void;
  onClose: () => void;
}

function ApproveDialog({ approval, isDeclining, onTry, onDecline, onClose }: DialogProps) {
  const { user } = useLinked();
  const lookAgain = useLookAtDevices(user.id);
  const { name, kind, deviceKey } = approval;
  const [code, setCode] = useState("");
  const [problem, setProblem] = useState<string>();
  const approve = useMutation({
    mutationFn: () => devicesOf(user.id).approve(deviceKey, code, AbortSignal.timeout(TAKES_MS)),
    onSuccess(outcome) {
      if (outcome === "wrong-code" || outcome === "no-answer") {
        setProblem(APPROVE_PROBLEMS[outcome]);
        return;
      }
      if (outcome === "approved") {
        toast(
          <>
            <strong>{name}</strong> is approved
          </>,
        );
      } else toast(`${name} isn’t waiting any more. Open MoneyMap on it for a new code.`, "info");
      onClose();
    },
    onError: () => setProblem("That couldn’t be sent. Check your connection and try again."),
    onSettled() {
      void lookAgain();
    },
  });
  return (
    <Dialog
      title="Is this your new device?"
      size="sm"
      cancelLabel="It’s not me"
      submitLabel={approve.isPending ? "Approving…" : "Approve"}
      isBusy={approve.isPending || isDeclining}
      isWaiting={code.length < CODE_LENGTH}
      onSubmit={() => {
        onTry();
        approve.mutate();
      }}
      onCancel={onDecline}
      onClose={onClose}
    >
      <div className="asking">
        <span className="device-icon">
          <Icon name={KIND_ICONS[kind]} size={20} />
        </span>
        <div>
          <strong>{name}</strong>
          <span className="muted">{signedInText(approval)}</span>
        </div>
      </div>
      <Field label="Type the code it shows" error={problem} isAnnounced>
        {(field) => (
          <CodeInput
            {...field}
            inputRef={focusOnMount}
            length={CODE_LENGTH}
            isNumeric
            value={code}
            isFound={false}
            isWrong={problem !== undefined}
            isReadOnly={approve.isPending || isDeclining}
            onType={(next) => {
              setCode(next);
              setProblem(undefined);
            }}
          />
        )}
      </Field>
    </Dialog>
  );
}

interface SomeoneElseProps {
  // The names of those that let them in.
  households: string[];
  onClose: () => void;
}

export const SomeoneElse = ({ households, onClose }: SomeoneElseProps) => (
  <Dialog
    title="Someone else signed in as you"
    size="sm"
    cancelLabel="Close"
    submitLabel={
      <>
        <Icon name="external" size={16} /> Open Google security
      </>
    }
    onSubmit={() => {
      window.open("https://myaccount.google.com/security", "_blank", "noopener");
      onClose();
    }}
    onClose={onClose}
  >
    <p className="confirm-text">{someoneElseText(households)}</p>
  </Dialog>
);
