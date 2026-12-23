import type { GetMeResponse, User } from "@moneymap/contract/cloud";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type SubmitEvent, useRef, useState } from "react";
import { Dialog, Field } from "../ui/Dialog";
import { toast } from "../ui/toast";
import { households, MAX_NAME } from "./api";
import { PairingFields, usePairing } from "./pairing";

type OnCreated = (householdId: string) => void;

function useNewHousehold(onCreated: OnCreated) {
  const queries = useQueryClient();
  const [name, setName] = useState("");
  const [currency, setCurrency] = useState("CAD");
  const [isNameMissing, setIsNameMissing] = useState(false);
  const pairing = usePairing();
  const isClosed = useRef(false);
  const me = () => queries.getQueryData<GetMeResponse>(["me"]);
  const make = useMutation({
    onMutate: () => new Set(me()?.households.map(({ id }) => id)),
    mutationFn: () =>
      households.createHousehold({
        name: name.trim(),
        currency,
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        ...pairing.request,
      }),
    onSuccess({ household }) {
      if (!household) return;
      // It can only be opened once it's among the person's households.
      queries.setQueryData<GetMeResponse>(
        ["me"],
        (now) => now && { ...now, households: [...now.households, household] },
      );
      onCreated(household.id);
      void queries.invalidateQueries({ queryKey: ["me"] });
    },
    onError(error, _, before) {
      if (!pairing.explain(error))
        toast("The household couldn’t be created. Check your connection and try again.", "error");
      // It may have been created before the error. Not returned, because the form would stay busy for as long as the cloud
      // can't be reached.
      void queries.invalidateQueries({ queryKey: ["me"] }).then(() => {
        const created = me()?.households.find(
          (household) => !before?.has(household.id) && household.name === name.trim(),
        );
        if (created && !isClosed.current) onCreated(created.id);
      });
    },
  });

  return {
    pairing,
    name,
    setName,
    currency,
    setCurrency,
    isNameMissing,
    isBusy: make.isPending || make.isSuccess,
    // From then on, nothing opens by itself.
    close() {
      isClosed.current = true;
    },
    submit() {
      setIsNameMissing(!name.trim());
      if (pairing.isComplete() && name.trim()) make.mutate();
    },
  };
}

function Fields({ made, user }: { made: ReturnType<typeof useNewHousehold>; user: User }) {
  const { pairing, name, setName, currency, setCurrency, isNameMissing } = made;
  return (
    <>
      <Field
        label="Household name"
        error={isNameMissing ? "Give your household a name." : undefined}
      >
        {(field) => (
          <input
            {...field}
            className="input"
            maxLength={MAX_NAME}
            placeholder={`e.g. The ${user.name.trim().split(/\s+/).at(-1)} Household`}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        )}
      </Field>
      <Field label="Main currency" hint="Totals are shown in this currency. It can’t be changed.">
        {(field) => (
          <select
            {...field}
            className="select"
            value={currency}
            onChange={(e) => setCurrency(e.target.value)}
          >
            <option value="CAD">CAD — Canadian dollar</option>
            <option value="USD">USD — US dollar</option>
          </select>
        )}
      </Field>
      <PairingFields pairing={pairing} />
    </>
  );
}

interface Props {
  user: User;
  onCreated: OnCreated;
}

export function CreateHousehold({ user, onCreated }: Props) {
  const made = useNewHousehold(onCreated);
  const submit = (e: SubmitEvent) => {
    e.preventDefault();
    made.submit();
  };
  return (
    <form className="form-stack" noValidate onSubmit={submit}>
      <Fields made={made} user={user} />
      <button type="submit" className="btn btn-primary btn-block" disabled={made.isBusy}>
        {made.isBusy ? "Creating…" : "Create household"}
      </button>
    </form>
  );
}

interface DialogProps extends Props {
  onClose: () => void;
  returnFocus: () => HTMLElement | null;
}

export function CreateHouseholdDialog({ user, onCreated, onClose, returnFocus }: DialogProps) {
  const made = useNewHousehold(onCreated);
  return (
    <Dialog
      title="Create a household"
      size="sm"
      submitLabel={made.isBusy ? "Creating…" : "Create household"}
      isBusy={made.isBusy}
      onSubmit={made.submit}
      onClose={() => {
        made.close();
        onClose();
      }}
      returnFocus={returnFocus}
    >
      <div className="form-stack">
        <Fields made={made} user={user} />
      </div>
    </Dialog>
  );
}
