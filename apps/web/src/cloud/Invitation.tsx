import { Code } from "@connectrpc/connect";
import { codeOf, kept, PATIENT_RETRIES } from "@moneymap/client/cloud/calls";
import type { User } from "@moneymap/contract/cloud";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { Icon } from "../ui/Icon";
import { toast } from "../ui/toast";
import { households } from "./api";
import { OnboardLayout } from "./Onboarding";

const FINAL = [Code.NotFound, Code.ResourceExhausted];

interface Props {
  user: User;
  code: string;
  onClose: () => void;
}

export function Invitation({ user, code, onClose }: Props) {
  const queries = useQueryClient();
  const invite = useQuery({
    queryKey: ["invite", code],
    queryFn: ({ signal }) => households.checkInviteCode({ inviteCode: code }, { signal }),
    ...kept,
    retry: (_, error) => !FINAL.includes(codeOf(error)),
  });
  const name = invite.data?.householdName;
  const closeUpdated = async () => {
    await queries.invalidateQueries({ queryKey: ["me"] });
    onClose();
  };
  const ask = useMutation({
    mutationFn: () => households.askToJoin({ inviteCode: code }),
    async onError(error) {
      const problem = codeOf(error);
      if (problem === Code.AlreadyExists) {
        toast(`You’re already in ${name}.`, "info");
        await closeUpdated();
      } else if (FINAL.includes(problem)) void invite.refetch();
      else toast("That couldn’t be sent. Check your connection and try again.", "error");
    },
    async onSuccess() {
      toast(`You’ve asked to join ${name}. An owner has to let you in.`);
      await closeUpdated();
    },
  });
  const problem = invite.error && codeOf(invite.error);

  let content: ReactNode;
  if (problem === Code.ResourceExhausted) {
    content = (
      <>
        <h1>That’s too many tries</h1>
        <p>Wait a minute, then try again.</p>
        <button
          type="button"
          className="btn btn-primary btn-block"
          onClick={() => void invite.refetch()}
        >
          Try again
        </button>
      </>
    );
  } else if (problem) {
    content = (
      <>
        <h1>This invite doesn’t work</h1>
        <p>It may have been replaced by a new one. Ask an owner of the household for its link.</p>
      </>
    );
  } else if (name === undefined) {
    const isLate = invite.failureCount >= PATIENT_RETRIES;
    content = (
      <h1 role="status">
        {isLate ? "Can’t reach MoneyMap. Still trying…" : "Opening your invite…"}
      </h1>
    );
  } else {
    content = (
      <>
        <h1>Join {name}?</h1>
        <p>Its owners see your name and {user.email}, and one of them has to let you in.</p>
        <button
          type="button"
          className="btn btn-primary btn-block"
          disabled={ask.isPending || ask.isSuccess}
          onClick={() => ask.mutate()}
        >
          Ask to join
        </button>
      </>
    );
  }
  return (
    <OnboardLayout user={user} width="card">
      <section className="card onboard-card invitation">
        <div className="onboard-icon">
          <Icon name="users" size={22} />
        </div>
        {content}
        <button type="button" className="btn btn-ghost btn-block" onClick={onClose}>
          {name === undefined ? "Continue to MoneyMap" : "Not now"}
        </button>
      </section>
    </OnboardLayout>
  );
}
