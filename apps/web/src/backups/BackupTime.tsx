import { timestampDate } from "@bufbuild/protobuf/wkt";
import { momentText } from "@moneymap/client/backups/times";
import type { Backup } from "@moneymap/contract/home";

// The server always sends it.
export const madeAt = ({ madeAt }: Backup) => (madeAt ? timestampDate(madeAt) : new Date(0));

export const BackupTime = ({ backup }: { backup: Backup }) => <b>{momentText(madeAt(backup))}</b>;
