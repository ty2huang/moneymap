import {
  PAIRING_CODE_LENGTH,
  PAIRING_LOOKUP_TIMEOUT_MS,
  pairingCodeProblem,
} from "@moneymap/client/cloud/moving";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { households } from "./api";

type Problems = { [field in "code" | "name"]?: string | undefined };

// The code that a computer shows, and a name for that computer.
export function usePairing() {
  const [code, setCode] = useState("");
  // Until then, the computer goes by its own name.
  const [typedName, setTypedName] = useState<string>();
  const [problems, setProblems] = useState<Problems>({});
  const check = useMutation({
    mutationFn: (typed: string) =>
      households.checkPairingCode({ code: typed }, { timeoutMs: PAIRING_LOOKUP_TIMEOUT_MS }),
  });

  // Shows what's wrong with the code, if that's what the error is about.
  function explain(error: unknown): boolean {
    const text = pairingCodeProblem(error);
    if (text) setProblems((now) => ({ ...now, code: text }));
    return text !== undefined;
  }
  // These callbacks aren't called for a code that has been replaced since, unlike the ones in useMutation.
  const look = (typed: string) =>
    check.mutate(typed, { onSuccess: () => setProblems({}), onError: explain });

  const isWhole = code.length === PAIRING_CODE_LENGTH;
  const name = typedName ?? check.data?.computerName ?? "";
  return {
    code,
    name,
    problems,
    isLooking: check.isPending,
    // Whether there's a computer to name.
    isFound: isWhole && !problems.code && !check.isPending,
    explain,
    request: { pairingCode: code, serverLabel: name.trim() },
    typeName(text: string) {
      setTypedName(text);
      setProblems((now) => ({ ...now, name: undefined }));
    },
    typeCode(next: string) {
      if (next === code) return;
      setCode(next);
      setProblems((now) => ({ ...now, code: undefined }));
      check.reset();
      if (next.length === PAIRING_CODE_LENGTH) look(next);
    },
    // Shows what's missing.
    isComplete(): boolean {
      if (isWhole && problems.code) {
        look(code);
        return false;
      }
      const found: Problems = {
        code: isWhole ? undefined : `Enter the ${PAIRING_CODE_LENGTH}-character code it shows.`,
        name: isWhole && !name.trim() ? "Give the computer a name." : undefined,
      };
      setProblems(found);
      return !found.code && !found.name;
    },
  };
}
