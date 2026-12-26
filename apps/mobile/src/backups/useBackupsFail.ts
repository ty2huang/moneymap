import { useHousehold } from "../household/household";
import { useServerStatus } from "./useBackups";

// Whether to warn this person about it, because only owners can do something.
export function useBackupsFail(): boolean {
  const { me } = useHousehold();
  const { data } = useServerStatus();
  return me.role === "owner" && data?.backupFailing === true;
}
