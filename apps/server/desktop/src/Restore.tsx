import { type InspectBackupResponse, Problem_Kind } from "@moneymap/contract/control";
import { Dialog, Field } from "@moneymap/web/ui/Dialog";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { errorText, problemOf, server } from "./api";
import { pickBackup } from "./desktop";
import { moment } from "./moment";
import { useBackupChange } from "./useStatus";

interface Props {
  folder: string;
  timeZone: string;
  onClose: () => void;
}

export function Restore({ folder, timeZone, onClose }: Props) {
  const [path, setPath] = useState("");
  const [recoveryKey, setRecoveryKey] = useState("");
  const pick = useMutation({
    mutationFn: () => pickBackup(folder),
    onSuccess: (file) => file && choose(file),
  });
  const inspect = useMutation({
    mutationFn: (backup: { path: string; recoveryKey: string }) => server.inspectBackup(backup),
  });
  const restore = useBackupChange((backup: { path: string; recoveryKey: string }) =>
    server.restoreBackup(backup),
  );

  const choose = (chosen: string) => {
    setPath(chosen);
    setRecoveryKey("");
    inspect.mutate({ path: chosen, recoveryKey: "" });
  };

  if (restore.isSuccess)
    return (
      <Dialog title="Restored" size="sm" onClose={onClose}>
        <p>
          Your household’s records are back to how they were in the backup. Open apps load them by
          themselves.
        </p>
      </Dialog>
    );
  if (inspect.data)
    return (
      <Dialog
        title="Replace your records?"
        submitLabel={restore.isPending ? "Restoring…" : "Replace and restore"}
        isDanger
        onSubmit={() => !restore.isPending && restore.mutate({ path, recoveryKey })}
        onClose={onClose}
      >
        <Contents backup={inspect.data} timeZone={timeZone} />
        <p>
          This replaces the records that everyone in your household sees now. The current ones are
          backed up first, so you can go back.
        </p>
        {restore.error && (
          <p className="problem" role="alert">
            {errorText(restore.error)}
          </p>
        )}
      </Dialog>
    );

  const kind = inspect.error ? problemOf(inspect.error) : undefined;
  if (kind === Problem_Kind.WRONG_KEY || kind === Problem_Kind.BAD_KEY || recoveryKey)
    return (
      <Dialog
        title="Recovery key needed"
        submitLabel={inspect.isPending ? "Checking…" : "Open backup"}
        onSubmit={() => !inspect.isPending && inspect.mutate({ path, recoveryKey })}
        onClose={onClose}
      >
        <Field
          label="Recovery key"
          hint="This backup was made with another key, such as the one from your old computer."
          error={
            inspect.error && inspect.variables.recoveryKey ? errorText(inspect.error) : undefined
          }
        >
          {(field) => (
            <textarea
              {...field}
              className="input recovery-key-input"
              rows={3}
              spellCheck={false}
              autoComplete="off"
              value={recoveryKey}
              onChange={({ target }) => setRecoveryKey(target.value)}
            />
          )}
        </Field>
      </Dialog>
    );
  return (
    <Dialog title="Restore a backup" onClose={onClose}>
      <BackupList timeZone={timeZone} isDisabled={inspect.isPending} onChoose={choose} />
      <button
        type="button"
        className="btn btn-secondary btn-sm"
        disabled={inspect.isPending || pick.isPending}
        onClick={() => pick.mutate()}
      >
        Choose a file…
      </button>
      {inspect.error && (
        <p className="problem" role="alert">
          {errorText(inspect.error)}
        </p>
      )}
    </Dialog>
  );
}

const count = (many: bigint, one: string) =>
  `${many.toLocaleString("en-CA")} ${one}${many === 1n ? "" : "s"}`;

function Contents({ backup, timeZone }: { backup: InspectBackupResponse; timeZone: string }) {
  return (
    <p>
      The backup has <b>{count(backup.accounts, "account")}</b> and{" "}
      <b>{count(backup.transactions, "transaction")}</b>.
      {backup.lastChangeAt &&
        ` The last change in it was ${moment(backup.lastChangeAt, timeZone)}.`}
    </p>
  );
}

interface ListProps {
  timeZone: string;
  isDisabled: boolean;
  onChoose: (path: string) => void;
}

function BackupList({ timeZone, isDisabled, onChoose }: ListProps) {
  const { data, error } = useQuery({
    queryKey: ["backups"],
    queryFn: ({ signal }) => server.listBackups({}, { signal }),
  });
  if (error)
    return (
      <p className="problem" role="alert">
        {errorText(error)}
      </p>
    );
  if (data?.backups.length === 0) return <p>There are no backups in your backup folder yet.</p>;
  return (
    <ul className="backup-list">
      {data?.backups.map(({ path, madeAt, sizeBytes }) => (
        <li key={path}>
          <button type="button" disabled={isDisabled} onClick={() => onChoose(path)}>
            <span>{madeAt && moment(madeAt, timeZone)}</span>
            <span className="muted">{(Number(sizeBytes) / 1e6).toFixed(1)} MB</span>
          </button>
        </li>
      ))}
    </ul>
  );
}
