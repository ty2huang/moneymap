import { Code } from "@connectrpc/connect";
import { codeOf } from "@moneymap/client/cloud/calls";
import { inviteCodeIn } from "@moneymap/client/cloud/inviteCode";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { queries } from "../device/queries";
import { toast } from "../ui/toast";
import { households } from "./api";
import { session } from "./session";

const PROBLEMS: Partial<Record<Code, string>> = {
  [Code.NotFound]: "This invite doesn’t work. Ask an owner of the household for a new one.",
  [Code.ResourceExhausted]: "That’s too many tries. Wait a minute, then try again.",
  [Code.AlreadyExists]: "You’re already in that household.",
};
const problemOf = (error: unknown) =>
  PROBLEMS[codeOf(error)] ?? "MoneyMap couldn’t be reached. Check your connection and try again.";

// Joining a household: first its code, then whether to ask the household it's for.
export function useInvite(onDone?: () => void) {
  const [typed, setTyped] = useState("");
  const [isWrong, setIsWrong] = useState(false);
  const check = useMutation({
    mutationFn: (inviteCode: string) => households.checkInviteCode({ inviteCode }),
  });
  const ask = useMutation({
    mutationFn: ({
      inviteCode,
    }: {
      inviteCode: string;
      householdName: string;
      token: string | null;
    }) => households.askToJoin({ inviteCode }),
    onSuccess(_, { householdName, token }) {
      void queries.invalidateQueries({ queryKey: ["me"] });
      // The name isn't for whoever signed in since.
      if (session.getState().token !== token) return;
      toast(`You’ve asked to join ${householdName}. An owner has to let you in.`);
    },
  });
  const isBusy = check.isPending || ask.isPending;
  const error = ask.error ?? check.error;
  const problem = isWrong
    ? "Enter the 8-character code, or paste the whole link."
    : error
      ? problemOf(error)
      : undefined;
  return {
    typed,
    problem,
    isBusy,
    // Once the code is known to work.
    householdName: ask.error ? undefined : check.data?.householdName,
    type(text: string) {
      setTyped(text);
      setIsWrong(false);
      // Answers about what was typed before don't show anymore.
      check.reset();
      ask.reset();
    },
    submit() {
      if (isBusy) return;
      const inviteCode = inviteCodeIn(typed);
      setIsWrong(!inviteCode);
      if (!inviteCode) return;
      if (check.data && !ask.error) {
        const { token } = session.getState();
        const { householdName } = check.data;
        // Not called anymore once someone types another code.
        ask.mutate({ inviteCode, householdName, token }, { onSuccess: onDone });
      } else {
        ask.reset();
        check.mutate(inviteCode);
      }
    },
  };
}
