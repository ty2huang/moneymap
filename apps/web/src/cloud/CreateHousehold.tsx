import type { GetMeResponse } from "@moneymap/contract/cloud";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type Ref, useRef, useState } from "react";
import { Dialog, Field } from "../ui/Dialog";
import { Segmented } from "../ui/Segmented";
import { toast } from "../ui/toast";
import { households, MAX_NAME } from "./api";
import { PairingFields, usePairing } from "./pairing";

const CURRENCIES = [
  { value: "CAD", label: "CAD" },
  { value: "USD", label: "USD" },
];

type OnCreated = (householdId: string) => void;

export function useNewHousehold(onCreated: OnCreated) {
  const queries = useQueryClient();
  const [name, setName] = useState("");
  const [currency, setCurrency] = useState("CAD");
  const [isNameMissing, setIsNameMissing] = useState(false);
  const pairing = usePairing();
  const isClosed = useRef(false);
  const me = () => queries.getQueryData<GetMeResponse>(["me"]);
  const make = useMutation({
    // Without this, it would wait for the connection to come back.
    networkMode: "always",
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

  // Shows that it's missing.
  function hasName(): boolean {
    setIsNameMissing(!name.trim());
    return !!name.trim();
  }

  return {
    pairing,
    name,
    setName,
    hasName,
    currency,
    setCurrency,
    isNameMissing,
    isBusy: make.isPending || make.isSuccess,
    // From then on, nothing opens by itself.
    close() {
      isClosed.current = true;
    },
    submit() {
      const isNamed = hasName();
      if (pairing.isComplete() && isNamed) make.mutate();
    },
  };
}

interface NameFieldsProps {
  made: ReturnType<typeof useNewHousehold>;
  nameRef?: Ref<HTMLInputElement>;
}

export const NameFields = ({ made, nameRef }: NameFieldsProps) => (
  <>
    <Field
      label="Household name"
      error={made.isNameMissing ? "Give your household a name." : undefined}
    >
      {(field) => (
        <input
          {...field}
          ref={nameRef}
          className="input"
          maxLength={MAX_NAME}
          placeholder="Maple Street"
          readOnly={made.isBusy}
          value={made.name}
          onChange={(e) => made.setName(e.target.value)}
        />
      )}
    </Field>
    <div className="field">
      <span className="field-label">Main currency</span>
      <Segmented
        label="Main currency"
        name="currency"
        options={CURRENCIES}
        value={made.currency}
        onChange={made.setCurrency}
        isDisabled={made.isBusy}
      />
      <p className="field-hint">Used for totals. Can’t be changed later.</p>
    </div>
  </>
);

interface DialogProps {
  onCreated: OnCreated;
  onClose: () => void;
  returnFocus: () => HTMLElement | null;
}

export function CreateHouseholdDialog({ onCreated, onClose, returnFocus }: DialogProps) {
  const made = useNewHousehold(onCreated);
  return (
    <Dialog
      title="Create a household"
      size="sm"
      submitLabel={made.isBusy ? "Creating…" : "Create household"}
      isBusy={made.isBusy}
      isWaiting={made.pairing.isLooking}
      onSubmit={made.submit}
      onClose={() => {
        made.close();
        onClose();
      }}
      returnFocus={returnFocus}
    >
      <div className="form-stack">
        <NameFields made={made} />
        <PairingFields pairing={made.pairing} isBusy={made.isBusy} />
      </div>
    </Dialog>
  );
}
