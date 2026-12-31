import { create } from "@bufbuild/protobuf";
import { timestampFromMs } from "@bufbuild/protobuf/wkt";
import { Code, ConnectError } from "@connectrpc/connect";
import { TORONTO } from "@moneymap/client/lib/testClock";
import {
  type BackupStatus,
  BackupStatusSchema,
  GetStatusResponseSchema,
  Problem_Kind,
  ProblemSchema,
  UpdateState,
  UpdateStatusSchema,
} from "@moneymap/contract/control";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { App } from "./App";
import { server } from "./api";
import {
  install,
  installedState,
  isTrayHidden,
  pickBackup,
  pickFolder,
  saveRecoveryKey,
  showTray,
  start,
} from "./desktop";
import { moment } from "./moment";

vi.mock("./desktop", () => ({
  install: vi.fn(),
  start: vi.fn(),
  installedState: vi.fn(async () => "down"),
  isTrayHidden: vi.fn(async () => false),
  showTray: vi.fn(),
  openInBrowser: vi.fn(),
  copy: vi.fn(),
  pickFolder: vi.fn(),
  pickBackup: vi.fn(),
  saveRecoveryKey: vi.fn(),
}));
vi.mock("./api", async (original) => ({
  ...(await original<typeof import("./api")>()),
  server: {
    getStatus: vi.fn(),
    setBackupFolder: vi.fn(),
    setBackupSchedule: vi.fn(),
    backUpNow: vi.fn(),
    getRecoveryKey: vi.fn(),
    confirmRecoveryKey: vi.fn(),
    listBackups: vi.fn(),
    inspectBackup: vi.fn(),
    restoreBackup: vi.fn(),
    updateNow: vi.fn(),
    startOwnerRecovery: vi.fn(),
    getOwnerRecovery: vi.fn(),
  },
}));

const stub = vi.mocked(server) as unknown as Record<string, ReturnType<typeof vi.fn>>;

const problem = (kind: Problem_Kind) =>
  new ConnectError("from the server", Code.FailedPrecondition, undefined, [
    { desc: ProblemSchema, value: { kind } },
  ]);

let backup: BackupStatus;
const change = (changes: Partial<BackupStatus>) => {
  backup = { ...backup, ...changes };
  return { backup };
};
const paired = () =>
  create(GetStatusResponseSchema, {
    paired: true,
    connected: true,
    webOrigin: "https://app.example",
    computerName: "PC",
    backup,
  });

beforeEach(() => {
  backup = create(BackupStatusSchema, {
    folder: "/data/backups",
    isStandardFolder: true,
    onSameDrive: true,
    clock: [...TORONTO],
    schedule: { hour: 3 },
  });
  stub.getStatus?.mockImplementation(async () => paired());
});
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

const renderApp = () =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <App />
    </QueryClientProvider>,
  );
const open = async (row: string) => {
  renderApp();
  await click(new RegExp(row));
};
const click = async (name: string | RegExp) =>
  fireEvent.click(await screen.findByRole("button", { name }));

test("says when a household is moving to this computer", async () => {
  stub.getStatus?.mockResolvedValue(
    create(GetStatusResponseSchema, {
      connected: true,
      movingIn: true,
      webOrigin: "https://a.example",
    }),
  );
  renderApp();
  expect(await screen.findByText("Your household is moving here")).toBeDefined();
});

test("shows the code that an owner approves a move with", async () => {
  stub.getStatus?.mockResolvedValue(
    create(GetStatusResponseSchema, {
      connected: true,
      movingIn: true,
      moveCode: "ABC234",
      webOrigin: "https://a.example",
    }),
  );
  renderApp();
  expect(await screen.findByText("ABC234")).toBeDefined();
  expect(screen.queryByText("Your household is moving here")).toBeNull();
});

test("shows the pairing code until the computer is paired", async () => {
  stub.getStatus?.mockResolvedValue(
    create(GetStatusResponseSchema, {
      connected: true,
      webOrigin: "https://app.example",
      pairingCode: "ABC234",
      backup,
    }),
  );
  renderApp();
  expect((await screen.findByLabelText("Pairing code")).textContent).toBe("ABC234");
  expect(screen.queryByText("Show security code")).toBeNull();
  expect(screen.queryByText("Backups")).toBeNull();
});

