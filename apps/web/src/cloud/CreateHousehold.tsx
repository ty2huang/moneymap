import type { GetMeResponse } from "@moneymap/contract/cloud";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type SubmitEvent, useState } from "react";
import { Field } from "../ui/Dialog";
import { toast } from "../ui/toast";
import { households, MAX_NAME } from "./api";
import { PairingFields, PairingSteps, usePairing } from "./pairing";

interface Props {
  placeholder: string;
  onCreated: (householdId: string) => void;
}

export function CreateHousehold({ placeholder, onCreated }: Props) {
  const queries = useQueryClient();
  const [name, setName] = useState("");
  const [currency, setCurrency] = useState("CAD");
  const [isNameMissing, setIsNameMissing] = useState(false);
  const pairing = usePairing();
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
    async onError(error, _, before) {
      if (!pairing.explain(error))
        toast("The household couldn’t be created. Check your connection and try again.", "error");
      // It may have been created before the error.
      await queries.invalidateQueries({ queryKey: ["me"] });
      const created = me()?.households.find(
        (household) => !before?.has(household.id) && household.name === name.trim(),
      );
      if (created) onCreated(created.id);
    },
  });

  function submit(e: SubmitEvent) {
    e.preventDefault();
    setIsNameMissing(!name.trim());
    if (pairing.isComplete() && name.trim()) make.mutate();
  }

  return (
    <form className="form-stack" noValidate onSubmit={submit}>
      <Field
        label="Household name"
        error={isNameMissing ? "Give your household a name." : undefined}
      >
        {(field) => (
          <input
            {...field}
            className="input"
            maxLength={MAX_NAME}
            placeholder={placeholder}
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
      <div className="pairing-steps">
        <strong>Where should the records be kept?</strong>
        <p>
          On a computer at home that stays on. <PairingSteps />
        </p>
      </div>
      <PairingFields pairing={pairing} />
      <button
        type="submit"
        className="btn btn-primary btn-block"
        disabled={make.isPending || make.isSuccess}
      >
        {make.isPending || make.isSuccess ? "Creating…" : "Create household"}
      </button>
    </form>
  );
}
