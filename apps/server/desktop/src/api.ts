import { Code, ConnectError, createClient } from "@connectrpc/connect";
import { createConnectTransport } from "@connectrpc/connect-web";
import { ControlService, Problem_Kind, ProblemSchema } from "@moneymap/contract/control";
import type { InstalledState } from "./desktop";
import { appName } from "./edition";

export const server = createClient(ControlService, createConnectTransport({ baseUrl: "/" }));

export const isNotRunning = (error: unknown) => ConnectError.from(error).code === Code.Unavailable;
export class NotRunning extends Error {
  readonly installed: InstalledState;
  constructor(installed: InstalledState) {
    super(`${appName} isn’t running`);
    this.installed = installed;
  }
}

export const isNotAllowed = (error: unknown) =>
  ConnectError.from(error).code === Code.PermissionDenied;

export const problemOf = (error: unknown): Problem_Kind =>
  ConnectError.from(error).findDetails(ProblemSchema)[0]?.kind ?? Problem_Kind.UNSPECIFIED;

const PROBLEMS: Record<Problem_Kind, string> = {
  [Problem_Kind.UNSPECIFIED]: "",
  [Problem_Kind.NOT_PAIRED]: "Pair this computer first.",
  [Problem_Kind.MOVING_OUT]:
    "Your household is moving to another computer. Restore the backup there once that’s done.",
  [Problem_Kind.BUSY]: "A backup, a restore or an update is running. Try again once it’s done.",
  [Problem_Kind.NOTHING_SAVED]: "There are no records to back up yet.",
  [Problem_Kind.FOLDER_MISSING]:
    "The backup folder isn’t there. If it’s on a USB or network drive, connect that.",
  [Problem_Kind.FOLDER_NOT_ALLOWED]: `${appName} isn’t allowed to write to that folder.`,
  [Problem_Kind.FOLDER_UNRECOGNISED]:
    "The backup folder is there, but not the note that MoneyMap left in it. Its drive may not be connected. If it’s the right folder, choose it again.",
  [Problem_Kind.DISK_FULL]: "There isn’t enough space left on the drive.",
  [Problem_Kind.BACKUP_MISSING]: "That backup isn’t there anymore.",
  [Problem_Kind.BACKUP_NOT_ALLOWED]: `${appName} isn’t allowed to read that file.`,
  [Problem_Kind.BACKUP_DAMAGED]: "That file isn’t a MoneyMap backup, or it’s damaged.",
  [Problem_Kind.WRONG_KEY]: "That recovery key doesn’t open this backup.",
  [Problem_Kind.BAD_KEY]: "That isn’t a whole recovery key. It starts with AGE-SECRET-KEY-PQ-1.",
  [Problem_Kind.OTHER_HOUSEHOLD]: "That backup has another household’s records.",
  [Problem_Kind.NEWER_VERSION]: `That backup was made by a newer ${appName}. Update this one first.`,
};

export const problemText = (kind: Problem_Kind) => PROBLEMS[kind] || "Something went wrong.";

export function errorText(error: unknown): string {
  const kind = problemOf(error);
  return kind === Problem_Kind.UNSPECIFIED
    ? ConnectError.from(error).rawMessage
    : problemText(kind);
}
