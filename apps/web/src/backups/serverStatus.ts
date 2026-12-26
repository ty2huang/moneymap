import {
  fetchStatus,
  STATUS_EVERY_MS,
  setSchedule,
  statusKey,
} from "@moneymap/client/backups/serverStatus";
import type { Schedule } from "@moneymap/client/backups/times";
import type { ServerStatus } from "@moneymap/contract/home";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useHousehold, useHouseholdState } from "../app/household";

export function useServerStatus() {
  const { client } = useHousehold();
  const isLive = useHouseholdState((s) => s.status === "live");
  return useQuery({
    queryKey: statusKey(client.id),
    queryFn: () => fetchStatus(client),
    enabled: isLive,
    placeholderData: keepPreviousData,
    refetchInterval: STATUS_EVERY_MS,
    networkMode: "always",
    retry: false,
  });
}

export function useScheduleChange() {
  const { client } = useHousehold();
  const queries = useQueryClient();
  const queryKey = statusKey(client.id);
  return useMutation({
    mutationFn: (schedule: Schedule) => setSchedule(client, schedule),
    onMutate: () => queries.cancelQueries({ queryKey }),
    onSuccess: (status) => queries.setQueryData<ServerStatus>(queryKey, status),
  });
}
