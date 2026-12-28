import { momentText, reasonText } from "@moneymap/client/backups/times";
import { ago } from "@moneymap/client/lib/dates";
import type { Backup } from "@moneymap/contract/home";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { useHouseholdClock } from "../household/household";
import { Button, ButtonRow, TextLink } from "../ui/Button";
import { Rows } from "../ui/Card";
import { OptionRow, Sheet, SheetBody } from "../ui/Sheet";
import { Txt } from "../ui/Txt";
import { colors } from "../ui/theme";
import { madeAt } from "./BackupResult";
import { useBackupList } from "./useBackups";

interface Props {
  onRestore: (backup: Backup) => void;
  onClose: () => void;
}

export function RestoreSheet({ onRestore, onClose }: Props) {
  const { data: list, isError } = useBackupList();
  const { clock } = useHouseholdClock();
  const [chosen, setChosen] = useState<Backup>();
  const [showsAll, setShowsAll] = useState(false);
  const backups = list?.backups ?? [];
  const backup = chosen ?? backups[0];
  const shown = showsAll ? backups : backups.slice(0, 1);
  return (
    <Sheet title="Restore a backup" onClose={onClose}>
      <SheetBody>
        {!list && (
          <Txt color={colors.text2}>
            {isError ? "The server couldn’t list its backups. Try again." : "Looking for backups…"}
          </Txt>
        )}
        {list?.folderMissing && (
          <Txt color={colors.warning}>
            The backup folder can’t be opened, or its drive isn’t connected.
            {backups.length > 0 && " Newer backups may be missing here."}
          </Txt>
        )}
        {list && !list.folderMissing && !backups.length && (
          <Txt color={colors.text2}>There are no backups yet.</Txt>
        )}
        {shown.length > 0 && (
          <Rows inset={20}>
            {shown.map((one, i) => (
              <OptionRow
                key={one.id}
                option={{
                  key: one.id,
                  label: momentText(madeAt(one), clock),
                  text: [i === 0 && "Latest", reasonText(one), ago(madeAt(one))]
                    .filter(Boolean)
                    .join(" · "),
                }}
                isChosen={one.id === backup?.id}
                onPress={() => setChosen(one)}
              />
            ))}
          </Rows>
        )}
        {!showsAll && backups.length > 1 && (
          <View style={styles.older}>
            <TextLink label="Choose an older one" onPress={() => setShowsAll(true)} />
          </View>
        )}
        {backup && (
          <>
            <Txt color={colors.text2}>
              Everyone’s records go back to how they were then. Anything added, changed or deleted
              since is undone. The current records are backed up first.
            </Txt>
            <ButtonRow>
              <Button
                label="Replace and restore"
                look="danger"
                onPress={() => {
                  onClose();
                  onRestore(backup);
                }}
              />
            </ButtonRow>
          </>
        )}
      </SheetBody>
    </Sheet>
  );
}

const styles = StyleSheet.create({ older: { alignItems: "center" } });
