import { create } from "@bufbuild/protobuf";
import * as pb from "@moneymap/contract/home";
import type { HouseholdClient } from "../data/client";
import { uuidv7 } from "../lib/uuid";
import { fetchStatus } from "./serverStatus";

const POLL_MS = 1000;
// Restoring disconnects every app, and they may need a few tries to get back in.
const LONGEST_SILENCE_MS = 120_000;

const { Problem, State } = { Problem: pb.BackupTask_Problem, State: pb.BackupTask_State };

const PROBLEMS: Record<pb.BackupTask_Problem, string> = {
  [Problem.UNSPECIFIED]: "Something went wrong on the home computer.",
  [Problem.FOLDER_MISSING]:
    "The backup folder isn’t there. If it’s on a USB or network drive, connect that.",
  [Problem.FOLDER_NOT_ALLOWED]: "MoneyMap Server isn’t allowed to use the backup folder.",
  [Problem.FOLDER_UNRECOGNISED]:
    "The backup folder’s drive may not be connected. If it is, choose the folder again in MoneyMap Server.",
  [Problem.DISK_FULL]: "There isn’t enough space left on the drive.",
  [Problem.BACKUP_MISSING]: "That backup isn’t there anymore.",
  [Problem.BACKUP_NOT_ALLOWED]: "MoneyMap Server isn’t allowed to read that backup.",
  [Problem.BACKUP_DAMAGED]: "That backup is damaged. Choose another one.",
  [Problem.WRONG_KEY]:
    "That backup needs another recovery key. Restore it in MoneyMap Server on the home computer.",
  [Problem.NEWER_VERSION]: "That backup is from a newer MoneyMap Server. Update yours first.",
  [Problem.MOVING_OUT]: "Your household is moving to another computer. Try again once that’s done.",
};

// Its message is for people.
export class BackupProblem extends Error {}

const isBusy = "Another backup or restore is running. Try again in a minute.";
const isOffline = "The server is offline. Try again once it’s back.";
const isUnclear =
  "The server stopped answering, so it isn’t clear whether that worked. Check before you try again.";

type Task = { restore: string | null };

// Resolves with the server's status once the task is done. restore is the id of a backup, or null to make one.
export async function runBackupTask(
  client: HouseholdClient,
  { restore }: Task,
): Promise<pb.ServerStatus> {
  if (client.store.getState().status !== "live") throw new BackupProblem(isOffline);
  const taskId = uuidv7();
  const request: pb.ClientMessage["message"] =
    restore === null
      ? { case: "startBackup", value: create(pb.StartBackupRequestSchema, { taskId }) }
      : {
          case: "startRestore",
          value: create(pb.StartRestoreRequestSchema, { taskId, backupId: restore }),
        };
  // If the connection is lost before the answer, the task may have started, and its status says so.
  const answer = await client.ask(request).catch(() => null);
  if (answer?.case === "error") {
    const { BUSY } = pb.Error_Code;
    throw new BackupProblem(answer.value.code === BUSY ? isBusy : PROBLEMS[Problem.UNSPECIFIED]);
  }

  let heardAt = Date.now();
  while (Date.now() - heardAt < LONGEST_SILENCE_MS) {
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
    const status = await fetchStatus(client).catch(() => null);
    if (!status) continue;
    heardAt = Date.now();
    const task = status.backupTask;
    // It's forgotten when the server restarts.
    if (task?.id !== taskId) break;
    if (task.state === State.DONE) return status;
    if (task.state === State.FAILED) {
      throw new BackupProblem(PROBLEMS[task.problem] ?? PROBLEMS[Problem.UNSPECIFIED]);
    }
  }
  throw new BackupProblem(isUnclear);
}