test("shows the security code only when asked", async () => {
  stub.getStatus?.mockResolvedValue({ ...paired(), securityCode: "7KQF-29XN" });
  renderApp();
  const button = await screen.findByRole("button", { name: "Show security code" });
  expect(screen.queryByText("7KQF-29XN")).toBeNull();
  fireEvent.click(button);
  expect(screen.getByText("7KQF-29XN")).toBeDefined();
  await click("Back");
  expect(screen.queryByText("Let an owner back in")).toBeNull();
  expect(document.activeElement?.textContent).toBe("Show security code");
});

const checking = () => ({ ...paired(), securityCode: "7KQF-29XN", checksDevices: true });
const lasts = { seconds: 600n };

test("lets an owner back in, with a new code if the first one ran out", async () => {
  stub.getStatus?.mockImplementation(async () => checking());
  stub.startOwnerRecovery?.mockResolvedValueOnce({ code: "ABC234", lasts });
  stub.startOwnerRecovery?.mockRejectedValueOnce(new Error("no answer"));
  stub.startOwnerRecovery?.mockResolvedValueOnce({ code: "DEF567", lasts });
  stub.getOwnerRecovery?.mockResolvedValue({ code: "ABC234", recovered: "" });
  await open("Let an owner back in");
  expect((await screen.findByLabelText("Code")).textContent).toBe("ABC234");
  expect(screen.getByText(/works for 10 minutes/)).toBeDefined();
  // With another window or the command line.
  stub.getOwnerRecovery?.mockResolvedValue({ code: "XYZ789", recovered: "Someone else" });
  const again = await screen.findByRole("button", { name: "Show a new code" }, { timeout: 5000 });
  expect(document.activeElement?.textContent).toBe("The code no longer works.");
  fireEvent.click(again);
  expect((await screen.findByRole("alert")).textContent).toContain("no answer");
  stub.getOwnerRecovery?.mockResolvedValue({ code: "DEF567", recovered: "" });
  await click("Show a new code");
  const code = await screen.findByLabelText("Code");
  expect(code.textContent).toBe("DEF567");
  expect(document.activeElement).toBe(code);
  stub.getOwnerRecovery?.mockResolvedValue({ code: "DEF567", recovered: "Sam Lee" });
  const done = await screen.findByText("Sam Lee is back in", undefined, { timeout: 5000 });
  expect(document.activeElement).toBe(done);
  const polls = stub.getOwnerRecovery?.mock.calls.length;
  await new Promise((resolve) => setTimeout(resolve, 2000));
  expect(stub.getOwnerRecovery?.mock.calls.length).toBe(polls);
  await click("Done");
  expect(document.activeElement?.textContent).toBe("Let an owner back in");
}, 15_000);

test("keeps showing the code when the server doesn’t answer for a moment", async () => {
  stub.getStatus?.mockImplementation(async () => checking());
  stub.startOwnerRecovery?.mockResolvedValueOnce({ code: "ABC234", lasts });
  stub.getOwnerRecovery?.mockResolvedValue({ code: "ABC234", recovered: "" });
  await open("Let an owner back in");
  await screen.findByLabelText("Code");
  stub.getStatus?.mockRejectedValueOnce(new Error("no answer"));
  expect(
    await screen.findByText("Something went wrong", undefined, { timeout: 5000 }),
  ).toBeDefined();
  expect((await screen.findByLabelText("Code", undefined, { timeout: 5000 })).textContent).toBe(
    "ABC234",
  );
}, 15_000);

test("doesn’t keep showing a code that ran out when the server can’t tell", async () => {
  stub.getStatus?.mockImplementation(async () => checking());
  stub.startOwnerRecovery?.mockResolvedValueOnce({ code: "ABC234", lasts: { seconds: 0n } });
  stub.getOwnerRecovery?.mockRejectedValue(new Error("no answer"));
  await open("Let an owner back in");
  expect(await screen.findByText("The code no longer works.")).toBeDefined();
});

test("says when the cloud can’t be reached", async () => {
  stub.getStatus?.mockResolvedValue({ ...paired(), connected: false });
  renderApp();
  expect(await screen.findByText("Can’t reach MoneyMap")).toBeDefined();
  change({ problem: create(ProblemSchema, { kind: Problem_Kind.FOLDER_MISSING }) });
  stub.getStatus?.mockResolvedValue({ ...paired(), connected: false });
  expect(
    await screen.findByText("The last one failed", undefined, { timeout: 5000 }),
  ).toBeDefined();
});

