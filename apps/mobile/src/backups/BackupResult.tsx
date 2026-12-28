import { timestampDate } from "@bufbuild/protobuf/wkt";
import { resultOf } from "@moneymap/client/backups/result";
import { momentText, reasonText } from "@moneymap/client/backups/times";
import type { Clock } from "@moneymap/client/lib/dates";
import type { Backup, ServerStatus } from "@moneymap/contract/home";
import { useHouseholdClock } from "../household/household";
import { Button, ButtonRow } from "../ui/Button";
import { Sheet, SheetBody } from "../ui/Sheet";
import { Txt } from "../ui/Txt";
import { colors } from "../ui/theme";
import { useLatestTask } from "./useBackups";

// The server always sends when it was made.
export const madeAt = ({ madeAt }: Backup) => (madeAt ? timestampDate(madeAt) : new Date(0));

// Says how a backup or restore went, also to someone who has gone to another page since.
export function BackupResult() {
  const { latest, forget } = useLatestTask();
  const { clock } = useHouseholdClock();
  if (!latest || latest.isPending) return null;
  const { title, text } = resultOf(latest);
  const { restored, status } = latest;
  return (
    <Sheet title={title} onClose={forget}>
      <SheetBody>
        <Txt color={colors.text2}>
          {text ?? (restored && status && restoredText(restored, status, clock))}
        </Txt>
        <ButtonRow>
          <Button label="OK" onPress={forget} />
        </ButtonRow>
      </SheetBody>
    </Sheet>
  );
}

function restoredText(backup: Backup, { backupTask }: ServerStatus, clock: Clock): string {
  const text = `Everyone’s records are back to how they were at ${momentText(madeAt(backup), clock)}.`;
  const replaced = backupTask?.replaced;
  if (!replaced || replaced.id === backup.id) return text;
  const reason = reasonText(replaced);
  return `${text} To undo this, restore the backup from ${momentText(madeAt(replaced), clock)}${reason ? ` that says “${reason}”` : ""}.`;
}
