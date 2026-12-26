import { create } from "@bufbuild/protobuf";
import * as pb from "@moneymap/contract/home";
import type { HouseholdClient } from "../data/client";
import type { Schedule } from "./times";

export const statusKey = (clientId: string) => ["serverStatus", clientId];
export const STATUS_EVERY_MS = 60_000;

async function askStatus(client: HouseholdClient, message: pb.ClientMessage["message"]) {
  const answer = await client.ask(message);
  if (answer.case !== "serverStatus") throw new Error("The server couldn't answer about itself");
  return answer.value;
}

export const fetchStatus = (client: HouseholdClient) =>
  askStatus(client, { case: "getServerStatus", value: create(pb.GetServerStatusRequestSchema) });

export const setSchedule = (client: HouseholdClient, schedule: Schedule) =>
  askStatus(client, {
    case: "setBackupSchedule",
    value: create(pb.SetBackupScheduleRequestSchema, { schedule }),
  });

export async function fetchBackups(client: HouseholdClient): Promise<pb.ListBackupsResponse> {
  const answer = await client.ask({
    case: "listBackups",
    value: create(pb.ListBackupsRequestSchema),
  });
  if (answer.case !== "backups") throw new Error("The server couldn't list its backups");
  return answer.value;
}
