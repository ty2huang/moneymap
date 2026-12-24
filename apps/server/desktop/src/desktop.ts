import { Browser, Call, Clipboard, Dialogs } from "@wailsio/runtime";
import { isStaging } from "./edition";

// What the window can do besides calling the server. The names are Go methods in desktop.go.
export const install = (): Promise<void> => Call.ByName("main.Desktop.Install");

// Starts a server that was stopped, and resolves once it answers.
export const start = (): Promise<void> => Call.ByName("main.Desktop.Start");

export type InstalledState = "down" | "not-installed" | "stopping" | "stopped" | "updating";
export const installedState = (): Promise<InstalledState> =>
  Call.ByName("main.Desktop.InstalledState");

// The icon in the Windows taskbar. It's never hidden on other systems, which have none.
export const isTrayHidden = (): Promise<boolean> => Call.ByName("main.Desktop.IsTrayHidden");
export const showTray = (): Promise<void> => Call.ByName("main.Desktop.ShowTray");

export const openInBrowser = (url: string) => Browser.OpenURL(url);

export const copy = (text: string) => Clipboard.SetText(text);

const startFolder = (backups: string): Promise<string> =>
  Call.ByName("main.Desktop.StartFolder", backups);

// Wails rejects when someone cancels on Windows, and answers with an empty path on Linux.
// https://github.com/wailsapp/wails/blob/v3.1.0/v3/internal/go-common-file-dialog/cfd/errors.go
async function emptyIfCancelled(path: Promise<string>): Promise<string> {
  try {
    return await path;
  } catch (error) {
    if (error instanceof Error && error.message.includes("cancelled by user")) return "";
    throw error;
  }
}

// These take the folder that backups go to now, and are empty if the person cancels.
export const pickFolder = async (backups: string): Promise<string> =>
  emptyIfCancelled(
    Dialogs.OpenFile({
      Directory: await startFolder(backups),
      Title: "Choose a folder for backups",
      ButtonText: "Choose",
      CanChooseDirectories: true,
      CanChooseFiles: false,
      CanCreateDirectories: true,
    }),
  );

export const pickBackup = async (backups: string): Promise<string> =>
  emptyIfCancelled(
    Dialogs.OpenFile({
      Directory: await startFolder(backups),
      Title: "Choose a backup",
      CanChooseFiles: true,
      Filters: [{ DisplayName: "MoneyMap backups", Pattern: "*.age" }],
    }),
  );

export async function saveRecoveryKey(): Promise<boolean> {
  const path = await emptyIfCancelled(
    Dialogs.SaveFile({
      Title: "Save your recovery key",
      Filename: `${isStaging ? "MoneyMap Staging" : "MoneyMap"} recovery key.txt`,
      CanCreateDirectories: true,
    }),
  );
  if (path) await Call.ByName("main.Desktop.SaveRecoveryKey", path);
  return path !== "";
}
