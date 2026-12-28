import { create, type MessageInitShape } from "@bufbuild/protobuf";
import { runBackupTask } from "@moneymap/client/backups/backupTask";
import type { HouseholdClient } from "@moneymap/client/data/client";
import type { Role } from "@moneymap/client/data/model";
import { Whereabouts } from "@moneymap/client/data/presence";
import { setHouseholdClock } from "@moneymap/client/lib/dates";
import { TORONTO } from "@moneymap/client/lib/testClock";
import {
  BackupTask_Problem,
  BackupTask_State,
  type ClientMessage,
  Error_Code,
  ListBackupsResponseSchema,
  ServerStatusSchema,
  SetBackupScheduleRequestSchema,
} from "@moneymap/contract/home";
import { QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createStore } from "zustand/vanilla";
import { HouseholdContext } from "../app/household";
import { newQueryClient } from "../app/queries";
import { BackupAlert } from "./BackupAlert";
import { BackupResult } from "./BackupResult";
import { HomeServerPage } from "./HomeServerPage";

beforeEach(() => setHouseholdClock(TORONTO, "America/Toronto"));
afterEach(cleanup);

function Page() {
  const [isOpen, setIsOpen] = useState(true);
  return (
    <>
      <BackupAlert />
      {isOpen && <HomeServerPage />}
      <button type="button" onClick={() => setIsOpen(!isOpen)}>
        Another page
      </button>
      <BackupResult />
    </>
  );
}

function renderClient(role: Role, ask: (message: ClientMessage["message"]) => Promise<unknown>) {
  const client = {
    id: role,
    store: createStore(() => ({ status: "live", role })),
    ask,
    presence: new Whereabouts(() => true),
  } as unknown as HouseholdClient;
  const me = { userId: "u_1", name: "Jordan Lee", role };
  render(
    <QueryClientProvider client={newQueryClient()}>
      <HouseholdContext value={{ client, me, people: [me] }}>
        <Page />
      </HouseholdContext>
    </QueryClientProvider>,
  );
}

function renderPage(role: Role, status: MessageInitShape<typeof ServerStatusSchema>) {
  const now = create(ServerStatusSchema, {
    version: "1.2.3",
    timeZone: "America/Toronto",
    backupSchedule: { hour: 3 },
    ...status,
  } as MessageInitShape<typeof ServerStatusSchema>);
  const ask = vi.fn(async (message: ClientMessage["message"]) => ({
    case: "serverStatus",
    value:
      message.case === "setBackupSchedule"
        ? { ...now, backupSchedule: message.value.schedule }
        : now,
  }));
  renderClient(role, ask);
  return ask;
}

test("owners can change the schedule", async () => {
  const ask = renderPage("owner", { backupFolder: "/mnt/usb" });
  expect(await screen.findByText("Every day at 3:00am")).toBeDefined();
  fireEvent.click(screen.getByRole("button", { name: "Change the backup schedule" }));
  const choose = (label: string, value: string) =>
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  choose("How often", "week");
  choose("Day", "5");
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() =>
    expect(ask).toHaveBeenLastCalledWith({
      case: "setBackupSchedule",
      value: create(SetBackupScheduleRequestSchema, {
        schedule: { weekly: true, weekday: 5, hour: 3 },
      }),
    }),
  );
  expect(await screen.findByText("Every Friday at 3:00am")).toBeDefined();
});

test("says which time zone it’s in, and that it follows the server", async () => {
  renderPage("viewer", {});
  const help = await screen.findByRole("button", { name: "About the time zone" });
  expect(help.closest(".server-row")?.textContent).toContain("Eastern — Toronto");
  // Tooltips only open for focus from the keyboard.
  fireEvent.keyDown(document.body, { key: "Tab" });
  act(() => help.focus());
  expect((await screen.findByRole("tooltip")).textContent).toContain(
    "always the same as the server’s",
  );
});

test("others can only see it", async () => {
  renderPage("editor", { backupFailing: true });
  expect(await screen.findByText("Every day at 3:00am")).toBeDefined();
  expect(screen.queryByRole("button", { name: "Change the backup schedule" })).toBeNull();
  expect(screen.getByRole("alert").textContent).toContain("The latest try failed");
  expect(screen.queryByRole("img", { name: "Backups aren’t working" })).toBeNull();
});

test("the sidebar warns owners when backups fail", async () => {
  renderPage("owner", { backupFailing: true });
  expect(await screen.findByRole("img", { name: "Backups aren’t working" })).toBeDefined();
});