test("offers to set the server up when it isn’t running", async () => {
  stub.getStatus?.mockRejectedValue(new ConnectError("not running", Code.Unavailable));
  vi.mocked(install).mockRejectedValue(new Error("lingering is off"));
  renderApp();
  await click("Set up MoneyMap Server");
  expect((await screen.findByRole("alert")).textContent).toContain("lingering is off");
});

test("starts a server that was stopped", async () => {
  stub.getStatus?.mockImplementation(async () => {
    await new Promise((resolve) => setTimeout(resolve, 50));
    throw new ConnectError("not running", Code.Unavailable);
  });
  vi.mocked(installedState).mockResolvedValue("stopped");
  vi.mocked(start).mockRejectedValueOnce(new Error("no access"));
  vi.mocked(start).mockImplementationOnce(async () => {
    stub.getStatus?.mockImplementation(async () => paired());
  });
  renderApp();
  expect(await screen.findByText("MoneyMap Server is stopped")).toBeDefined();
  await click("Start server");
  expect((await screen.findByRole("alert")).textContent).toContain("no access");
  const asked = stub.getStatus?.mock.calls.length ?? 0;
  await waitFor(() => expect(stub.getStatus?.mock.calls.length).toBeGreaterThan(asked + 1), {
    timeout: 10_000,
  });
  expect(screen.getByRole("alert").textContent).toContain("no access");
  await click("Start server");
  expect(await screen.findByText("Your records are online")).toBeDefined();
}, 15_000);

test("says that it’s updating, even if it was opened during the update", async () => {
  stub.getStatus?.mockRejectedValue(new ConnectError("not running", Code.Unavailable));
  vi.mocked(installedState).mockResolvedValue("updating");
  renderApp();
  expect(await screen.findByText("Back in about a minute")).toBeDefined();
});

test.each([
  ["online", async () => paired()],
  ["not paired", async () => ({ ...paired(), paired: false })],
  [
    "stopped",
    async () => {
      throw new ConnectError("not running", Code.Unavailable);
    },
  ],
])("brings back the tray icon while the server is %s", async (_, answer) => {
  stub.getStatus?.mockImplementation(answer);
  vi.mocked(installedState).mockResolvedValue("stopped");
  vi.mocked(isTrayHidden).mockResolvedValue(true);
  vi.mocked(showTray).mockImplementation(async () => {
    vi.mocked(isTrayHidden).mockResolvedValue(false);
  });
  await open("Show the tray icon");
  await waitFor(() => expect(screen.queryByText("Show the tray icon")).toBeNull());
});

test("tells people who aren’t administrators that they can’t change it", async () => {
  stub.getStatus?.mockRejectedValue(new ConnectError("no", Code.PermissionDenied));
  renderApp();
  expect((await screen.findByRole("alert")).textContent).toContain("Only an administrator");
});

test("changes the folder, and says why one doesn’t work", async () => {
  vi.mocked(pickFolder).mockResolvedValue("/usb");
  stub.setBackupFolder?.mockRejectedValueOnce(problem(Problem_Kind.FOLDER_NOT_ALLOWED));
  stub.setBackupFolder?.mockImplementation(async ({ folder }) =>
    change({ folder, isStandardFolder: false, onSameDrive: false }),
  );
  await open("Backups");
  expect(screen.queryByText(/your backups move there/)).toBeNull();
  await click("Choose…");
  expect((await screen.findByRole("dialog")).textContent).toContain("isn’t allowed to write");
  await click("OK");
  await click("Choose…");
  expect(await screen.findByText("/usb")).toBeDefined();
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.queryByText(/same drive/)).toBeNull();
});

test("says that backups move along to another folder, before and after", async () => {
  change({ lastFileAt: timestampFromMs(Date.now()), lastBackupAt: timestampFromMs(Date.now()) });
  vi.mocked(pickFolder).mockResolvedValue("/usb");
  stub.setBackupFolder?.mockImplementation(async ({ folder }) => ({
    ...change({ folder }),
    backupsMoved: 13,
  }));
  await open("Backups");
  expect(screen.getByText(/your backups move there/)).toBeDefined();
  await click("Choose…");
  expect((await screen.findByRole("dialog")).textContent).toContain(
    "Your 13 backups are now in /usb",
  );
  await click("OK");
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
});

