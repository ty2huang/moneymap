import { Code } from "@connectrpc/connect";
import { codeOf, kept, PATIENT_RETRIES } from "@moneymap/client/cloud/calls";
import { inviteKeyOf, inviteSecretIn, signJoining } from "@moneymap/client/identity/invite";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { toast } from "../ui/toast";
import { households } from "./api";
import { OnboardLayout } from "./Onboarding";
import { Step } from "./Step";
import { devicesOf, useLinked } from "./useDevices";

const FINAL = [Code.NotFound, Code.ResourceExhausted];

interface Props {
  // Empty if the link got cut off.
  secret: string;
  // For a link that was typed here.
  onCorrect?: (() => void) | undefined;
  onClose: () => void;
}

export function Invitation({ secret, onCorrect, onClose }: Props) {
  const { user, households: own } = useLinked();
  const isWhole = inviteSecretIn(secret) !== null;
  const queries = useQueryClient();
  const invite = useQuery({
    queryKey: ["invite", secret],
    queryFn: ({ signal }) => households.checkInvite({ inviteKey: inviteKeyOf(secret) }, { signal }),
    ...kept,
    enabled: isWhole,
    retry: (_, error) => !FINAL.includes(codeOf(error)),
  });
  const name = invite.data?.householdName;
  // The household they're in already, but that their devices aren't let in to.
  const lockedOut = own.find(
    ({ id, needsInvite }) => needsInvite && id === invite.data?.householdId,
  );
  const verb = lockedOut ? "rejoin" : "join";
  const lookAtMe = () => queries.invalidateQueries({ queryKey: ["me"] });
  const ask = useMutation({
    async mutationFn() {
      const device = await devicesOf(user.id).look();
      if (device.is !== "linked") throw new Error("This device was removed");
      const signature = signJoining(secret, device.identity);
      return households.askToJoin({ inviteKey: inviteKeyOf(secret), signature });
    },
    async onError(error) {
      const problem = codeOf(error);
      if (problem === Code.AlreadyExists) {
        toast(`You’re already in ${name}.`, "info");
        await lookAtMe();
        return;
      }
      // It can have worked without the answer getting here.
      void lookAtMe();
      if (FINAL.includes(problem)) void invite.refetch();
      else toast("That couldn’t be sent. Check your connection and try again.", "error");
    },
    async onSuccess() {
      toast(`You’ve asked to ${verb} ${name}. An owner has to let you in.`);
      await lookAtMe();
    },
  });
  // Not called anymore once this page is closed.
  const submit = () =>
    ask.mutate(undefined, {
      onSuccess: onClose,
      onError: (error) => codeOf(error) === Code.AlreadyExists && onClose(),
    });
  const problem = isWhole ? invite.error && codeOf(invite.error) : Code.NotFound;

  const later = (
    <button type="button" className="btn btn-ghost btn-lg btn-block" onClick={onClose}>
      {name === undefined ? "Continue to MoneyMap" : "Not now"}
    </button>
  );
  let content: ReactNode;
  if (problem === Code.ResourceExhausted) {
    content = (
      <Step
        key="limited"
        icon="users"
        title="That’s too many tries"
        text="Wait a minute, then try again."
      >
        <div className="step-actions">
          <button
            type="button"
            className="btn btn-primary btn-lg btn-block"
            onClick={() => void invite.refetch()}
          >
            Try again
          </button>
          {later}
        </div>
      </Step>
    );
  } else if (problem) {
    content = (
      <Step
        key="wrong"
        icon="users"
        title="This invite doesn’t work"
        text="Each link works once, for a few days. If you haven’t used it yet, ask an owner of the household for a new one."
      >
        <div className="step-actions">
          {onCorrect && (
            <button type="button" className="btn btn-primary btn-lg btn-block" onClick={onCorrect}>
              Check the link
            </button>
          )}
          {later}
        </div>
      </Step>
    );
  } else if (name === undefined) {
    const isLate = invite.failureCount >= PATIENT_RETRIES;
    content = (
      <Step
        key="opening"
        icon="users"
        title={isLate ? "Can’t reach MoneyMap. Still trying…" : "Opening your invite…"}
        isWorking
      >
        {later}
      </Step>
    );
  } else {
    content = (
      <Step
        key="join"
        icon="users"
        title={lockedOut ? `Rejoin ${name}?` : `Join ${name}?`}
        text={
          lockedOut?.lostDevices
            ? "The devices you used there before stop working once an owner lets you in."
            : `Its owners see your name and ${user.email}, and one of them has to let you in.`
        }
      >
        <div className="step-actions">
          <button
            type="button"
            className="btn btn-primary btn-lg btn-block"
            disabled={ask.isPending || ask.isSuccess}
            onClick={submit}
          >
            Ask to {verb}
          </button>
          {later}
        </div>
      </Step>
    );
  }
  return <OnboardLayout user={user}>{content}</OnboardLayout>;
}