type Result = MessageInitShape<typeof ServerStatusSchema>["backupTask"];

// A server that takes one more question to finish a backup or restore. The app can lose the connection just before or
// after the answer that it has started, as it does when restoring.
function serve(result: Result, { cutOff = "", startError = 0, folderMissing = false } = {}) {
  const started: ClientMessage["message"][] = [];
  let left = 0;
  let isDown = false;
  renderClient("owner", async (message) => {
    if (message.case === "startBackup" || message.case === "startRestore") {
      if (startError) return { case: "error", value: { code: startError } };
      started.push(message);
      left = 2;
      isDown = cutOff === "after";
      if (cutOff === "before") throw new Error("The connection was lost");
    } else if (isDown) {
      isDown = false;
      throw new Error("The connection was lost");
    }
    if (message.case === "listBackups") {
      const at = (day: number) => ({ seconds: BigInt(Date.UTC(2026, 11, day, 8) / 1000) });
      if (folderMissing) {
        return { case: "backups", value: create(ListBackupsResponseSchema, { folderMissing }) };
      }
      const backups = [
        { id: "new", madeAt: at(24) },
        { id: "replaced", madeAt: at(23), beforeRestore: true },
        { id: "old", madeAt: at(22), beforeUpdate: true },
      ];
      return { case: "backups", value: create(ListBackupsResponseSchema, { backups }) };
    }
    const id = started.at(-1)?.value;
    const backupTask = id &&
      "taskId" in id && {
        id: id.taskId,
        ...(--left > 0 ? { state: BackupTask_State.RUNNING } : result),
      };
    return {
      case: "serverStatus",
      value: create(ServerStatusSchema, {
        timeZone: "America/Toronto",
        backupSchedule: { hour: 3 },
        canManageBackups: true,
        ...(backupTask && { backupTask }),
      }),
    };
  });
  return started;
}

const press = async (name: string) => fireEvent.click(await screen.findByRole("button", { name }));
const SOON = { timeout: 5000 };

test("an owner backs up now and is told that it worked", async () => {
  serve({ state: BackupTask_State.DONE });
  await press("Back up now");
  expect(await screen.findByRole("button", { name: "Backing up…" })).toBeDefined();
  await press("Another page");
  expect(await screen.findByRole("dialog", { name: "Backup successful" }, SOON)).toBeDefined();
  await press("OK");
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
});

test("an owner is told that there was nothing new to back up", async () => {
  serve({ state: BackupTask_State.DONE, unchanged: true });
  await press("Back up now");
  const dialog = await screen.findByRole("dialog", { name: "Already backed up" }, SOON);
  expect(dialog.textContent).toContain("Nothing has changed");
});

test("an owner is told why a backup didn’t work", async () => {
  serve({ state: BackupTask_State.FAILED, problem: BackupTask_Problem.DISK_FULL });
  await press("Back up now");
  const dialog = await screen.findByRole("dialog", { name: "Backup failed" }, SOON);
  expect(dialog.textContent).toContain("isn’t enough space");
});

test("an owner is told that there are no records to back up yet", async () => {
  serve({ state: BackupTask_State.FAILED, problem: BackupTask_Problem.NOTHING_SAVED });
  await press("Back up now");
  expect(await screen.findByRole("dialog", { name: "Nothing to back up" }, SOON)).toBeDefined();
});

test("doesn’t wait forever for a drive that doesn’t answer", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  serve({ state: BackupTask_State.RUNNING });
  await press("Back up now");
  await vi.advanceTimersByTimeAsync(301_000);
  expect(await screen.findByRole("dialog", { name: "Still running" })).toBeDefined();
  expect(screen.getByRole("button", { name: "Back up now", hidden: true })).toBeDefined();
  vi.useRealTimers();
});

test("doesn’t say that there are no backups when their folder is missing", async () => {
  serve({}, { folderMissing: true });
  await press("Restore a backup");
  expect(await screen.findByText(/its drive isn’t connected/)).toBeDefined();
  expect(screen.queryByText("There are no backups yet.")).toBeNull();
  expect(screen.queryByRole("button", { name: "Replace and restore" })).toBeNull();
});

test("says when another backup is running", async () => {
  serve({}, { startError: Error_Code.BUSY });
  await press("Back up now");
  const dialog = await screen.findByRole("dialog", { name: "Backup failed" });
  expect(dialog.textContent).toContain("is running");
});

test("doesn’t claim that a backup worked if the server forgot about it", async () => {
  serve({ id: "another", state: BackupTask_State.DONE });
  await press("Back up now");
  const dialog = await screen.findByRole("dialog", { name: "Backup failed" }, SOON);
  expect(dialog.textContent).toContain("isn’t clear");
});

