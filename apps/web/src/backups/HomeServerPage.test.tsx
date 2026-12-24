import { create, type MessageInitShape } from "@bufbuild/protobuf";
import {
  type ClientMessage,
  ServerStatusSchema,
  SetBackupScheduleRequestSchema,
} from "@moneymap/contract/home";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { createStore } from "zustand/vanilla";
import { HouseholdContext } from "../app/household";
import type { HouseholdClient } from "../data/client";
import type { Role } from "../data/model";
import { Whereabouts } from "../data/presence";
import { BackupAlert } from "./BackupAlert";
import { HomeServerPage } from "./HomeServerPage";

afterEach(cleanup);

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
  const client = {
    id: role,
    store: createStore(() => ({ status: "live", role })),
    ask,
    presence: new Whereabouts(),
  } as unknown as HouseholdClient;
  const me = { userId: "u_1", name: "Jordan Lee", role };
  render(
    <QueryClientProvider client={new QueryClient()}>
      <HouseholdContext value={{ client, me, people: [me] }}>
        <BackupAlert />
        <HomeServerPage />
      </HouseholdContext>
    </QueryClientProvider>,
  );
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
