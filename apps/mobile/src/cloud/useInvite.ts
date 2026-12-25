import { Code } from "@connectrpc/connect";
import { codeOf } from "@moneymap/client/cloud/calls";
import { inviteCodeIn } from "@moneymap/client/cloud/inviteCode";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { queries } from "../device/queries";
import { toast } from "../ui/toast";
import { households } from "./api";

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
  const [problem, setProblem] = useState<string>();
  const check = useMutation({
    mutationFn: (inviteCode: string) => households.checkInviteCode({ inviteCode }),
    onError: (error) => setProblem(problemOf(error)),
  });
  const ask = useMutation({
    mutationFn: (inviteCode: string) => households.askToJoin({ inviteCode }),
    onError(error) {
      check.reset();
      setProblem(problemOf(error));
    },
    onSuccess() {
      toast(`You’ve asked to join ${check.data?.householdName}. An owner has to let you in.`);
      void queries.invalidateQueries({ queryKey: ["me"] });
      onDone?.();
    },
  });
  return {
    typed,
    problem,
    isBusy: check.isPending || ask.isPending,
    // Once the code is known to work.
    householdName: check.data?.householdName,
    type(text: string) {
      setTyped(text);
      setProblem(undefined);
      check.reset();
    },
    submit() {
      const code = inviteCodeIn(typed);
      if (!code) setProblem("Enter the 8-character code, or paste the whole link.");
      else if (check.data) ask.mutate(code);
      else check.mutate(code);
    },
  };
}