test.each(["before", "after"])("a restore cuts the connection %s it’s answered", async (cutOff) => {
  const madeAt = { seconds: BigInt(Date.UTC(2026, 11, 24, 21) / 1000) };
  const started = serve(
    { state: BackupTask_State.DONE, replaced: { madeAt, beforeRestore: true } },
    { cutOff },
  );
  await press("Restore a backup");
  expect(await screen.findAllByRole("radio")).toHaveLength(1);
  await press("Replace and restore");
  expect(await screen.findByRole("button", { name: "Restoring…", hidden: false })).toBeDefined();
  // As with the browser's Back button.
  fireEvent.click(screen.getByRole("button", { name: "Another page", hidden: true }));
  expect(screen.queryByRole("dialog")).toBeNull();
  const dialog = await screen.findByRole("dialog", { name: "Backup restored" }, SOON);
  expect(dialog.textContent).toContain("3:00am on Dec 24, 2026");
  expect(dialog.textContent).toContain(
    "To undo this, restore the backup from 4:00pm on Dec 24, 2026 that says “Before a restore”.",
  );
  expect(started).toMatchObject([{ case: "startRestore", value: { backupId: "new" } }]);
});

test("times and the time zone change together, also in a dialog that’s open", async () => {
  serve({ state: BackupTask_State.DONE });
  await press("Restore a backup");
  const dialog = await screen.findByRole("dialog");
  await screen.findAllByRole("radio");
  expect(dialog.textContent).toContain("3:00am on Dec 24, 2026");
  act(() => setHouseholdClock([{ utcOffsetSeconds: 0 }], "Europe/London"));
  expect(dialog.textContent).toContain("8:00am on Dec 24, 2026");
  expect(screen.queryByText("Eastern — Toronto")).toBeNull();
  expect(screen.getByText("London")).toBeDefined();
});

test.each([
  ["there were no records before", undefined],
  ["the records were the same", { id: "new" }],
])("a restore has nothing to undo if %s", async (_, replaced) => {
  serve({ state: BackupTask_State.DONE, replaced });
  await press("Restore a backup");
  await screen.findAllByRole("radio");
  await press("Replace and restore");
  const dialog = await screen.findByRole("dialog", { name: "Backup restored" }, SOON);
  expect(dialog.textContent).not.toContain("undo");
});

test("an owner restores an older backup", async () => {
  const started = serve({ state: BackupTask_State.FAILED, problem: BackupTask_Problem.WRONG_KEY });
  await press("Restore a backup");
  await press("Choose an older one");
  expect(screen.getByRole("radio", { name: /Dec 23.*Before a restore/ })).toBeDefined();
  fireEvent.click(screen.getByRole("radio", { name: /Dec 22.*Before an update/ }));
  await press("Replace and restore");
  const dialog = await screen.findByRole("dialog", { name: "Restore failed" }, SOON);
  expect(dialog.textContent).toContain("recovery key");
  expect(screen.getAllByRole("dialog")).toHaveLength(1);
  expect(started).toMatchObject([{ value: { backupId: "old" } }]);
});

test("gives up on a server that stays away, but not because the computer slept", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "Date"], shouldAdvanceTime: true });
  let isAway = true;
  let id = "";
  const client = {
    store: createStore(() => ({ status: "live" })),
    ask: async (message: ClientMessage["message"]) => {
      if (message.case === "startBackup") id = message.value.taskId;
      if (isAway) throw new Error("The connection was lost");
      const backupTask = { id, state: BackupTask_State.DONE };
      return { case: "serverStatus", value: create(ServerStatusSchema, { backupTask }) };
    },
  } as unknown as HouseholdClient;

  const lost = expect(runBackupTask(client, null)).rejects.toThrow("isn’t clear");
  await vi.advanceTimersByTimeAsync(150_000);
  await lost;

  const found = runBackupTask(client, null);
  await vi.advanceTimersByTimeAsync(1500);
  vi.setSystemTime(Date.now() + 3_600_000);
  isAway = false;
  await vi.advanceTimersByTimeAsync(1500);
  expect((await found).backupTask?.id).toBe(id);
  vi.useRealTimers();
});

test("isn’t offered by a server that doesn’t say it can", async () => {
  renderPage("owner", {});
  expect(await screen.findByText("Every day at 3:00am")).toBeDefined();
  expect(screen.queryByRole("button", { name: "Back up now" })).toBeNull();
});
