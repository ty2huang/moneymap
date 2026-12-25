import { Code } from "@connectrpc/connect";
import { codeOf } from "@moneymap/client/cloud/calls";
import type { IconName } from "@moneymap/client/look/icons";
import { useMutation } from "@tanstack/react-query";
import { type ReactNode, useId, useState } from "react";
import { DOWNLOAD_PAGE, SERVER } from "../download/server";
import { ComputerRules } from "../ui/ComputerRules";
import { Field } from "../ui/Dialog";
import { focusIfLost } from "../ui/focus";
import { Icon } from "../ui/Icon";
import { households, MAX_NAME } from "./api";
import { CodeInput } from "./CodeInput";

const CODE_LENGTH = 6;
// In milliseconds. After that, the person names the computer without it having been found.
const LOOKUP_TIMEOUT = 10_000;

const CODE_ERRORS: Partial<Record<Code, string>> = {
  [Code.NotFound]: "No computer shows this code. Check it, or use the new one if it changed.",
  [Code.ResourceExhausted]: "That’s too many tries. Wait a minute, then try again.",
};

type Errors = { [field in "code" | "label"]?: string };

// The code that a computer shows, and a name for that computer.
export function usePairing() {
  const [code, setCode] = useState("");
  // Until then, the computer goes by its own name.
  const [typedLabel, setTypedLabel] = useState<string>();
  const [errors, setErrors] = useState<Errors>({});

  // Shows what's wrong with the code, if that's what the error is about.
  function explain(error: unknown): boolean {
    const text = CODE_ERRORS[codeOf(error)];
    if (text) setErrors((now) => ({ ...now, code: text }));
    return !!text;
  }
  const check = useMutation({
    mutationFn: (typed: string) =>
      households.checkPairingCode({ code: typed }, { timeoutMs: LOOKUP_TIMEOUT }),
    // Without this, it would wait for the connection to come back.
    networkMode: "always",
  });
  // These callbacks aren't called for a code that has been replaced since, unlike the ones in useMutation.
  const look = (typed: string) =>
    check.mutate(typed, { onSuccess: () => setErrors({}), onError: explain });
  const label = typedLabel ?? check.data?.computerName ?? "";

  return {
    code,
    label,
    errors,
    isLooking: check.isPending,
    // Whether there's a computer to name.
    isFound: code.length === CODE_LENGTH && !errors.code && !check.isPending,
    isNaming: typedLabel !== undefined || !label,
    explain,
    request: { pairingCode: code, serverLabel: label.trim() },
    typeLabel: setTypedLabel,
    typeCode(next: string) {
      if (next === code) return;
      setCode(next);
      setErrors(({ code: _, ...others }) => others);
      check.reset();
      if (next.length === CODE_LENGTH) look(next);
    },
    // Shows what's missing.
    isComplete(): boolean {
      if (code.length === CODE_LENGTH && errors.code) {
        look(code);
        return false;
      }
      const found: Errors = {
        ...(code.length !== CODE_LENGTH && {
          code: `Enter the ${CODE_LENGTH}-character code ${SERVER.name} shows.`,
        }),
        ...(code.length === CODE_LENGTH && !label.trim() && { label: "Give the computer a name." }),
      };
      setErrors(found);
      return !Object.keys(found).length;
    },
  };
}

const WhereCodeShows = ({ id }: { id: string }) => (
  <p className="field-hint" id={id}>
    See it in the app, or at{" "}
    <a href={`http://${SERVER.setupPage}`} target="_blank" rel="noopener">
      {SERVER.setupPage}
    </a>{" "}
    on that computer.
    {SERVER.commands && (
      <>
        {" "}
        Without a screen, run <code className="nowrap">moneymap-server status</code>.
      </>
    )}
  </p>
);

interface FieldsProps {
  pairing: ReturnType<typeof usePairing>;
  // While they're being sent.
  isBusy: boolean;
}

export function PairingFields({ pairing, isBusy }: FieldsProps) {
  const whereId = useId();
  return (
    <div className="pairing">
      <ComputerRules />
      <Part icon="computer">
        <strong>Install {SERVER.name} on it</strong>
        <a className="btn btn-secondary" href={DOWNLOAD_PAGE} target="_blank" rel="noopener">
          Open download page <Icon name="external" size={16} />
        </a>
      </Part>
      <Part icon="key">
        <Field label="Enter the code it shows" error={pairing.errors.code}>
          {(field) => (
            <CodeInput
              {...field}
              aria-describedby={[field["aria-describedby"], whereId].filter(Boolean).join(" ")}
              length={CODE_LENGTH}
              value={pairing.code}
              isFound={pairing.isFound}
              isWrong={pairing.code.length === CODE_LENGTH && !!pairing.errors.code}
              isReadOnly={isBusy}
              onType={pairing.typeCode}
            />
          )}
        </Field>
        <WhereCodeShows id={whereId} />
        <Computer pairing={pairing} isBusy={isBusy} />
      </Part>
    </div>
  );
}

const Part = ({ icon, children }: { icon: IconName; children: ReactNode }) => (
  <div className="pairing-part">
    <span className="pairing-icon">
      <Icon name={icon} size={20} />
    </span>
    <div>{children}</div>
  </div>
);

function Computer({ pairing, isBusy }: FieldsProps) {
  const { label, errors, isFound, isLooking, isNaming, typeLabel } = pairing;
  if (isLooking) {
    return (
      <p className="field-hint" role="status">
        Looking for the computer…
      </p>
    );
  }
  if (!isFound) return null;
  if (isNaming) {
    return (
      <Field
        label="Computer name"
        hint="Only used in MoneyMap. It doesn’t rename the computer itself."
        error={errors.label}
      >
        {(field) => (
          <input
            {...field}
            ref={focusIfLost}
            className="input"
            autoComplete="off"
            maxLength={MAX_NAME}
            readOnly={isBusy}
            value={label}
            onChange={(e) => typeLabel(e.target.value)}
          />
        )}
      </Field>
    );
  }
  return (
    <div className="pairing-found">
      <Icon name="check" />
      <span role="status">
        <strong>{label}</strong> found
      </span>
      <button
        type="button"
        className="btn btn-ghost btn-sm"
        disabled={isBusy}
        onClick={() => typeLabel(label)}
      >
        Rename
      </button>
    </div>
  );
}
