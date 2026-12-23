import { Code } from "@connectrpc/connect";
import type { User } from "@moneymap/contract/cloud";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type SubmitEvent, useState } from "react";
import { Avatar } from "../app/Avatar";
import { Brand } from "../app/Brand";
import { Field } from "../ui/Dialog";
import { Icon } from "../ui/Icon";
import { toast } from "../ui/toast";
import { codeOf, households } from "./api";
import { SignOut } from "./SignOut";

const SETUP_PAGE = "http://localhost:47821";
const CODE_LENGTH = 6;
const MAX_NAME = 80;

const lastWordOf = (name: string) => name.trim().split(/\s+/).at(-1) ?? "";
const firstWordOf = (name: string) => name.trim().split(/\s+/)[0] ?? "";

export function Onboarding({ user }: { user: User }) {
  return (
    <div className="onboard">
      <header className="onboard-top">
        <Brand />
        <div className="onboard-user">
          <Avatar person={{ userId: user.id, name: user.name, role: "viewer" }} size={28} />
          <span className="onboard-email">{user.email}</span>
          <SignOut />
        </div>
      </header>
      <main className="onboard-main">
        <div className="onboard-intro">
          <h1>Welcome, {firstWordOf(user.name)}</h1>
          <p>
            Everything here lives in a <strong>household</strong>: a shared space for accounts,
            assets and transactions. Its records are kept on a computer you choose.
          </p>
        </div>
        <section className="card onboard-card">
          <div className="onboard-icon">
            <Icon name="home" size={22} />
          </div>
          <h2>Create a household</h2>
          <p>You’ll be the owner.</p>
          <CreateHousehold placeholder={`The ${lastWordOf(user.name)} Household`} />
        </section>
        <p className="onboard-note">
          Joining someone else’s household with an invite code isn’t built yet.
        </p>
      </main>
    </div>
  );
}

type Errors = { [field in "name" | "code" | "label"]?: string };

const CODE_ERRORS: Partial<Record<Code, string>> = {
  [Code.NotFound]: "No computer shows this code. Check it, or use the new one if it changed.",
  [Code.ResourceExhausted]: "That’s too many tries. Wait a minute, then try again.",
};

function CreateHousehold({ placeholder }: { placeholder: string }) {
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
  const make = useMutation({
    mutationFn: () =>
      households.createHousehold({
        name: name.trim(),
        currency,
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        pairingCode: code,
        serverLabel: label.trim(),
      }),
    // Also after an error, because the household may have been created before it.
    onSettled: () => queries.invalidateQueries({ queryKey: ["me"] }),
    onError(error) {
      const text = CODE_ERRORS[codeOf(error)];
      if (text) setErrors({ code: text });
      else
        toast("The household couldn’t be created. Check your connection and try again.", "error");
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
