import type { BackupStatus, GetStatusResponse } from "@moneymap/contract/control";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { errorText, isNotRunning, NotRunning, problemText, server } from "./api";
import { installedState, isTrayHidden, pickFolder, showTray, start } from "./desktop";

const STATUS = ["status"];
// A pairing code is replaced once it's used or about to run out, which this has to notice.
const POLL_MS = 3000;

export const useStatus = () =>
  useQuery<GetStatusResponse | null>({
    queryKey: STATUS,
    // Without data, a query forgets its error each time it tries again, and the screen for that error would start over.
    initialData: null,
    initialDataUpdatedAt: 1,
    queryFn: async ({ signal }) => {
      try {
        return await server.getStatus({}, { signal });
      } catch (error) {
        throw isNotRunning(error) ? new NotRunning(await installedState()) : error;
      }
    },
    refetchInterval: POLL_MS,
    retry: false,
  });

export function useStart() {
  const queries = useQueryClient();
  return useMutation({
    mutationFn: start,
    onSettled: () => queries.invalidateQueries({ queryKey: STATUS }),
  });
}

// The person can also hide the icon with its own menu, while the window is open.
export function useTray() {
  const { data: isHidden, refetch } = useQuery({
    queryKey: ["tray"],
    queryFn: isTrayHidden,
    refetchInterval: POLL_MS,
  });
  const { mutate } = useMutation({ mutationFn: showTray, onSettled: () => refetch() });
  return { isHidden: isHidden ?? false, show: () => mutate() };
}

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
  const choose = useMutation({
    mutationFn: () => pickFolder(status.folder),
    onSuccess: (folder) => {
      if (!folder) return;
      backUp.reset();
      setFolder.mutate(folder);
    },
  });
  const failed = setFolder.error ?? backUp.error;
  return {
    problem: failed ? errorText(failed) : status.problem && problemText(status.problem.kind),
    isWorking: status.busy || setFolder.isPending || backUp.isPending,
    backUp: () => {
      setFolder.reset();
      backUp.mutate(undefined);
    },
    isChoosing: choose.isPending,
    chooseFolder: () => choose.mutate(),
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