test("says when a backup worked, and goes back home", async () => {
  stub.backUpNow?.mockImplementation(async () =>
    change({ lastBackupAt: timestampFromMs(Date.now()), lastFileAt: timestampFromMs(Date.now()) }),
  );
  await open("Backups");
  await click("Back up now");
  expect((await screen.findByRole("dialog")).textContent).toContain("/data/backups");
  expect(screen.getByRole("heading", { name: "Backup successful" })).toBeDefined();
  await click("OK");
  expect(await screen.findByText("Your records are online")).toBeDefined();
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("says which backups couldn’t be moved, also to someone who left the page", async () => {
  let finish = () => {};
  stub.setBackupFolder?.mockReturnValue(
    new Promise((resolve) => {
      finish = () =>
        resolve({ ...change({ folder: "F:\\Backups" }), backupsLeftIn: "E:\\MoneyMap backups" });
    }),
  );
  vi.mocked(pickFolder).mockResolvedValue("F:\\Backups");
  await open("Backups");
  await click("Choose…");
  expect(await screen.findByRole("button", { name: "Moving…" })).toBeDefined();
  await click("Done");
  expect(await screen.findByRole("heading", { name: "Your records are online" })).toBeDefined();
  finish();
  expect((await screen.findByRole("dialog")).textContent).toContain(
    "still in E:\\MoneyMap backups",
  );
  await click("OK");
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
});

test("says when there was nothing new to back up", async () => {
  const at = (day: number) => timestampFromMs(Date.UTC(2026, 0, day, 8));
  stub.backUpNow?.mockImplementation(async () => ({
    ...change({ lastFileAt: at(5), lastBackupAt: at(9) }),
    unchanged: true,
  }));
  await open("Backups");
  await click("Back up now");
  expect((await screen.findByRole("dialog")).textContent).toContain("January 5, 2026 at 3:00 AM");
  expect(screen.getByRole("heading", { name: "Already backed up" })).toBeDefined();
  await click("OK");
  const row = await screen.findByRole("button", { name: /Backups/ });
  await waitFor(() => expect(document.activeElement).toBe(row));
  fireEvent.click(row);
  expect(await screen.findByText(/Last one January 5, 2026/)).toBeDefined();
  expect(screen.getByText(/No changes as of January 9, 2026/)).toBeDefined();
});

test("says how a backup went even if the server doesn’t answer meanwhile", async () => {
  let finish = () => {};
  stub.backUpNow?.mockReturnValue(
    new Promise((resolve) => {
      finish = () => resolve(change({}));
    }),
  );
  await open("Backups");
  await click("Back up now");
  stub.getStatus?.mockRejectedValue(new ConnectError("busy", Code.DeadlineExceeded));
  expect(
    await screen.findByText("Something went wrong", undefined, { timeout: 5000 }),
  ).toBeDefined();
  finish();
  expect(await screen.findByRole("heading", { name: "Backup successful" })).toBeDefined();
});

test("says when there are no records to back up yet", async () => {
  stub.backUpNow?.mockRejectedValue(problem(Problem_Kind.NOTHING_SAVED));
  await open("Backups");
  await click("Back up now");
  expect(await screen.findByRole("heading", { name: "Nothing to back up" })).toBeDefined();
});

test("says why a backup failed, also after leaving its screen", async () => {
  let fail = (_: Error) => {};
  stub.backUpNow?.mockReturnValue(new Promise((_, reject) => (fail = reject)));
  await open("Backups");
  await click("Back up now");
  await click("Back");
  fail(problem(Problem_Kind.DISK_FULL));
  const dialog = await screen.findByRole("dialog");
  expect(dialog.textContent).toContain("Backup failed");
  expect(dialog.textContent).toContain("isn’t enough space");
});

test("offers the latest backup first, and older ones when asked", async () => {
  const made = (day: number) => ({
    path: `/data/backups/${day}`,
    madeAt: timestampFromMs(Date.UTC(2026, 0, day, 8)),
    sizeBytes: 37_800n,
  });
  stub.listBackups?.mockResolvedValue({
    backups: [
      { ...made(9), beforeUpdate: true },
      { ...made(8), beforeRestore: true },
      { ...made(7), sizeBytes: 4_200_000n },
    ],
  });
  stub.inspectBackup?.mockResolvedValue({ accounts: 1n, transactions: 2n });
  await open("Backups");
  await click("Restore a backup…");
  expect(await screen.findByText("January 9, 2026 at 3:00 AM")).toBeDefined();
  expect(screen.getByText(/, before an update\./)).toBeDefined();
  expect(screen.queryByText("January 8, 2026 at 3:00 AM")).toBeNull();
  await click("Restore the latest");
  expect(await screen.findByText("Replace your records?")).toBeDefined();
  expect(stub.inspectBackup).toHaveBeenCalledWith({ path: "/data/backups/9", recoveryKey: "" });
  await click("Cancel");
  await click("Restore a backup…");
  await click("Choose an older one");
  const rows = screen.getAllByRole("listitem").map((row) => row.textContent);
  expect(rows).toEqual([
    "January 9, 2026 at 3:00 AMLatest · Before an update38 KB",
    "January 8, 2026 at 3:00 AMBefore a restore38 KB",
    "January 7, 2026 at 3:00 AM4.2 MB",
  ]);
  await click(/January 7, 2026/);
  await waitFor(() =>
    expect(stub.inspectBackup).toHaveBeenLastCalledWith({
      path: "/data/backups/7",
      recoveryKey: "",
    }),
  );
});

test("opens one dialog at a time", async () => {
  let answer = (_: string) => {};
  vi.mocked(pickFolder).mockReturnValue(new Promise((resolve) => (answer = resolve)));
  await open("Backups");
  const choose = await screen.findByRole<HTMLButtonElement>("button", { name: "Choose…" });
  fireEvent.click(choose);
  await waitFor(() => expect(choose.disabled).toBe(true));
  answer("");
  await waitFor(() => expect(choose.disabled).toBe(false));
});

test("doesn’t change the folder when the person cancels", async () => {
  vi.mocked(pickFolder).mockResolvedValue("");
  await open("Backups");
  await click("Choose…");
  await waitFor(() => expect(pickFolder).toHaveBeenCalledWith("/data/backups"));
  expect(stub.setBackupFolder).not.toHaveBeenCalled();
});

test("says when a dialog of the system doesn’t open", async () => {
  vi.mocked(pickFolder).mockRejectedValue(new Error("no folder dialog"));
  vi.mocked(pickBackup).mockRejectedValue(new Error("no file dialog"));
  stub.listBackups?.mockResolvedValue({ backups: [] });
  await open("Backups");
  await click("Choose…");
  expect(await screen.findByRole("heading", { name: "Folder not changed" })).toBeDefined();
  expect(screen.getByText("no folder dialog")).toBeDefined();
  await click("OK");
  await waitFor(() => expect(screen.queryByText("no folder dialog")).toBeNull());
  await click("Restore a backup…");
  await click("Choose a file…");
  expect(await screen.findByText("no file dialog")).toBeDefined();
});

test("shows the last thing that went wrong with a backup to restore", async () => {
  vi.mocked(pickBackup)
    .mockResolvedValueOnce("/usb/broken.age")
    .mockRejectedValueOnce(new Error("no file dialog"))
    .mockResolvedValueOnce("/usb/broken.age");
  stub.listBackups?.mockResolvedValue({ backups: [] });
  stub.inspectBackup?.mockRejectedValue(problem(Problem_Kind.BACKUP_DAMAGED));
  await open("Backups");
  await click("Restore a backup…");
  await click("Choose a file…");
  expect(await screen.findByText(/or it’s damaged/)).toBeDefined();
  await click("Choose a file…");
  expect(await screen.findByText("no file dialog")).toBeDefined();
  await click("Choose a file…");
  expect(await screen.findByText(/or it’s damaged/)).toBeDefined();
});

test("changes the schedule", async () => {
  stub.setBackupSchedule?.mockImplementation(async ({ schedule }) => change({ schedule }));
  await open("Backups");
  fireEvent.change(await screen.findByLabelText("Day"), { target: { value: "5" } });
  await waitFor(() => expect(backup.schedule?.weekday).toBe(5));
  fireEvent.change(screen.getByLabelText("Time"), { target: { value: "22" } });
  await waitFor(() =>
    expect(stub.setBackupSchedule).toHaveBeenLastCalledWith({
      schedule: { weekly: true, weekday: 5, hour: 22 },
    }),
  );
});

test("asks to save the recovery key until the person says they have", async () => {
  stub.getRecoveryKey?.mockResolvedValue({ recoveryKey: "AGE-SECRET-KEY-PQ-1TEST" });
  stub.confirmRecoveryKey?.mockImplementation(async () => change({ recoveryKeyConfirmed: true }));
  vi.mocked(saveRecoveryKey).mockResolvedValue(true);
  await open("Not saved yet");
  expect(await screen.findByText("AGE-SECRET-KEY-PQ-1TEST")).toBeDefined();
  await click("Save to a file…");
  expect(await screen.findByRole("button", { name: "Saved" })).toBeDefined();
  await click("I’ve saved it");
  await click(/Recovery key/);
  expect(screen.queryByRole("button", { name: "I’ve saved it" })).toBeNull();
});

test("asks for the recovery key of another household’s backup", async () => {
  vi.mocked(pickBackup).mockResolvedValue("/usb/deleted.db.gz.age");
  stub.listBackups?.mockResolvedValue({ backups: [] });
  stub.inspectBackup?.mockImplementation(async ({ recoveryKey }) => {
    if (!recoveryKey) throw problem(Problem_Kind.OTHER_HOUSEHOLD);
    if (recoveryKey !== "AGE-OLD") throw problem(Problem_Kind.WRONG_KEY);
    return { accounts: 1n, transactions: 2n, otherHousehold: true, currency: "USD" };
  });
  stub.restoreBackup?.mockImplementation(async () => change({}));
  await open("Backups");
  await click("Restore a backup…");
  await click("Choose a file…");
  const key = await screen.findByLabelText("Recovery key");
  expect(screen.getByText(/from another household/)).toBeDefined();
  expect(screen.queryByText("That recovery key doesn’t open this backup.")).toBeNull();
  fireEvent.change(key, { target: { value: "AGE-WRONG" } });
  await click("Open backup");
  expect(await screen.findByText("That recovery key doesn’t open this backup.")).toBeDefined();
  fireEvent.change(key, { target: { value: "AGE-OLD" } });
  await click("Open backup");
  expect(await screen.findByText(/main currency \(USD\)/)).toBeDefined();
  await click("Replace and restore");
  expect(await screen.findByText(/now has the records/)).toBeDefined();
  expect(stub.restoreBackup).toHaveBeenCalledWith({
    path: "/usb/deleted.db.gz.age",
    recoveryKey: "AGE-OLD",
  });
});

test("restores a backup from another computer with its recovery key", async () => {
  vi.mocked(pickBackup).mockResolvedValue("/usb/old.age");
  stub.listBackups?.mockResolvedValue({ backups: [] });
  stub.inspectBackup?.mockImplementation(async ({ recoveryKey }) => {
    if (recoveryKey === "right") return { accounts: 1n, transactions: 1234n };
    throw problem(Problem_Kind.WRONG_KEY);
  });
  stub.restoreBackup?.mockImplementation(async () => change({}));
  await open("Backups");
  await click("Restore a backup…");
  await click("Choose a file…");
  const key = await screen.findByLabelText("Recovery key");
  expect(screen.queryByText(/doesn’t open this backup/)).toBeNull();
  fireEvent.change(key, { target: { value: "wrong" } });
  await click("Open backup");
  expect(await screen.findByText(/doesn’t open this backup/)).toBeDefined();
  fireEvent.change(screen.getByLabelText("Recovery key"), { target: { value: "right" } });
  await click("Open backup");
  expect(await screen.findByText("1,234 transactions")).toBeDefined();
  expect(screen.getByText("1 account")).toBeDefined();
  expect(stub.restoreBackup).not.toHaveBeenCalled();
  await click("Replace and restore");
  expect(await screen.findByText("Restored")).toBeDefined();
  expect(stub.restoreBackup).toHaveBeenCalledWith({ path: "/usb/old.age", recoveryKey: "right" });
});

test("says when backups are failing", async () => {
  change({ problem: create(ProblemSchema, { kind: Problem_Kind.FOLDER_MISSING }) });
  vi.mocked(pickFolder).mockResolvedValue("/usb");
  stub.setBackupFolder?.mockImplementation(async ({ folder }) =>
    change({ folder, problem: undefined }),
  );
  renderApp();
  expect((await screen.findByRole("alert")).textContent).toContain("USB or network drive");
  await click("Choose folder…");
  expect(await screen.findByText("Your records are online")).toBeDefined();
});

test("updates when asked, and waits while the server restarts", async () => {
  let update = create(UpdateStatusSchema, { canUpdate: true, latestVersion: "1.1.0" });
  stub.getStatus?.mockImplementation(async () => ({ ...paired(), version: "1.0.0", update }));
  stub.updateNow?.mockImplementation(async () => {
    update = { ...update, state: UpdateState.INSTALLING };
    return { update };
  });
  vi.useFakeTimers({ shouldAdvanceTime: true });
  renderApp();
  await click(/1.1.0 is available/);
  await click("Update now");
  expect(await screen.findByText("Updating to 1.1.0")).toBeDefined();
  stub.getStatus?.mockImplementation(async () => {
    throw new ConnectError("not running", Code.Unavailable);
  });
  await vi.advanceTimersByTimeAsync(3000);
  expect(await screen.findByText("Back in about a minute")).toBeDefined();
  await vi.advanceTimersByTimeAsync(15 * 60_000);
  expect(await screen.findByText("MoneyMap Server isn’t running")).toBeDefined();
  vi.useRealTimers();
});

test("says why an update couldn’t start", async () => {
  let update = create(UpdateStatusSchema, { canUpdate: true, latestVersion: "1.1.0" });
  stub.getStatus?.mockImplementation(async () => ({ ...paired(), version: "1.0.0", update }));
  stub.updateNow?.mockImplementation(async () => {
    update = { ...update, state: UpdateState.FAILED, problem: "no internet" };
    return { update };
  });
  await open("1.1.0 is available");
  await click("Update now");
  expect((await screen.findByRole("alert")).textContent).toBe("no internet");
});

test("goes back home if there’s no update after all", async () => {
  let update = create(UpdateStatusSchema, { canUpdate: true, state: UpdateState.FAILED });
  stub.getStatus?.mockImplementation(async () => ({ ...paired(), version: "1.0.0", update }));
  stub.updateNow?.mockImplementation(async () => {
    update = create(UpdateStatusSchema, { canUpdate: true, latestVersion: "1.0.0" });
    return { update };
  });
  await open("The update didn’t work");
  await click("Try again");
  expect(await screen.findByText("Up to date")).toBeDefined();
  update = { ...update, latestVersion: "1.1.0" };
  expect(await screen.findByText("1.1.0 is available", undefined, { timeout: 5000 })).toBeDefined();
});

test("shows an update on a computer that isn’t paired", async () => {
  const update = create(UpdateStatusSchema, {
    canUpdate: true,
    latestVersion: "1.1.0",
    state: UpdateState.INSTALLING,
  });
  stub.getStatus?.mockResolvedValue({ ...paired(), paired: false, pairingCode: "ABC234", update });
  renderApp();
  expect(await screen.findByText("Updating to 1.1.0")).toBeDefined();
});

test("a new version isn’t called up to date while it can still be replaced", async () => {
  const update = create(UpdateStatusSchema, {
    canUpdate: true,
    latestVersion: "1.1.0",
    state: UpdateState.RESTARTING,
  });
  stub.getStatus?.mockImplementation(async () => ({ ...paired(), version: "1.1.0", update }));
  renderApp();
  expect(await screen.findByText("Checking that version 1.1.0 works")).toBeDefined();
  expect(screen.queryByText("Up to date")).toBeNull();
});

test("says why an update didn’t work", async () => {
  const update = create(UpdateStatusSchema, {
    canUpdate: true,
    latestVersion: "1.1.0",
    state: UpdateState.FAILED,
    problem: "it crashed",
  });
  stub.getStatus?.mockResolvedValue({ ...paired(), update });
  await open("The update didn’t work");
  expect((await screen.findByRole("alert")).textContent).toBe("it crashed");
  expect(screen.getByRole("button", { name: "Try again" })).toBeDefined();
});

test.each([
  ["", { clock: TORONTO, timeZone: "America/Toronto" }],
  [", also with a server that only sends its name", { clock: [], timeZone: "America/Toronto" }],
])("times are in the household’s time zone%s", (_, zone) => {
  const now = new Date("2026-12-23T04:30:00Z"); // still December 22 in Toronto
  const at = (text: string) => moment(timestampFromMs(Date.parse(text)), zone, now);
  expect(at("2026-12-23T08:00:00Z")).toBe("tomorrow at 3:00 AM");
  expect(at("2026-12-22T08:00:00Z")).toBe("today at 3:00 AM");
  expect(at("2026-12-01T08:00:00Z")).toBe("December 1, 2026 at 3:00 AM");
  expect(at("2026-07-02T03:59:00Z")).toBe("July 1, 2026 at 11:59 PM");
});
