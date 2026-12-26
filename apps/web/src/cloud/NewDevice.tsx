import { Code as ErrorCode } from "@connectrpc/connect";
import { codeOf, PATIENT_RETRIES } from "@moneymap/client/cloud/calls";
import {
  type Approving,
  keyId,
  StorageFailed,
  type Unlinked,
} from "@moneymap/client/cloud/devices";
import type { User } from "@moneymap/contract/cloud";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { focusIfLost } from "../ui/focus";
import { toast } from "../ui/toast";
import { alone } from "./alone";
import { NoStorage } from "./NoStorage";
import { OnboardLayout } from "./Onboarding";
import { Step } from "./Step";
import { thisDevice } from "./thisDevice";
import { devicesOf, problemOf, useLookAtDevices } from "./useDevices";

const THIS = `this ${thisDevice.noun}`;

function untilInFront(signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const heard = new AbortController();
    const look = () => {
      if (document.visibilityState !== "visible") return;
      heard.abort();
      resolve();
    };
    document.addEventListener("visibilitychange", look, { signal: heard.signal });
    signal.addEventListener(
      "abort",
      () => {
        heard.abort();
        reject(signal.reason);
      },
      { signal: heard.signal },
    );
    look();
  });
}

// Asks for as long as a page uses this. After too many wrong codes, only once the person says so. Until then, other windows
// go on waiting for this one.
function useApproval(user: User, unlinked: Unlinked) {
  const queries = useQueryClient();
  const lookAgain = useLookAtDevices(user.id);
  const [approving, setApproving] = useState<Approving>();
  const [isElsewhere, setIsElsewhere] = useState(false);
  const [goOn, setGoOn] = useState<(() => void) | null>(null);
  const id = keyId(unlinked.key.publicKey);
  const { error, failureCount, refetch } = useQuery({
    queryKey: ["approval", id],
    async queryFn({ signal }) {
      const own = devicesOf(user.id);
      const untilAsked = () =>
        new Promise<void>((resolve, reject) => {
          signal.throwIfAborted();
          signal.addEventListener("abort", () => reject(signal.reason), { once: true });
          setGoOn(() => resolve);
        }).finally(() => setGoOn(null));
      async function isUnlinked() {
        setApproving(undefined);
        return (await own.look(signal)).is === "unlinked";
      }
      async function show() {
        // Another window may have ended because this device was approved.
        while (await isUnlinked()) {
          const waiting = { onChange: setApproving, untilInFront, signal };
          const outcome = await own.waitForApproval(unlinked, waiting);
          if (outcome === "too-many-wrong") await untilAsked();
        }
      }
      try {
        // Windows would keep replacing each other's requests, and only one of the codes would work.
        await alone(`moneymap.approval.${id}`, show, { onWaiting: setIsElsewhere, signal });
        await lookAgain();
        return null;
      } catch (error) {
        // Declining signs this device out.
        if (codeOf(error) === ErrorCode.Unauthenticated) {
          void queries.invalidateQueries({ queryKey: ["me"] });
        }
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
    code: approving?.code ?? "",
    isLate: approving ? approving.isLate : failureCount >= PATIENT_RETRIES,
    isElsewhere,
    goOn,
    hasNoStorage: error instanceof StorageFailed,
    tryAgain: () => void refetch(),
  };
}

interface Props {
  user: User;
  unlinked: Unlinked;
}

// Until one of the person's other devices lets this one in.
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

function ShowCode({ user, unlinked, onLost }: Props & { onLost: () => void }) {
  const now = useApproval(user, unlinked);
  if (now.hasNoStorage) return <NoStorage user={user} onRetry={now.tryAgain} />;
  return (
    <OnboardLayout user={user}>
      <Step
        key="code"
        title={`Approve ${THIS}`}
        {...(!now.goOn && {
          text: "Open MoneyMap on a device you already use, and type this code there.",
        })}
      >
        {now.goOn ? (
          <div className="step-actions">
            <p className="confirm-text" role="alert">
              A wrong code was typed too many times.
            </p>
            <button
              type="button"
              className="btn btn-primary btn-lg btn-block"
              ref={focusIfLost}
              onClick={now.goOn}
            >
              Show a new code
            </button>
          </div>
        ) : (
          <Code {...now} />
        )}
        <button type="button" className="link" onClick={onLost}>
          I’ve lost all my other devices
        </button>
      </Step>
    </OnboardLayout>
  );
}

interface CodeProps {
  isElsewhere: boolean;
  code: string;
  isLate: boolean;
}

function Code({ isElsewhere, code, isLate }: CodeProps) {
  if (isElsewhere) {
    return (
      <p className="waiting-line" role="status">
        The code is in your other MoneyMap window.
      </p>
    );
  }
  return (
    <>
      <div className="show-code" role="status">
        <span aria-hidden="true">{code && `${code.slice(0, 3)} ${code.slice(3)}`}</span>
        <span className="sr-only">{code && `Code ${[...code].join(" ")}`}</span>
      </div>
      <p className="waiting-line" role="status">
        <span className="spinner" />
        {isLate ? "Can’t reach MoneyMap. Still trying…" : "Waiting for you to approve it…"}
      </p>
    </>
  );
}

function Lost({ user, unlinked, onBack }: Props & { onBack: () => void }) {
  const lookAgain = useLookAtDevices(user.id);
  const startAgain = useMutation({
    mutationFn: () => devicesOf(user.id).startAgain(unlinked),
    onSuccess: lookAgain,
    onError(error) {
      toast(problemOf(error, "That didn’t work."), "error");
      // It may have started before the error.
      void lookAgain();
    },
  });
  const isBusy = startAgain.isPending;
  return (
    <OnboardLayout user={user}>
      <Step
        key="lost"
        title="Lost all your devices?"
        text={`You can start again on ${THIS}. An owner of each household has to let you back in, and your old devices stop working there.`}
        onBack={onBack}
        isBusy={isBusy}
      >
        <div className="step-actions">
          <button
            type="button"
            className="btn btn-primary btn-lg btn-block"
            disabled={isBusy}
            onClick={() => startAgain.mutate()}
          >
            {isBusy ? "Starting again…" : "Start again"}
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-lg btn-block"
            disabled={isBusy}
            onClick={onBack}
          >
            I still have one
          </button>
        </div>
      </Step>
    </OnboardLayout>
  );
}
