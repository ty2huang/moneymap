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
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { queries } from "../device/queries";
import { Button, ButtonRow } from "../ui/Button";
import { CodeField } from "../ui/CodeField";
import { Txt } from "../ui/Txt";
import { toast } from "../ui/toast";
import { accessTokens } from "./api";
import { knownServers } from "./knownServers";
import { untilSignedOut } from "./session";
import { useLinked } from "./useDevices";

// How long the cloud can take to hear from the household's computer.
const HEARS_WITHIN_MS = 20_000;

// The code shows that it's the right computer, which this phone may not know or know as another one.
const ANY_SERVER = { get: () => null, set() {} };

const isLetIn = (householdId: string) =>
  queries
    .getQueryData<GetMeResponse>(["me"])
    ?.households.some(({ id, needsInvite }) => id === householdId && !needsInvite);

interface Props {
  household: Household;
  onBusy: (isBusy: boolean) => void;
  // It isn't open yet if the cloud takes long to hear of it.
  onLetIn: (isOpen: boolean) => void;
}

// For an owner who lost their devices, and gets back in with a code from the household's computer.
export function UseComputer({ household: { id, name, server }, onBusy, onLetIn }: Props) {
  const { user, linked } = useLinked();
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
  const use = useMutation({
    async mutationFn() {
      const found = await access.get({ isRefused: false });
      const outcome = await recover(found, { code, personName: user.name });
      if (outcome === "recovered" && found.serverKey) {
        // They're let in either way. At worst, the phone asks if it's the right computer once it opens.
        try {
          knownServers.set(id, keyId(found.serverKey));
        } catch (error) {
          console.error("Couldn't remember the computer", error);
        }
      }
      return outcome;
    },
    onMutate: untilSignedOut,
    async onSuccess(outcome, _, isSignedIn) {
      if (outcome !== "recovered") {
        setProblem(RECOVERY_PROBLEMS[outcome]);
        if (outcome === "wrong-code") setCode("");
        return;
      }
      const endsAt = Date.now() + HEARS_WITHIN_MS;
      while (isSignedIn() && !isLetIn(id) && Date.now() < endsAt) {
        // Not awaited, because that would take for as long as the cloud can't be reached.
        void queries.invalidateQueries({ queryKey: ["me"] }, { cancelRefetch: false });
        await sleep(1000);
      }
      if (!isSignedIn()) return;
      const isOpen = isLetIn(id) ?? false;
      if (isOpen) toast(`You’re back in ${name}`);
      else toast(`${name}’s computer let you in. It shows here in a moment.`, "info");
      onLetIn(isOpen);
    },
    onError: (error) => setProblem(whyNoRecovery(error)),
    onSettled: () => onBusy(false),
  });
  const submit = () => {
    if (use.isPending) return;
    if (code.length === RECOVERY_CODE_LENGTH) {
      onBusy(true);
      use.mutate();
    } else setProblem(`Enter the ${RECOVERY_CODE_LENGTH} characters that it shows.`);
  };
  return (
    <>
      <Txt>
        Open MoneyMap Server{server && ` on ${server.label}`}, and choose “Let an owner back in”.
      </Txt>
      <CodeField
        label="Enter the code it shows"
        length={RECOVERY_CODE_LENGTH}
        value={code}
        error={problem}
        isReadOnly={use.isPending}
        onChange={(typed) => {
          setCode(typed);
          setProblem(undefined);
        }}
        onSubmit={submit}
      />
      <ButtonRow>
        <Button
          label={use.isPending ? "Opening…" : `Open ${name}`}
          isDisabled={use.isPending}
          onPress={submit}
        />
      </ButtonRow>
    </>
  );
}
