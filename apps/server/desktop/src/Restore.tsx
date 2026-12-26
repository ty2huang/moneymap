import { reasonText } from "@moneymap/client/backups/times";
import { type Backup, type InspectBackupResponse, Problem_Kind } from "@moneymap/contract/control";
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
  const [isOtherHousehold, setIsOtherHousehold] = useState(false);
  const inspect = useMutation({
    mutationFn: (backup: { path: string; recoveryKey: string }) => server.inspectBackup(backup),
  });
  const restore = useBackupChange((backup: { path: string; recoveryKey: string }) =>
    server.restoreBackup(backup),
  );

  const choose = (chosen: string) => {
    setPath(chosen);
    setRecoveryKey("");
    inspect.mutate(
      { path: chosen, recoveryKey: "" },
      {
        onError: (error) => setIsOtherHousehold(problemOf(error) === Problem_Kind.OTHER_HOUSEHOLD),
      },
    );
  };

  if (restore.isSuccess)
    return (
      <Dialog title="Restored" size="sm" onClose={onClose}>
        <p>
          {inspect.data?.otherHousehold
            ? "Your household now has the records from the backup."
            : "Your household’s records are back to how they were in the backup."}{" "}
          Open apps load them by themselves.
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
          This replaces the records that everyone in your household sees now. Any that are here now
          are backed up first, so you can go back.
        </p>
        {restore.error && (
          <p className="problem" role="alert">
            {errorText(restore.error)}
          </p>
        )}
      </Dialog>
    );

  const kind = inspect.error ? problemOf(inspect.error) : undefined;
  const isKeyNeeded =
    kind === Problem_Kind.WRONG_KEY ||
    kind === Problem_Kind.BAD_KEY ||
    kind === Problem_Kind.OTHER_HOUSEHOLD;
  if (isKeyNeeded || recoveryKey)
    return (
      <Dialog
        title="Recovery key needed"
        submitLabel={inspect.isPending ? "Checking…" : "Open backup"}
        onSubmit={() => !inspect.isPending && inspect.mutate({ path, recoveryKey })}
        onClose={onClose}
      >
        <Field
          label="Recovery key"
          hint={
            isOtherHousehold
              ? "This backup is from another household. To use its records in this one, enter its recovery key."
              : "This backup was made with another key, such as the one from your old computer."
          }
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
    <PickBackup
      folder={folder}
      timeZone={timeZone}
      isBusy={inspect.isPending}
      error={inspect.error}
      onPick={choose}
      onClose={onClose}
    />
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
      {backup.otherHousehold &&
        ` It’s from another household. Yours keeps its members, roles and recovery key, but gets the backup’s time zone and main currency (${backup.currency}).`}
    </p>
  );
}

interface PickProps extends Props {
  isBusy: boolean;
  error: Error | null;
  onPick: (path: string) => void;
}

function PickBackup({ folder, timeZone, isBusy, error, onPick, onClose }: PickProps) {
  const [isOlder, setIsOlder] = useState(false);
  const { data, error: listError } = useQuery({
    queryKey: ["backups"],
    queryFn: ({ signal }) => server.listBackups({}, { signal }),
  });
  const pick = useMutation({ mutationFn: () => pickBackup(folder) });
  const pickFile = () => pick.mutate(undefined, { onSuccess: (file) => file && onPick(file) });
  const choose = (path: string) => {
    pick.reset();
    onPick(path);
  };
  const backups = data?.backups ?? [];
  const [latest] = backups;
  const reason = latest && reasonText(latest);
  const isLatest = latest && !isOlder;
  const problem = pick.error ?? error ?? listError;
  return (
    <Dialog
      title="Restore a backup"
      submitLabel={isLatest ? (isBusy ? "Opening…" : "Restore the latest") : undefined}
      onSubmit={() => isLatest && !isBusy && choose(latest.path)}
      onClose={onClose}
    >
      {isLatest && (
        <>
          <p>
            The latest backup is from <b>{latest.madeAt && moment(latest.madeAt, timeZone)}</b>
            {reason && `, ${reason.toLowerCase()}`}.
          </p>
          <button
            type="button"
            className="link-subtle"
            disabled={isBusy}
            onClick={() => setIsOlder(true)}
          >
            Choose an older one
          </button>
        </>
      )}
      {!isLatest && (
        <>
          {backups.length > 1 ? (
            <BackupList
              backups={backups}
              timeZone={timeZone}
              isDisabled={isBusy}
              onChoose={choose}
            />
          ) : (
            data && <p>There are no {latest && "older "}backups in your backup folder.</p>
          )}
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={isBusy || pick.isPending}
            onClick={pickFile}
          >
            Choose a file…
          </button>
        </>
      )}
      {problem && (
        <p className="problem" role="alert">
          {errorText(problem)}
        </p>
      )}
    </Dialog>
  );
}

interface ListProps {
  backups: Backup[];
  timeZone: string;
  isDisabled: boolean;
  onChoose: (path: string) => void;
}

const BackupList = ({ backups, timeZone, isDisabled, onChoose }: ListProps) => (
  <ul className="backup-list">
    {backups.map((backup, i) => {
      const { path, madeAt, sizeBytes } = backup;
      const hint = [i === 0 && "Latest", reasonText(backup)].filter(Boolean).join(" · ");
      return (
        <li key={path}>
          <button type="button" disabled={isDisabled} onClick={() => onChoose(path)}>
            <span>
              {madeAt && moment(madeAt, timeZone)}
              {hint && <small className="muted">{hint}</small>}
            </span>
            <span className="muted">{sizeText(Number(sizeBytes))}</span>
          </button>
        </li>
      );
    })}
  </ul>
);

const sizeText = (bytes: number) =>
  bytes < 1e6 ? `${Math.ceil(bytes / 1e3)} KB` : `${(bytes / 1e6).toFixed(1)} MB`;
