import { timestampDate } from "@bufbuild/protobuf/wkt";
import type { Backup, ListBackupsResponse } from "@moneymap/contract/home";
import { useId, useState } from "react";
import { ago } from "../lib/dates";
import { Dialog } from "../ui/Dialog";
import { momentText } from "./times";
import { useBackupList, useRestore } from "./useBackups";

interface Props {
  timeZone: string;
  onClose: () => void;
}

export function RestoreDialog({ timeZone, onClose }: Props) {
  const { data: list, isError } = useBackupList();
  const [chosen, setChosen] = useState<Backup>();
  const restore = useRestore();
  const backup = chosen ?? list?.backups[0];
  const when = backup && <b>{momentText(madeAt(backup), timeZone)}</b>;

  if (restore.isSuccess)
    return (
      <Dialog title="Backup restored" size="sm" onClose={onClose}>
        <p className="confirm-text">
          Everyone’s records are back to how they were at {when}.
          {restore.data.backupTask?.canUndo && " To undo this, restore the latest backup."}
        </p>
      </Dialog>
    );
  return (
    <Dialog
      title="Restore a backup"
      size="sm"
      submitLabel={backup && (restore.isPending ? "Restoring…" : "Replace and restore")}
      isDanger
      isBusy={restore.isPending}
      onSubmit={() => {
        if (!backup) return;
        setChosen(backup);
        restore.mutate(backup.id);
      }}
      onClose={onClose}
    >
      {list ? (
        <fieldset className="plain-fieldset form-stack" disabled={restore.isPending}>
          <Choices list={list} chosen={backup} timeZone={timeZone} onChoose={setChosen} />
          {backup && (
            <p className="confirm-text">
              Everyone’s records go back to how they were at {when}. Anything added, changed or
              deleted since is undone. The current records are backed up first.
            </p>
          )}
          {restore.isError && (
            <p className="field-error" role="alert">
              {restore.error.message}
            </p>
          )}
        </fieldset>
      ) : (
        <p className="confirm-text">
          {isError ? "The server couldn’t list its backups. Try again." : "Looking for backups…"}
        </p>
      )}
    </Dialog>
  );
}

// The server always sends it.
const madeAt = ({ madeAt }: Backup) => (madeAt ? timestampDate(madeAt) : new Date(0));

interface ChoicesProps {
  list: ListBackupsResponse;
  chosen: Backup | undefined;
  timeZone: string;
  onChoose: (backup: Backup) => void;
}

function Choices({ list: { backups, folderMissing }, chosen, timeZone, onChoose }: ChoicesProps) {
  const [showsAll, setShowsAll] = useState(false);
  const name = useId();
  const shown = showsAll ? backups : backups.slice(0, 1);
  return (
    <>
      {folderMissing && (
        <p className="fact-note is-late" role="alert">
          The backup folder can’t be opened, or its drive isn’t connected.
          {backups.length > 0 && " Newer backups may be missing here."}
        </p>
      )}
      {backups.length === 0 ? (
        !folderMissing && <p className="confirm-text">There are no backups yet.</p>
      ) : (
        <div className="backup-choices" role="radiogroup" aria-label="Backup">
          {shown.map((backup, i) => (
            <label key={backup.id}>
              <input
                type="radio"
                name={name}
                checked={backup.id === chosen?.id}
                onChange={() => onChoose(backup)}
              />
              <span>
                <b>{momentText(madeAt(backup), timeZone)}</b>
                <small>
                  {[
                    i === 0 && "Latest",
                    backup.beforeRestore && "Before a restore",
                    ago(madeAt(backup)),
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </small>
              </span>
            </label>
          ))}
        </div>
      )}
      {!showsAll && backups.length > 1 && (
        <button type="button" className="link-subtle" onClick={() => setShowsAll(true)}>
          Choose an older one
        </button>
      )}
    </>
  );
}
