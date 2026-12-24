import { create } from "@bufbuild/protobuf";
import * as pb from "@moneymap/contract/home";
import { useMutation, useMutationState, useQuery, useQueryClient } from "@tanstack/react-query";
import { useHousehold } from "../app/household";
import { BackupProblem, runBackupTask } from "./backupTask";
import { statusKey } from "./serverStatus";

// Restores the backup with the id it's given, or makes one if that's null.
function useBackupTask(mutationKey: string[]) {
  const { client } = useHousehold();
  const queries = useQueryClient();
  const queryKey = statusKey(client.id);
  return useMutation({
    mutationKey,
    mutationFn: (restore: string | null) => runBackupTask(client, restore),
    // Kept until someone has seen how it went.
    gcTime: Number.POSITIVE_INFINITY,
    onSuccess: async (status) => {
      await queries.cancelQueries({ queryKey });
      queries.setQueryData<pb.ServerStatus>(queryKey, status);
    },
    // A backup that failed shows in the status too.
    onError: () => queries.invalidateQueries({ queryKey }),
    networkMode: "always",
  });
}

const backUpKey = (clientId: string) => ["backUp", clientId];

export const useRestore = () => useBackupTask(["restore"]);
export const useBackUpNow = () => useBackupTask(backUpKey(useHousehold().client.id));

// The latest "Back up now", whichever page it was started on.
export function useLatestBackUp() {
  const { client } = useHousehold();
  const queries = useQueryClient();
  const mutationKey = backUpKey(client.id);
  const latest = useMutationState({
    filters: { mutationKey },
    select: ({ state: { status, data, error } }) => ({
      status,
      task: (data as pb.ServerStatus | undefined)?.backupTask,
      problem: error?.message,
      problemTitle: error instanceof BackupProblem ? error.title : "Backup failed",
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
    queryFn: async () => {
      const answer = await client.ask({
        case: "listBackups",
        value: create(pb.ListBackupsRequestSchema),
      });
      if (answer.case !== "backups") throw new Error("The server couldn't list its backups");
      return answer.value;
    },
    // Each time the list opens, it has to have the newest ones.
    gcTime: 0,
    refetchOnWindowFocus: false,
    networkMode: "always",
    retry: false,
  });
}
