import { useHouseholdState } from "../app/household";
import { Icon } from "../ui/Icon";
import { useServerStatus } from "./serverStatus";

export function BackupAlert() {
  const isOwner = useHouseholdState((s) => s.role === "owner");
  const { data } = useServerStatus();
  if (!isOwner || !data?.backupFailing) return null;
  const text = "Backups aren’t working";
  return (
    <span className="nav-alert" role="img" aria-label={text} title={text}>
      <Icon name="alert" size={16} />
    </span>
  );
}
