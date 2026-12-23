import { Code } from "@connectrpc/connect";
import type { GetMeResponse } from "@moneymap/contract/cloud";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type SubmitEvent, useState } from "react";
import { Field } from "../ui/Dialog";
import { toast } from "../ui/toast";
import { codeOf, households, MAX_NAME } from "./api";

const SETUP_PAGE = "http://localhost:47821";
const CODE_LENGTH = 6;

type Errors = { [field in "name" | "code" | "label"]?: string };

const CODE_ERRORS: Partial<Record<Code, string>> = {
  [Code.NotFound]: "No computer shows this code. Check it, or use the new one if it changed.",
  [Code.ResourceExhausted]: "That’s too many tries. Wait a minute, then try again.",
};

interface Props {
  placeholder: string;
  onCreated: (householdId: string) => void;
}

export function CreateHousehold({ placeholder, onCreated }: Props) {
  const queries = useQueryClient();
  const [name, setName] = useState("");
  const [currency, setCurrency] = useState("CAD");
  const [code, setCode] = useState("");
  const [label, setLabel] = useState("");
  const [errors, setErrors] = useState<Errors>({});

  const check = useMutation({
    mutationFn: (typed: string) => households.checkPairingCode({ code: typed }),
    onSuccess: ({ computerName }) => setLabel((now) => now || computerName),
    onError(error) {
      const text = CODE_ERRORS[codeOf(error)];
      if (text) setErrors((now) => ({ ...now, code: text }));
    },
  });
  const me = () => queries.getQueryData<GetMeResponse>(["me"]);
  const make = useMutation({
    onMutate: () => new Set(me()?.households.map(({ id }) => id)),
    mutationFn: () =>
      households.createHousehold({
        name: name.trim(),
        currency,
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        pairingCode: code,
        serverLabel: label.trim(),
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
      const text = CODE_ERRORS[codeOf(error)];
      if (text) setErrors({ code: text });
      else
        toast("The household couldn’t be created. Check your connection and try again.", "error");
      // It may have been created before the error.
      await queries.invalidateQueries({ queryKey: ["me"] });
      const created = me()?.households.find(
        (household) => !before?.has(household.id) && household.name === name.trim(),
      );
      if (created) onCreated(created.id);
    },
  });

  function typeCode(typed: string) {
    const next = typed
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, "")
      .slice(0, CODE_LENGTH);
    if (next === code) return;
    setCode(next);
    setErrors(({ code: _, ...others }) => others);
    if (next.length === CODE_LENGTH) check.mutate(next);
  }

  function submit(e: SubmitEvent) {
    e.preventDefault();
    const found: Errors = {
      ...(!name.trim() && { name: "Give your household a name." }),
      ...(code.length !== CODE_LENGTH && { code: "Type the 6 letters and numbers it shows." }),
      ...(!label.trim() && { label: "Give the computer a name." }),
    };
    setErrors(found);
    if (!Object.keys(found).length) make.mutate();
  }

  return (
    <form className="form-stack" noValidate onSubmit={submit}>
      <Field label="Household name" error={errors.name}>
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
          On a computer at home that stays on.{" "}
          <a href="/download" target="_blank" rel="noopener">
            Install MoneyMap Server
          </a>{" "}
          on it, then open{" "}
          <a href={SETUP_PAGE} target="_blank" rel="noopener">
            localhost:47821
          </a>{" "}
          there to see its pairing code.
        </p>
      </div>
      <Field label="Pairing code" error={errors.code}>
        {(field) => (
          <input
            {...field}
            className="input input-code"
            autoComplete="off"
            spellCheck={false}
            placeholder="ABC234"
            value={code}
            onChange={(e) => typeCode(e.target.value)}
          />
        )}
      </Field>
      <Field label="Name for that computer" error={errors.label}>
        {(field) => (
          <input
            {...field}
            className="input"
            maxLength={MAX_NAME}
            placeholder="Office PC"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
          />
        )}
      </Field>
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
