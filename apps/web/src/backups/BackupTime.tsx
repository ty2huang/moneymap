import { timestampDate } from "@bufbuild/protobuf/wkt";
import { momentText } from "@moneymap/client/backups/times";
import type { Backup } from "@moneymap/contract/home";
import { useHouseholdClock } from "../app/household";

// The server always sends it.
export const madeAt = ({ madeAt }: Backup) => (madeAt ? timestampDate(madeAt) : new Date(0));

export function BackupTime({ backup }: { backup: Backup }) {
  const { clock } = useHouseholdClock();
  return <b>{momentText(madeAt(backup), clock)}</b>;
}
