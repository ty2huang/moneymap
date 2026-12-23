import { Browser, Call, Clipboard, Dialogs } from "@wailsio/runtime";

// What the window can do besides calling the server. The names are Go methods in desktop.go.
export const install = (): Promise<void> => Call.ByName("main.Desktop.Install");

export const openInBrowser = (url: string) => Browser.OpenURL(url);

export const copy = (text: string) => Clipboard.SetText(text);

// These are empty if the person cancels.
export const pickFolder = (): Promise<string> =>
  Dialogs.OpenFile({
    Title: "Choose a folder for backups",
    ButtonText: "Choose",
    CanChooseDirectories: true,
    CanChooseFiles: false,
    CanCreateDirectories: true,
  });

export const pickBackup = (): Promise<string> =>
  Dialogs.OpenFile({
    Title: "Choose a backup",
    CanChooseFiles: true,
    Filters: [{ DisplayName: "MoneyMap backups", Pattern: "*.age" }],
  });

export async function saveRecoveryKey(): Promise<boolean> {
  const path = await Dialogs.SaveFile({
    Title: "Save your recovery key",
    Filename: "MoneyMap recovery key.txt",
    CanCreateDirectories: true,
  });
  if (path) await Call.ByName("main.Desktop.SaveRecoveryKey", path);
  return path !== "";
}
