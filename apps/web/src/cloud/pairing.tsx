import { Code } from "@connectrpc/connect";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { Field } from "../ui/Dialog";
import { codeOf, households, MAX_NAME } from "./api";

// Staging has a server of its own, which can be on the same computer as the real one.
const SETUP_PAGE = import.meta.env.VITE_SETUP_PAGE || "http://localhost:47821";
const CODE_LENGTH = 6;

const CODE_ERRORS: Partial<Record<Code, string>> = {
  [Code.NotFound]: "No computer shows this code. Check it, or use the new one if it changed.",
  [Code.ResourceExhausted]: "That’s too many tries. Wait a minute, then try again.",
};

type Errors = { [field in "code" | "label"]?: string };

// The code that a computer shows, and a name for that computer.
export function usePairing() {
  const [code, setCode] = useState("");
  const [label, setLabel] = useState("");
  const [errors, setErrors] = useState<Errors>({});

  // Shows what's wrong with the code, if that's what the error is about.
  function explain(error: unknown): boolean {
    const text = CODE_ERRORS[codeOf(error)];
    if (text) setErrors((now) => ({ ...now, code: text }));
    return !!text;
  }
  const check = useMutation({
    mutationFn: (typed: string) => households.checkPairingCode({ code: typed }),
    onSuccess({ computerName }) {
      setErrors({});
      setLabel((now) => now || computerName);
    },
    onError: explain,
  });

  return {
    code,
    label,
    errors,
    // Whether there's a computer to name.
    isFound: code.length === CODE_LENGTH && !errors.code,
    explain,
    request: { pairingCode: code, serverLabel: label.trim() },
    typeLabel: setLabel,
    typeCode(typed: string) {
      const next = typed
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, "")
        .slice(0, CODE_LENGTH);
      if (next === code) return;
      setCode(next);
      setErrors(({ code: _, ...others }) => others);
      if (next.length === CODE_LENGTH) check.mutate(next);
    },
    // Shows what's missing.
    isComplete(): boolean {
      if (code.length === CODE_LENGTH && errors.code) {
        if (!check.isPending) check.mutate(code);
        return false;
      }
      const found: Errors = {
        ...(code.length !== CODE_LENGTH && {
          code: "Enter the 6-character code MoneyMap Server shows.",
        }),
        ...(code.length === CODE_LENGTH && !label.trim() && { label: "Give the computer a name." }),
      };
      setErrors(found);
      return !Object.keys(found).length;
    },
  };
}

const HOW_TO_PAIR = (
  <>
    <a href="/download" target="_blank" rel="noopener">
      Install MoneyMap Server
    </a>{" "}
    on the computer that will keep this household’s records, open{" "}
    <a href={SETUP_PAGE} target="_blank" rel="noopener">
      {new URL(SETUP_PAGE).host}
    </a>{" "}
    there, and enter the code it shows.
  </>
);

export const PairingFields = ({ pairing }: { pairing: ReturnType<typeof usePairing> }) => (
  <>
    <Field label="Server pairing code" hint={HOW_TO_PAIR} error={pairing.errors.code}>
      {(field) => (
        <input
          {...field}
          className="input input-code"
          autoComplete="off"
          spellCheck={false}
          placeholder="XXXXXX"
          value={pairing.code}
          onChange={(e) => pairing.typeCode(e.target.value)}
        />
      )}
    </Field>
    {pairing.isFound && (
      <Field
        label="Computer name"
        hint="Only used in MoneyMap. It doesn’t rename the computer itself."
        error={pairing.errors.label}
      >
        {(field) => (
          <input
            {...field}
            className="input"
            autoComplete="off"
            maxLength={MAX_NAME}
            value={pairing.label}
            onChange={(e) => pairing.typeLabel(e.target.value)}
          />
        )}
      </Field>
    )}
  </>
);
