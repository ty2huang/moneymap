import { timestampDate } from "@bufbuild/protobuf/wkt";
import { CANCEL_MOVE_PROBLEMS } from "@moneymap/client/cloud/household";
import type { HouseholdDetails } from "@moneymap/client/cloud/members";
import { moveText, moveToApprove, seeCodeText } from "@moneymap/client/cloud/moving";
import {
  canUpdateNow,
  isServerOnline,
  needsUpdate,
  versionNote,
} from "@moneymap/client/cloud/serverStates";
import { zoneText } from "@moneymap/client/data/zones";
import { ago } from "@moneymap/client/lib/dates";
import { type HomeServer, MoveState, ServerState } from "@moneymap/contract/cloud";
import { Fragment, use, useState } from "react";
import { StyleSheet, View } from "react-native";
import { folderFact, lastBackupFact, scheduleFact } from "../backups/backupFacts";
import { RestoreSheet } from "../backups/RestoreSheet";
import { ScheduleSheet } from "../backups/ScheduleSheet";
import {
  useBackupTask,
  useLatestTask,
  useScheduleChange,
  useServerStatus,
} from "../backups/useBackups";
import { HouseholdContext, useHouseholdClock, useHouseholdState } from "../household/household";
import { Button, ButtonRow } from "../ui/Button";
import { Card, Divider, Part } from "../ui/Card";
import { type Fact, FactRow } from "../ui/Fact";
import { RenameSheet } from "../ui/RenameSheet";
import { Txt } from "../ui/Txt";
import { colors } from "../ui/theme";
import { ApproveMoveSheet } from "./ApproveMoveSheet";
import { households } from "./api";
import { useHouseholdChange, useServerUpdate } from "./householdDetails";

interface Props {
  householdId: string;
  details: HouseholdDetails;
  isOwner: boolean;
}

function statusFact(server: HomeServer): Fact {
  const { state, lastSeenAt } = server;
  const dot = (color: string) => <View style={[styles.dot, { backgroundColor: color }]} />;
  const fact = (text: string, color: string, note?: string): Fact => ({
    label: "Status",
    text,
    image: dot(color),
    note,
  });
  if (state === ServerState.UPDATING) return fact("Updating", colors.trail);
  if (!isServerOnline(server)) {
    const lastSeen = lastSeenAt && `Last seen ${ago(timestampDate(lastSeenAt))}.`;
    return fact("Offline", colors.text3, lastSeen);
  }
  return needsUpdate(server)
    ? fact("Needs an update", colors.trail)
    : fact("Online", colors.success);
}

export function ServerCard({ householdId, details, isOwner }: Props) {
  const { change } = useHouseholdChange(householdId);
  const update = useServerUpdate(householdId);
  const [isRenaming, setIsRenaming] = useState(false);
  // The id of the move whose sheet is open.
  const [approving, setApproving] = useState<string>();
  // Only the server knows about its backups, and it can't be asked while the household isn't open.
  const canAsk = use(HouseholdContext) !== null;
  const { household } = details;
  if (!household?.server) return null;
  const { server, move } = household;
  const { label, version, state } = server;
  const asksForCode = isOwner && move?.state === MoveState.NOT_APPROVED;
  const canStayOpen = isOwner && moveToApprove(move, approving) === approving;
  // So that the sheet doesn't come back by itself if an owner has to approve again.
  if (approving && !canStayOpen) setApproving(undefined);
  const note = versionNote(server);
  const facts: Fact[] = [
    statusFact(server),
    { label: "Computer", text: label, onPress: isOwner ? () => setIsRenaming(true) : undefined },
    {
      label: "Version",
      text: isOwner ? [version, note?.text].filter(Boolean).join(", ") : "",
      color: note?.isLate ? colors.danger : undefined,
    },
  ];
  return (
    <Part title="Server">
      {move && (
        <Card isPadded style={styles.moving}>
          <Txt look="strong">Moving to {move.serverLabel}</Txt>
          <Txt look="label" accessibilityLiveRegion="polite">
            {asksForCode ? seeCodeText(move) : moveText(move, label)}
          </Txt>
          {isOwner && move.state !== MoveState.FINISHING && (
            <ButtonRow>
              {asksForCode && <Button label="Enter code" onPress={() => setApproving(move.id)} />}
              <Button
                label="Cancel move"
                look="secondary"
                onPress={() =>
                  change({
                    save: () => households.cancelServerMove({ householdId }),
                    after: ({ household: now, ...rest }) => {
                      const { move: _, ...stays } = now ?? household;
                      return { ...rest, household: stays };
                    },
                    done: "The move was cancelled",
                    problems: CANCEL_MOVE_PROBLEMS,
                  })
                }
              />
            </ButtonRow>
          )}
        </Card>
      )}
      <Card>
        {facts
          .filter(({ text }) => text !== "")
          .map((fact) => (
            <Fragment key={fact.label}>
              <FactRow {...fact} />
              <Divider inset={16} />
            </Fragment>
          ))}
        {isOwner && canUpdateNow(household) && (
          <View style={[styles.actions, styles.update]}>
            <ButtonRow>
              <Button
                label={state === ServerState.UPDATE_FAILED ? "Try updating again" : "Update now"}
                onPress={update}
              />
            </ButtonRow>
          </View>
        )}
        {canAsk ? (
          <Backups isOwner={isOwner} computer={label} />
        ) : (
          <FactRow label="Backups" text="Shown once the household is open" />
        )}
      </Card>
      {move && approving && canStayOpen && (
        <ApproveMoveSheet
          key={approving}
          householdId={householdId}
          move={move}
          oldComputer={label}
          onClose={() => setApproving(undefined)}
        />
      )}
      {isRenaming && (
        <RenameSheet
          title="Rename computer"
          label="Computer name"
          hint="Only used in MoneyMap. It doesn’t rename the computer itself."
          name={label}
          onSave={(serverLabel) =>
            change({
              save: () => households.updateHousehold({ householdId, serverLabel }),
              after: ({ household: now, ...rest }) => ({
                ...rest,
                household: {
                  ...(now ?? household),
                  server: { ...(now?.server ?? server), label: serverLabel },
                },
              }),
              done: "Computer renamed",
            })
          }
          onClose={() => setIsRenaming(false)}
        />
      )}
    </Part>
  );
}

