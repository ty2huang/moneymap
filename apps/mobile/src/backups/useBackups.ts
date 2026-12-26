import { runBackupTask } from "@moneymap/client/backups/backupTask";
import type { FinishedTask } from "@moneymap/client/backups/result";
import {
  fetchBackups,
  fetchStatus,
  STATUS_EVERY_MS,
  setSchedule,
  statusKey,
} from "@moneymap/client/backups/serverStatus";
import { type Schedule, scheduleText } from "@moneymap/client/backups/times";
import type { Backup, ServerStatus } from "@moneymap/contract/home";
import { useMutation, useMutationState, useQuery } from "@tanstack/react-query";
import { untilClosed } from "../cloud/chosenHousehold";
import { queries } from "../device/queries";
import { useHousehold, useHouseholdState } from "../household/household";
import { toast } from "../ui/toast";

const taskKey = (clientId: string) => ["backupTask", clientId];

export function useServerStatus() {
  const { client } = useHousehold();
  const isLive = useHouseholdState((s) => s.status === "live");
  return useQuery({
    queryKey: statusKey(client.id),
    queryFn: () => fetchStatus(client),
    enabled: isLive,
    refetchInterval: STATUS_EVERY_MS,
    networkMode: "always",
    retry: false,
  });
}

export function useScheduleChange() {
  const { client } = useHousehold();
  const queryKey = statusKey(client.id);
  return useMutation({
    mutationFn: (schedule: Schedule) => setSchedule(client, schedule),
    onMutate: untilClosed,
    async onSuccess(status, schedule, canTell) {
      if (canTell()) toast(`Backs up ${scheduleText(schedule)}`);
      // An answer from before it was saved would undo this.
      await queries.cancelQueries({ queryKey });
      queries.setQueryData<ServerStatus>(queryKey, status);
    },
    // Closing the household ends what it was asked too.
    onError: (_error, _schedule, canTell) =>
      canTell?.() && toast("The schedule couldn’t be saved. Try again.", "bad"),
  });
}

// Restores the backup that it's given, or makes one if that's null. BackupResult says how it went.
export function useBackupTask() {
  const { client } = useHousehold();
  const queryKey = statusKey(client.id);
  return useMutation({
    mutationKey: taskKey(client.id),
    mutationFn: (restore: Backup | null) => runBackupTask(client, restore?.id ?? null),
    // Kept until someone has seen how it went.
    gcTime: Number.POSITIVE_INFINITY,
    onSuccess: async (status) => {
      await queries.cancelQueries({ queryKey });
      queries.setQueryData<ServerStatus>(queryKey, status);
    },
    // A backup that failed shows in the status too.
    onError: () => {
      void queries.invalidateQueries({ queryKey });
    },
  });
}

// The latest backup or restore from this app, whichever page it was started on.
export function useLatestTask() {
  const { client } = useHousehold();
  const mutationKey = taskKey(client.id);
  const latest = useMutationState({
    filters: { mutationKey },
    select: ({
      state: { status, variables, data, error },
    }): FinishedTask & { isPending: boolean } => ({
      isPending: status === "pending",
      restored: variables as Backup | null,
      status: data as ServerStatus | undefined,
      error,
    }),
  }).at(-1);
  const forget = () => {
    const cache = queries.getMutationCache();
    for (const mutation of cache.findAll({ mutationKey })) cache.remove(mutation);
  };
  return { latest, forget };
}

export function useBackupList() {
  const { client } = useHousehold();
  return useQuery({
    queryKey: ["backups", client.id],
    queryFn: () => fetchBackups(client),
    // Each time the list opens, it has to have the newest ones.
    gcTime: 0,
    refetchOnWindowFocus: false,
    networkMode: "always",
    retry: false,
  });
}
