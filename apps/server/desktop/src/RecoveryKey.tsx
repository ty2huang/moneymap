import { Dialog } from "@moneymap/web/ui/Dialog";
import { useMutation, useQuery } from "@tanstack/react-query";
import { errorText, server } from "./api";
import { copy, saveRecoveryKey } from "./desktop";
import { useBackupChange } from "./useStatus";

export function RecoveryKey({ onClose }: { onClose: () => void }) {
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
    <Dialog
      title="Your recovery key"
      submitLabel="I’ve saved it"
      onSubmit={() => confirm.mutate(undefined, { onSuccess: onClose })}
      onClose={onClose}
    >
      <p>
        Your backups are encrypted, and a new computer needs this key to open them. Keep it in a
        password manager, or print it. Don’t keep it next to the backups: whoever has both can read
        your records.
      </p>
      <output className="recovery-key">{data?.recoveryKey}</output>
      <div className="actions">
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          disabled={!data}
          onClick={() => data && copyKey.mutate(data.recoveryKey)}
        >
          {copyKey.isSuccess ? "Copied" : "Copy"}
        </button>
        <button
          type="button"
          className="btn btn-secondary btn-sm"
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
    </Dialog>
  );
}
