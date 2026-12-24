import { Call, Dialogs } from "@wailsio/runtime";
import { expect, test, vi } from "vitest";
import { pickBackup, pickFolder, saveRecoveryKey } from "./desktop";

vi.mock("@wailsio/runtime", () => ({
  Browser: {},
  Clipboard: {},
  Call: { ByName: vi.fn(async () => "") },
  Dialogs: { OpenFile: vi.fn(), SaveFile: vi.fn() },
}));

const failWith = (cause: string) => {
  const error = new Error(`Invalid dialog call: Dialog.OpenFile failed: ${cause}`);
  vi.mocked(Dialogs.OpenFile).mockRejectedValue(error);
  vi.mocked(Dialogs.SaveFile).mockRejectedValue(error);
};

test("canceling on Windows isn’t an error", async () => {
  failWith("cancelled by user");
  expect(await pickFolder("C:\\Backups")).toBe("");
  expect(await pickBackup("C:\\Backups")).toBe("");
  expect(await saveRecoveryKey()).toBe(false);
  expect(Call.ByName).not.toHaveBeenCalledWith("main.Desktop.SaveRecoveryKey", expect.anything());
});

test("a dialog that can’t open is an error", async () => {
  failWith("access denied");
  await expect(pickFolder("C:\\Backups")).rejects.toThrow("access denied");
  await expect(pickBackup("C:\\Backups")).rejects.toThrow("access denied");
  await expect(saveRecoveryKey()).rejects.toThrow("access denied");
});
