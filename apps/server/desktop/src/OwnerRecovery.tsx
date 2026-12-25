import { useMutation, useQuery } from "@tanstack/react-query";
import { errorText, server } from "./api";
import { Hero } from "./Hero";
import { Screen } from "./Screen";

const POLL_MS = 1500;

export const useOwnerRecovery = () =>
  useMutation({ mutationFn: () => server.startOwnerRecovery({}) });

interface Props {
  recovery: ReturnType<typeof useOwnerRecovery>;
  onBack: () => void;
}

export function OwnerRecovery({ recovery, onBack }: Props) {
  const code = recovery.data?.code;
  const { data } = useQuery({
    queryKey: ["owner-recovery", code],
    queryFn: ({ signal }) => server.getOwnerRecovery({}, { signal }),
    enabled: code !== undefined,
    refetchInterval: POLL_MS,
  });
  const minutes = Number(recovery.data?.lasts?.seconds ?? 0) / 60;

  if (data?.recovered) {
    return (
      <>
        <Hero mood="good" title={`${data.recovered} is back in`}>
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
        For an owner who lost all their devices. Sign in to MoneyMap on a new one and type this code
        there.
      </p>
      {recovery.error ? (
        <p className="problem" role="alert">
          {errorText(recovery.error)}
        </p>
      ) : data?.code === "" ? (
        <>
          <p role="status">The code no longer works.</p>
          <button
            type="button"
            className="btn btn-primary btn-block"
            disabled={recovery.isPending}
            onClick={() => recovery.mutate()}
          >
            Show a new code
          </button>
        </>
      ) : (
        code && (
          <>
            <output className="pairing-code" aria-label="Code">
              {code}
            </output>
            <div className="notes">
              <p>
                Whoever types it gets in as that owner, so keep it to yourself. It works for{" "}
                {minutes} minutes.
              </p>
            </div>
          </>
        )
      )}
    </Screen>
  );
}
