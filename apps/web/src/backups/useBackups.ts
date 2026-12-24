import { create } from "@bufbuild/protobuf";
import * as pb from "@moneymap/contract/home";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useHousehold } from "../app/household";
import { runBackupTask } from "./backupTask";
import { statusKey } from "./serverStatus";

// Makes a backup, or restores the one with the id it's given.
export function useBackupTask() {
  const { client } = useHousehold();
  const queries = useQueryClient();
  const queryKey = statusKey(client.id);
  return useMutation({
    mutationFn: (restore: string | null) => runBackupTask(client, { restore }),
    onSuccess: async (status) => {
      await queries.cancelQueries({ queryKey });
      queries.setQueryData<pb.ServerStatus>(queryKey, status);
    },
    // A backup that failed shows in the status too.
    onError: () => queries.invalidateQueries({ queryKey }),
    networkMode: "always",
  });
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
