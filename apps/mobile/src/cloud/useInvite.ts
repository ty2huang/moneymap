import { Code } from "@connectrpc/connect";
import { codeOf } from "@moneymap/client/cloud/calls";
import { inviteKeyOf, inviteSecretIn, signJoining } from "@moneymap/client/identity/invite";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "../ui/toast";
import { households } from "./api";
import { untilSignedOut } from "./session";
import { devicesOf, lookAtMe, useLinked } from "./useDevices";

const PROBLEMS: Partial<Record<Code, string>> = {
  [Code.NotFound]:
    "This invite doesn’t work. Each link works once, for a few days. Ask an owner of the household for a new one.",
  [Code.ResourceExhausted]: "That’s too many tries. Wait a minute, then try again.",
  [Code.AlreadyExists]: "You’re already in that household.",
};
const problemOf = (error: unknown) =>
  PROBLEMS[codeOf(error)] ?? "MoneyMap couldn’t be reached. Check your connection and try again.";

interface Ask {
  secret: string;
  householdName: string;
}

// Joining a household: first its invite link, then whether to ask the household it's for.
export function useInvite(onDone?: () => void) {
  const { user, households: own } = useLinked();
  const [typed, setTyped] = useState("");
  const [isWrong, setIsWrong] = useState(false);
  const check = useMutation({
    mutationFn: (secret: string) => households.checkInvite({ inviteKey: inviteKeyOf(secret) }),
  });
  // The household they're in already, but that their devices aren't let in to.
  const lockedOut = own.find(
    ({ id, needsInvite }) => needsInvite && id === check.data?.householdId,
  );
  const verb = lockedOut ? "rejoin" : "join";
  const ask = useMutation({
    async mutationFn({ secret }: Ask) {
      const device = await devicesOf(user.id).look();
      if (device.is !== "linked") throw new Error("This device was removed");
      const signature = signJoining(secret, device.identity);
      return households.askToJoin({ inviteKey: inviteKeyOf(secret), signature });
    },
    onMutate: untilSignedOut,
    onSuccess(_, { householdName }, isSignedIn) {
      void lookAtMe();
      // The name isn't for whoever signed in since.
      if (!isSignedIn()) return;
      toast(`You’ve asked to ${verb} ${householdName}. An owner has to let you in.`);
    },
    onError() {
      // It can have worked without the answer getting here.
      void lookAtMe();
    },
  });
  const isBusy = check.isPending || ask.isPending;
  const error = ask.error ?? check.error;
  const problem = isWrong
    ? "That’s not a whole invite link. Copy all of it, and paste it here."
    : error
      ? problemOf(error)
      : undefined;
  const isKnown = check.data !== undefined && !ask.error;
  return {
    typed,
    problem,
    isBusy,
    // Once the link is known to work.
    found: isKnown
      ? { name: check.data.householdName, verb, hasLostDevices: lockedOut?.lostDevices ?? false }
      : undefined,
    type(text: string) {
      setTyped(text);
      setIsWrong(false);
      // Answers about what was typed before don't show anymore.
      check.reset();
      ask.reset();
    },
    submit() {
      if (isBusy) return;
      const secret = inviteSecretIn(typed);
      setIsWrong(!secret);
      if (!secret) return;
      if (isKnown) {
        const { householdName } = check.data;
        // Not called anymore once someone types another link.
        ask.mutate({ secret, householdName }, { onSuccess: onDone });
      } else {
        ask.reset();
        check.mutate(secret);
      }
    },
  };
}
