import type { BackupStatus, GetStatusResponse } from "@moneymap/contract/control";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { errorText, problemText, server } from "./api";
import { pickFolder } from "./desktop";

const STATUS = ["status"];
// A pairing code is replaced once it's used or about to run out, which this has to notice.
const POLL_MS = 3000;

export const useStatus = () =>
  useQuery({
    queryKey: STATUS,
    queryFn: ({ signal }) => server.getStatus({}, { signal }),
    refetchInterval: POLL_MS,
    retry: false,
  });

// For calls that answer with the new status of the backups, so that it shows without waiting for the next poll.
export function useBackupChange<Input>(
  change: (input: Input) => Promise<{ backup?: BackupStatus | undefined }>,
) {
  const queries = useQueryClient();
  return useMutation({
    mutationFn: change,
    onMutate: () => queries.cancelQueries({ queryKey: STATUS }),
    onSuccess: ({ backup }) => {
      queries.setQueryData<GetStatusResponse>(
        STATUS,
        (status) => status && { ...status, ...(backup && { backup }) },
      );
      return queries.invalidateQueries({ queryKey: ["backups"] });
    },
    onError: () => queries.invalidateQueries({ queryKey: STATUS }),
  });
}

export function useBackupActions(status: BackupStatus) {
  const setFolder = useBackupChange((folder: string) => server.setBackupFolder({ folder }));
  const backUp = useBackupChange(() => server.backUpNow({}));
  const failed = setFolder.error ?? backUp.error;
  return {
    problem: failed ? errorText(failed) : status.problem && problemText(status.problem.kind),
    isWorking: status.busy || setFolder.isPending || backUp.isPending,
    backUp: () => {
      setFolder.reset();
      backUp.mutate(undefined);
    },
    chooseFolder: async () => {
      const folder = await pickFolder();
      if (!folder) return;
      backUp.reset();
      setFolder.mutate(folder);
    },
    resetFolder: () => {
      backUp.reset();
      setFolder.mutate("");
    },
  };
}

export function useUpdateNow() {
  const queries = useQueryClient();
  return useMutation({
    mutationFn: () => server.updateNow({}),
    onMutate: () => queries.cancelQueries({ queryKey: STATUS }),
    onSuccess: ({ update }) =>
      queries.setQueryData<GetStatusResponse>(
        STATUS,
        (status) => status && { ...status, ...(update && { update }) },
      ),
  });
}
