import { runBackupTask } from "@moneymap/client/backups/backupTask";
import type { FinishedTask } from "@moneymap/client/backups/result";
import { fetchBackups, statusKey } from "@moneymap/client/backups/serverStatus";
import type { Backup, ServerStatus } from "@moneymap/contract/home";
import { useMutation, useMutationState, useQuery, useQueryClient } from "@tanstack/react-query";
import { useHousehold } from "../app/household";

const taskKey = (clientId: string) => ["backupTask", clientId];

// Restores the backup that it's given, or makes one if that's null. BackupResult says how it went.
export function useBackupTask() {
  const { client } = useHousehold();
  const queries = useQueryClient();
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
    onError: () => queries.invalidateQueries({ queryKey }),
  });
}

// The latest backup or restore from this app, whichever page it was started on.
export function useLatestTask() {
  const { client } = useHousehold();
  const queries = useQueryClient();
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
