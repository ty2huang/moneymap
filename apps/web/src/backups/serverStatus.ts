import { create } from "@bufbuild/protobuf";
import type { HouseholdClient } from "@moneymap/client/data/client";
import * as pb from "@moneymap/contract/home";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useHousehold, useHouseholdState } from "../app/household";
import type { Schedule } from "./times";

const POLL_MS = 60_000;

async function askStatus(client: HouseholdClient, message: pb.ClientMessage["message"]) {
  const answer = await client.ask(message);
  if (answer.case !== "serverStatus") throw new Error("The server couldn't answer about itself");
  return answer.value;
}

export const fetchStatus = (client: HouseholdClient) =>
  askStatus(client, { case: "getServerStatus", value: create(pb.GetServerStatusRequestSchema) });

export const statusKey = (clientId: string) => ["serverStatus", clientId];

export function useServerStatus() {
  const { client } = useHousehold();
  const isLive = useHouseholdState((s) => s.status === "live");
  return useQuery({
    queryKey: statusKey(client.id),
    queryFn: () => fetchStatus(client),
    enabled: isLive,
    placeholderData: keepPreviousData,
    refetchInterval: POLL_MS,
    networkMode: "always",
    retry: false,
  });
}

export function useScheduleChange() {
  const { client } = useHousehold();
  const queries = useQueryClient();
  const queryKey = statusKey(client.id);
  return useMutation({
    mutationFn: (schedule: Schedule) =>
      askStatus(client, {
        case: "setBackupSchedule",
        value: create(pb.SetBackupScheduleRequestSchema, { schedule }),
      }),
    onMutate: () => queries.cancelQueries({ queryKey }),
    onSuccess: (status) => queries.setQueryData<pb.ServerStatus>(queryKey, status),
    networkMode: "always",
  });
}
