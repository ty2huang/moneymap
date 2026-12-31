import { HouseholdClient } from "@moneymap/client/data/client";
import type { Role } from "@moneymap/client/data/model";
import { approveMove } from "@moneymap/client/data/oneOff";
import { cleanup, fireEvent, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { browser } from "../app/browser";
import { HouseholdContext } from "../app/household";
import { HouseholdPage } from "./HouseholdPage";
import { OutsideActions } from "./OutsideActions";
import { base64, OnLinkedDevice, renderWithQueries, stubCloud } from "./testCloud";

vi.mock(import("@moneymap/client/data/oneOff"), async (original) => ({
  ...(await original()),
  approveMove: vi.fn(),
}));

const jordan = { id: "u_1", name: "Jordan Lee", email: "jordan@example.com" };
const sam = { id: "u_2", name: "Sam Park", email: "sam@example.com" };

let state: string;

beforeEach(() => {
  state = "MOVE_STATE_NOT_APPROVED";
  stubCloud({
    GetHousehold: () => ({
      household: {
        id: "h_1",
        server: { label: "Office PC", state: "SERVER_STATE_ONLINE" },
        move: { id: "m_1", serverLabel: "New PC", state },
      },
      members: [
        { user: jordan, role: "ROLE_OWNER" },
        { user: sam, role: "ROLE_EDITOR" },
      ],
    }),
    CreateAccessToken: () => ({
      accessToken: "t",
      url: "wss://home.example/ws",
      channelKey: base64(new Uint8Array(32).fill(1)),
    }),
  });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  localStorage.clear();
});

const renderFor = (user: typeof jordan, page: ReactNode) =>
  renderWithQueries(<OnLinkedDevice user={user}>{page}</OnLinkedDevice>);

const LOOKS_AGAIN_WITHIN = 5000;
const LABEL = "Enter the code it shows";
const WAITING = /Waiting for an owner to enter the code that New PC shows\.$/;

test("an owner lets the records go to the computer that shows the code", async () => {
  renderFor(jordan, <HouseholdPage householdId="h_1" userId={jordan.id} />);
  expect(await screen.findByText("Open MoneyMap Server on New PC to see its code.")).toBeDefined();
  const type = (value: string) =>
    fireEvent.change(screen.getByLabelText(LABEL), { target: { value } });
  const copy = async () =>
    fireEvent.click(await screen.findByRole("button", { name: "Copy the records" }));
  await copy();
  expect(screen.getByRole("alert").textContent).toContain("Enter the 6 characters");
  expect(approveMove).not.toHaveBeenCalled();

  vi.mocked(approveMove).mockResolvedValueOnce("wrong-code").mockResolvedValueOnce("approved");
  type("abc235");
  await copy();
  expect(await screen.findByText(/^That’s not the code it shows/)).toBeDefined();
  type("ABC234");
  await copy();
  expect(await screen.findByText(/^Copying the records/)).toBeDefined();
  expect(screen.queryByLabelText(LABEL)).toBeNull();
  expect(vi.mocked(approveMove).mock.calls.map(([, typed]) => typed)).toEqual([
    { moveId: "m_1", code: "ABC235" },
    { moveId: "m_1", code: "ABC234" },
  ]);
});

test("what an owner typed stays while a computer can’t be reached for a moment", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  renderFor(jordan, <HouseholdPage householdId="h_1" userId={jordan.id} />);
  const field = await screen.findByLabelText<HTMLInputElement>(LABEL);
  const copy = screen.getByRole<HTMLButtonElement>("button", { name: "Copy the records" });
  fireEvent.change(field, { target: { value: "ABC" } });

  state = "MOVE_STATE_OLD_SERVER_UNREACHABLE";
  await vi.advanceTimersByTimeAsync(LOOKS_AGAIN_WITHIN);
  expect(await screen.findByText(/^New PC can’t reach Office PC/)).toBeDefined();
  expect(copy.disabled).toBe(true);
  state = "MOVE_STATE_NOT_APPROVED";
  await vi.advanceTimersByTimeAsync(LOOKS_AGAIN_WITHIN);
  await vi.waitFor(() => expect(copy.disabled).toBe(false));
  expect(screen.getByLabelText(LABEL)).toBe(field);
  expect(field.value).toBe("ABC");
});

test("others see that it waits for an owner", async () => {
  renderFor(sam, <HouseholdPage householdId="h_1" userId={sam.id} />);
  expect(await screen.findByText(WAITING)).toBeDefined();
  expect(screen.queryByLabelText(LABEL)).toBeNull();
});

test.each<[Role, RegExp]>([
  ["owner", /choose “Manage household” and enter the code that New PC shows\.$/],
  ["editor", WAITING],
])("says so to an %s where the household can’t be opened", async (role, text) => {
  const client = new HouseholdClient({
    device: browser,
    getAccess: () => new Promise(() => {}),
    appVersion: "",
  });
  const me = { userId: jordan.id, name: jordan.name, role, hasLeft: false };
  renderFor(
    jordan,
    <HouseholdContext value={{ client, me, people: [me] }}>
      <OutsideActions
        householdId="h_1"
        others={[]}
        onOpen={() => {}}
        onManage={() => {}}
        onDevices={() => {}}
      />
    </HouseholdContext>,
  );
  expect(await screen.findByText(text)).toBeDefined();
});
