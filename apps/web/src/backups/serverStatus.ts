import { create } from "@bufbuild/protobuf";
import * as pb from "@moneymap/contract/home";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useHousehold, useHouseholdState } from "../app/household";
import type { HouseholdClient } from "../data/client";
import type { Schedule } from "./ScheduleSetting";

const POLL_MS = 60_000;

async function askStatus(client: HouseholdClient, message: pb.ClientMessage["message"]) {
  const answer = await client.ask(message);
  if (answer.case !== "serverStatus") throw new Error("The server couldn't answer about itself");
  return answer.value;
}

const keyOf = (clientId: string) => ["serverStatus", clientId];

export function useServerStatus() {
  const { client } = useHousehold();
  const isLive = useHouseholdState((s) => s.status === "live");
  return useQuery({
    queryKey: keyOf(client.id),
    queryFn: () =>
      askStatus(client, {
        case: "getServerStatus",
        value: create(pb.GetServerStatusRequestSchema),
      }),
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
  const queryKey = keyOf(client.id);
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
