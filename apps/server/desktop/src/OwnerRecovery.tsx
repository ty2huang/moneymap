import { useMutation, useQuery } from "@tanstack/react-query";
import { errorText, server } from "./api";
import { Hero } from "./Hero";
import { Screen, takeFocus } from "./Screen";

const POLL_MS = 1500;

export type Recovery = ReturnType<typeof useOwnerRecovery>;
export const useOwnerRecovery = () =>
  useMutation({ mutationFn: () => server.startOwnerRecovery({}) });

export function OwnerRecovery({ recovery, onBack }: { recovery: Recovery; onBack: () => void }) {
  const code = recovery.data?.code;
  const lastsMs = Number(recovery.data?.lasts?.seconds ?? 0) * 1000;
  const { data: now } = useQuery({
    queryKey: ["owner-recovery", code],
    queryFn: async ({ signal }) => {
      try {
        return await server.getOwnerRecovery({}, { signal });
      } catch (error) {
        if (Date.now() < recovery.submittedAt + lastsMs) throw error;
        return { code: "", recovered: "" };
      }
    },
    // Once it let someone in, that stays true, even after the server forgets.
    enabled: ({ state }) => code !== undefined && !state.data?.recovered,
    refetchInterval: POLL_MS,
  });

  // Someone can also make another one with the command line.
  const isOver = now !== undefined && now.code !== code;
  if (now?.recovered && !isOver) {
    return (
      <>
        <Hero mood="good" title={`${now.recovered} is back in`} isFocused>
          Their old devices can’t open your records any more.
        </Hero>
        <button type="button" className="btn btn-primary btn-block" onClick={onBack}>
          Done
        </button>
      </>
    );
  }
  return (
    <Screen title="Let an owner back in" onBack={onBack}>
      <p>
        For an owner who lost all their devices. Sign in to MoneyMap on a new one, choose “I’ve lost
        all my other devices” and type this code there.
      </p>
      {code && !isOver ? (
        <>
          <output className="pairing-code" aria-label="Code" tabIndex={-1} ref={takeFocus}>
            {code}
          </output>
          <div className="notes">
            <p>
              Whoever types it gets in as that owner, so keep it to yourself. It works for{" "}
              {lastsMs / 60_000} minutes.
            </p>
          </div>
        </>
      ) : (
        <>
          {recovery.error && (
            <p className="problem" role="alert">
              {errorText(recovery.error)}
            </p>
          )}
          {isOver && (
            <p tabIndex={-1} ref={takeFocus}>
              The code no longer works.
            </p>
          )}
          <button
            type="button"
            className="btn btn-primary btn-block"
            aria-disabled={recovery.isPending}
            onClick={() => !recovery.isPending && recovery.mutate()}
          >
            {recovery.isPending ? "Making a code…" : "Show a new code"}
          </button>
        </>
      )}
    </Screen>
  );
}
