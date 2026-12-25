import { timestampDate } from "@bufbuild/protobuf/wkt";
import type { Backup } from "@moneymap/contract/home";
import { momentText } from "./times";

// The server always sends it.
export const madeAt = ({ madeAt }: Backup) => (madeAt ? timestampDate(madeAt) : new Date(0));

export const BackupTime = ({ backup, timeZone }: { backup: Backup; timeZone: string }) => (
  <b>{momentText(madeAt(backup), timeZone)}</b>
);
