import { useMutation, useQuery } from "@tanstack/react-query";
import { errorText, server } from "./api";
import { copy, saveRecoveryKey } from "./desktop";
import { Screen } from "./Screen";
import { useBackupChange } from "./useStatus";

export function RecoveryKey({ isSaved, onBack }: { isSaved: boolean; onBack: () => void }) {
  const { data, error } = useQuery({
    queryKey: ["recovery-key"],
    queryFn: () => server.getRecoveryKey({}),
    // Restoring a backup can change it.
    gcTime: 0,
  });
  const copyKey = useMutation({ mutationFn: copy });
  const save = useMutation({ mutationFn: saveRecoveryKey });
  const confirm = useBackupChange(() => server.confirmRecoveryKey({}));
  const failed = error ?? copyKey.error ?? save.error ?? confirm.error;
  return (
    <Screen title="Recovery key" onBack={onBack}>
      <p>
        If this computer is lost, only this key opens your backups. Keep it in a password manager or
        on paper, away from the backups.
      </p>
      <output className="recovery-key">{data?.recoveryKey}</output>
      <div className="actions">
        <button
          type="button"
          className="btn btn-secondary"
          disabled={!data}
          onClick={() => data && copyKey.mutate(data.recoveryKey)}
        >
          {copyKey.isSuccess ? "Copied" : "Copy"}
        </button>
        <button
          type="button"
          className="btn btn-secondary"
          disabled={!data || save.isPending}
          onClick={() => save.mutate()}
        >
          {save.data ? "Saved" : "Save to a file…"}
        </button>
      </div>
      {failed && (
        <p className="problem" role="alert">
          {errorText(failed)}
        </p>
      )}
      {!isSaved && (
        <div className="screen-end">
          <button
            type="button"
            className="btn btn-primary btn-block"
            disabled={!data || confirm.isPending}
            onClick={() => confirm.mutate(undefined, { onSuccess: onBack })}
          >
            I’ve saved it
          </button>
        </div>
      )}
    </Screen>
  );
}
