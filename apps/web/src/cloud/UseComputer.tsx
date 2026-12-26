import { HouseholdAccess } from "@moneymap/client/cloud/access";
import { keyId } from "@moneymap/client/cloud/devices";
import {
  RECOVERY_CODE_LENGTH,
  RECOVERY_PROBLEMS,
  whyNoRecovery,
} from "@moneymap/client/cloud/deviceWords";
import { recover } from "@moneymap/client/data/oneOff";
import { sleep } from "@moneymap/client/lib/sleep";
import type { GetMeResponse, Household } from "@moneymap/contract/cloud";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type SubmitEvent, useState } from "react";
import { SERVER } from "../download/server";
import { Field } from "../ui/Dialog";
import { toast } from "../ui/toast";
import { accessTokens } from "./api";
import { CodeInput } from "./CodeInput";
import { knownServers } from "./knownServers";
import { Part } from "./pairing";
import { Step } from "./Step";
import { useLinked } from "./useDevices";

// How long the cloud can take to hear from the household's computer.
const HEARS_WITHIN_MS = 20_000;

// The code shows that it's the right computer, which this browser may not know or know as another one.
const ANY_SERVER = { get: () => null, set() {} };

interface Props {
  household: Household;
  onBack: () => void;
  onOpen: (householdId: string) => void;
}

// For an owner who lost their devices, and gets back in with a code from the household's computer.
export function UseComputer({ household: { id, name, server }, onBack, onOpen }: Props) {
  const { user, linked } = useLinked();
  const queries = useQueryClient();
  const [code, setCode] = useState("");
  const [problem, setProblem] = useState<string>();
  const [access] = useState(
    () =>
      new HouseholdAccess({
        householdId: id,
        device: linked,
        accessTokens,
        servers: ANY_SERVER,
      }),
  );

  const isLetIn = () =>
    queries
      .getQueryData<GetMeResponse>(["me"])
      ?.households.some((one) => one.id === id && !one.needsInvite);

  const use = useMutation({
    async mutationFn() {
      const found = await access.get({ isRefused: false });
      const outcome = await recover(found, { code, personName: user.name });
      if (outcome === "recovered" && found.serverKey) {
        knownServers.set(id, keyId(found.serverKey));
      }
      return outcome;
    },
    async onSuccess(outcome) {
      if (outcome !== "recovered") {
        setProblem(RECOVERY_PROBLEMS[outcome]);
        return;
      }
      const deadline = AbortSignal.timeout(HEARS_WITHIN_MS);
      while (!isLetIn() && !deadline.aborted) {
        // Not awaited, because that would take for as long as the cloud can't be reached.
        void queries.invalidateQueries({ queryKey: ["me"] }, { cancelRefetch: false });
        await sleep(1000);
      }
      if (isLetIn()) toast(`You’re back in ${name}`);
      else toast(`${name}’s computer let you in. It opens here in a moment.`, "info");
      onBack();
      onOpen(id);
    },
    onError: (error) => setProblem(whyNoRecovery(error)),
  });

  const submit = (e: SubmitEvent) => {
    e.preventDefault();
    if (code.length === RECOVERY_CODE_LENGTH) use.mutate();
    else setProblem(`Enter the ${RECOVERY_CODE_LENGTH} characters that it shows.`);
  };
  return (
    <Step
      title={`Go to ${name}’s computer`}
      text="Only someone at that computer can let you back in."
      onBack={onBack}
      isBusy={use.isPending}
    >
      <form className="form-stack" noValidate onSubmit={submit}>
        <div className="pairing">
          <Part icon="computer">
            <strong>
              Open {SERVER.name}
              {server && ` on ${server.label}`}
            </strong>
            <span className="muted">Choose “Let an owner back in”.</span>
            {SERVER.commands && (
              <p className="field-hint">
                Without a screen, run <code className="nowrap">moneymap-server recover</code>.
              </p>
            )}
          </Part>
          <Part icon="key">
            <Field label="Enter the code it shows" error={problem} isAnnounced>
              {(field) => (
                <CodeInput
                  {...field}
                  length={RECOVERY_CODE_LENGTH}
                  value={code}
                  isFound={false}
                  isWrong={code.length === RECOVERY_CODE_LENGTH && problem !== undefined}
                  isReadOnly={use.isPending}
                  onType={(next) => {
                    setCode(next);
                    setProblem(undefined);
                  }}
                />
              )}
            </Field>
          </Part>
        </div>
        <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={use.isPending}>
          {use.isPending ? "Opening…" : `Open ${name}`}
        </button>
      </form>
    </Step>
  );
}
