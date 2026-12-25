import { create } from "@bufbuild/protobuf";
import type { HouseholdClient } from "@moneymap/client/data/client";
import { uuidv7 } from "@moneymap/client/lib/uuid";
import * as pb from "@moneymap/contract/home";
import { fetchStatus } from "./serverStatus";

const POLL_MS = 1000;
// Restoring disconnects every app, and they may need a while to get back in. Tries are counted and not time, because the
// computer may sleep in between.
const MOST_FAILED_POLLS = 120;
// A drive that stops answering can hold up the server for as long as it likes.
const MOST_ANSWERS = 300;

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
  [Problem.BUSY]: "Another backup or restore is running. Try again in a minute.",
  [Problem.MOVING_OUT]: "Your household is moving to another computer. Try again once that’s done.",
  [Problem.NOTHING_SAVED]: "There are no records to back up yet.",
};

// Its message is for people.
export class BackupProblem extends Error {
  // Instead of that it failed.
  readonly title: string | undefined;
  constructor(message: string, title?: string) {
    super(message);
    this.title = title;
  }
}

const isOffline = "The server is offline. Try again once it’s back.";
const isUnclear =
  "The server stopped answering, so it isn’t clear whether that worked. Check before you try again.";
const isSlow =
  "This is taking long. The home computer goes on with it, so look again later. Its backup drive may not be answering.";

// Resolves with the server's status once the task is done. restore is the id of a backup, or null to make one.
export async function runBackupTask(
  client: HouseholdClient,
  restore: string | null,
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
    const { code } = answer.value;
    if (code === pb.Error_Code.BUSY) throw new BackupProblem(PROBLEMS[Problem.BUSY]);
    // After an internal error, it may have started all the same.
    if (code !== pb.Error_Code.INTERNAL) throw new BackupProblem(PROBLEMS[Problem.UNSPECIFIED]);
  }

  let answers = 0;
  let failedPolls = 0;
  while (answers < MOST_ANSWERS && failedPolls < MOST_FAILED_POLLS) {
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
    const status = await fetchStatus(client).catch(() => null);
    if (!status) {
      failedPolls++;
      continue;
    }
    answers++;
    failedPolls = 0;
    const task = status.backupTask;
    // It's forgotten when the server restarts.
    if (task?.id !== taskId) throw new BackupProblem(isUnclear);
    if (task.state === State.DONE) return status;
    if (task.state === State.FAILED) {
      throw new BackupProblem(
        PROBLEMS[task.problem] ?? PROBLEMS[Problem.UNSPECIFIED],
        task.problem === Problem.NOTHING_SAVED ? "Nothing to back up" : undefined,
      );
    }
  }
  if (failedPolls) throw new BackupProblem(isUnclear);
  throw new BackupProblem(isSlow, "Still running");
}