function Backups({ isOwner, computer }: { isOwner: boolean; computer: string }) {
  const { data: status, isError } = useServerStatus();
  const isLive = useHouseholdState((s) => s.status === "live");
  const save = useScheduleChange();
  const task = useBackupTask();
  const { latest } = useLatestTask();
  // Not the status's time zone, which can be from before the clock changed.
  const { clock, timeZone } = useHouseholdClock();
  const [open, setOpen] = useState<"schedule" | "restore" | null>(null);
  const close = () => setOpen(null);
  if (!status) {
    const why = isError
      ? "The server can’t say"
      : isLive
        ? "Asking the server…"
        : "Shown when the server is online";
    return <FactRow label="Backups" text={why} />;
  }
  const schedule = save.isPending ? save.variables : status.backupSchedule;
  const isBusy = !isLive || latest?.isPending === true;
  return (
    <>
      <FactRow
        label="Time zone"
        text={zoneText(timeZone)}
        note="Always the same as the server’s. It’s the reference time for everyone in the household."
      />
      <Divider inset={16} />
      {schedule && (
        <>
          <FactRow
            {...scheduleFact(schedule, timeZone)}
            onPress={isOwner && isLive ? () => setOpen("schedule") : undefined}
          />
          <Divider inset={16} />
        </>
      )}
      <FactRow {...lastBackupFact(status, computer, clock)} />
      {status.backupFolder !== "" && (
        <>
          <Divider inset={16} />
          <FactRow {...folderFact(status)} />
          <Divider inset={16} />
          <FactRow
            label="Recovery key"
            text="In MoneyMap Server"
            note="Restoring a backup on another computer takes this key. Keep a copy somewhere safe: MoneyMap doesn’t have it."
          />
        </>
      )}
      {status.canManageBackups && (
        <View style={styles.actions}>
          <ButtonRow>
            <Button
              label={latest?.isPending && !latest.restored ? "Backing up…" : "Back up now"}
              look="secondary"
              isDisabled={isBusy}
              onPress={() => task.mutate(null)}
            />
            <Button
              label={latest?.isPending && latest.restored ? "Restoring…" : "Restore"}
              look="secondary"
              isDisabled={isBusy}
              onPress={() => setOpen("restore")}
            />
          </ButtonRow>
        </View>
      )}
      {open === "schedule" && schedule && (
        <ScheduleSheet schedule={schedule} onSave={save.mutate} onClose={close} />
      )}
      {open === "restore" && <RestoreSheet onRestore={task.mutate} onClose={close} />}
    </>
  );
}

const styles = StyleSheet.create({
  dot: { width: 9, height: 9, borderRadius: 5 },
  moving: { gap: 8 },
  actions: { padding: 16, paddingTop: 4 },
  update: { paddingTop: 16, borderBottomWidth: 1, borderBottomColor: colors.border },
});
