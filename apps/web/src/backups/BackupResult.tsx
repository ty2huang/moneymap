import { Dialog } from "../ui/Dialog";
import { useLatestBackUp } from "./useBackups";

// Says how "Back up now" went, also to someone who has gone to another page since.
export function BackupResult() {
  const { latest, forget } = useLatestBackUp();
  if (!latest || latest.status === "idle" || latest.status === "pending") return null;
  const { task, problem, isNothingSaved } = latest;
  const title = isNothingSaved
    ? "Nothing to back up"
    : problem
      ? "Backup failed"
      : task?.unchanged
        ? "Already backed up"
        : "Backup successful";
  return (
    <Dialog title={title} size="sm" cancelLabel="OK" onClose={forget}>
      <p className="confirm-text">
        {problem ??
          (task?.unchanged
            ? "Nothing has changed since the last backup, so no new one was made."
            : "Your household’s records are backed up.")}
      </p>
    </Dialog>
  );
}
