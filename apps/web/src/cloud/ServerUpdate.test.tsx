import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { showFirstPage } from "../app/OpenHousehold";
import { kept } from "./__mocks__/deviceStore";
import { CloudApp } from "./CloudApp";
import { HouseholdPage } from "./HouseholdPage";
import { linkedAnswer, refusal, renderWithQueries, stubCloud, thisDevice } from "./testCloud";

vi.mock("./deviceStore");

const jordan = { id: "u_1", name: "Jordan Lee", email: "jordan@example.com" };
const sam = { id: "u_2", name: "Sam Park", email: "sam@example.com" };
const channelKey = btoa(String.fromCharCode(...new Uint8Array(32).fill(1)));

const OLD = {
  id: "s_1",
  label: "Office PC",
  state: "SERVER_STATE_ONLINE",
  version: "0.3.0",
  latestVersion: "0.4.0",
  canUpdate: true,
  protocol: 1,
  channelKey,
};
const NEW = { ...OLD, version: "0.4.0", protocol: 1000 };

function open(server: object, { user = jordan, isRefused = false, move = {} } = {}) {
  let now = server;
  const connected = vi.fn();
  vi.stubGlobal(
    "WebSocket",
    class {
      constructor(url: string) {
        connected(url);
      }
      close() {}
    },
  );
  const household = () => ({
    id: "h_1",
    name: "The Lee Household",
    currency: "CAD",
    myRole: user === jordan ? "ROLE_OWNER" : "ROLE_EDITOR",
    server: now,
    ...move,
  });
  const update = vi.fn((_: object) => {
    if (isRefused) return refusal(400, "failed_precondition");
    now = { ...now, state: "SERVER_STATE_UPDATING" };
    return {};
  });
  stubCloud({
    GetMe: () => ({ user, households: [household()] }),
    GetDevices: () => ({ ...linkedAnswer, userId: user.id }),
    GetHousehold: () => ({
      household: household(),
      members: [
        { user: jordan, role: "ROLE_OWNER" },
        { user: sam, role: "ROLE_EDITOR" },
      ],
    }),
    // Without a key, it's one of the oldest.
    CreateAccessToken: () => ({
      accessToken: "t",
      url: "wss://home.example/ws",
      ...("protocol" in now && now.protocol === 1000 && { channelKey }),
    }),
    UpdateServer: update,
  });
  renderWithQueries(<CloudApp />);
  const become = async (next: object, withinMs: number) => {
    now = next;
    await vi.advanceTimersByTimeAsync(withinMs);
  };
  return { become, update, connected };
}

beforeEach(() => {
  kept.device = thisDevice;
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.stubGlobal("scrollTo", () => {});
  Element.prototype.scrollTo = () => {};
  showFirstPage();
});
afterEach(() => {
  cleanup();
  // Toasts would still be there in the next test.
  vi.runOnlyPendingTimers();
  vi.runOnlyPendingTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  localStorage.clear();
});

const button = (name: string) => screen.findByRole("button", { name });

test("an owner updates a server that’s too old, and sees how it goes", async () => {
  const { become, update, connected } = open(OLD);
  expect(await screen.findByText("The Lee Household’s server needs an update")).toBeDefined();
  fireEvent.click(await button("Update now"));
  expect(await screen.findByText("Updating The Lee Household’s server")).toBeDefined();
  await waitFor(() => expect(update).toHaveBeenCalledWith({ householdId: "h_1" }));

  await become({ ...OLD, state: "SERVER_STATE_UPDATING", updateStep: 1 }, 3000);
  const [done, current] = screen.getAllByText(/Back up the records|Install version 0.4.0/, {
    selector: "li",
  });
  expect(done?.className).toBe("is-done");
  expect(current?.getAttribute("aria-current")).toBe("step");

  const before = connected.mock.calls.length;
  await become(NEW, 3000);
  expect(await screen.findByText(/Updated The Lee Household’s server to 0.4.0/)).toBeDefined();
  expect(await screen.findByText("Connecting to your home server…")).toBeDefined();
  await waitFor(() => expect(connected.mock.calls.length).toBeGreaterThan(before));
});

test("an update is only done once the new version stays", async () => {
  const { become } = open({ ...OLD, state: "SERVER_STATE_UPDATING", updateStep: 2 });
  await screen.findByText("Updating The Lee Household’s server");
  await become({ ...NEW, state: "SERVER_STATE_UPDATING", updateStep: 2 }, 3000);
  expect(screen.getByText("Updating The Lee Household’s server")).toBeDefined();
  expect(screen.queryByText(/^Updated /)).toBeNull();
  await become(NEW, 3000);
  expect(await screen.findByText(/Updated The Lee Household’s server to 0.4.0/)).toBeDefined();
});

test("an owner sees what to try when an update fails", async () => {
  const { update } = open({ ...OLD, state: "SERVER_STATE_UPDATE_FAILED" }, { isRefused: true });
  expect(await screen.findByText("The update didn’t work")).toBeDefined();
  fireEvent.click(await button("Try again"));
  await waitFor(() => expect(update).toHaveBeenCalledOnce());
  expect(await screen.findByText(/^The server can’t update right now/)).toBeDefined();
  expect(await screen.findByText("The update didn’t work")).toBeDefined();
});

test("other members are told who can update it", async () => {
  const { become } = open({ ...OLD, state: "SERVER_STATE_UPDATE_FAILED" }, { user: sam });
  expect(await screen.findByText("The Lee Household’s server needs an update")).toBeDefined();
  expect(screen.getByText("Jordan Lee")).toBeDefined();
  expect(screen.queryByRole("button", { name: "Update now" })).toBeNull();
  await become(NEW, 15_000);
  expect(await screen.findByText("Connecting to your home server…")).toBeDefined();
});

test("a server that can’t update itself has to be installed again", async () => {
  open({ ...OLD, canUpdate: false, protocol: 0 });
  const link = await screen.findByRole("link", { name: "Download MoneyMap Server" });
  expect(link.getAttribute("href")).toBe("/#downloads");
  expect(screen.queryByRole("button", { name: "Update now" })).toBeNull();
});

test.each([
  ["0.5.0", /version 0\.4\.0, 0\.5\.0 is ready/, 1],
  ["0.4.0", /version 0\.4\.0, up to date/, 0],
  ["", /version 0\.4\.0$/, 0],
])(
  "the Household page says how the version compares with %j",
  async (latestVersion, text, count) => {
    const server = { ...NEW, latestVersion };
    stubCloud({
      GetHousehold: () => ({
        household: { id: "h_1", name: "Lee", server },
        members: [{ user: jordan, role: "ROLE_OWNER" }],
      }),
    });
    renderWithQueries(<HouseholdPage householdId="h_1" userId="u_1" />);
    expect(await screen.findByText(text)).toBeDefined();
    expect(screen.queryAllByRole("button", { name: "Update now" })).toHaveLength(count);
  },
);

test("a server that’s too old and offline is offline first", async () => {
  const { become } = open(OLD);
  await screen.findByText("The Lee Household’s server needs an update");
  await become({ ...OLD, state: "SERVER_STATE_OFFLINE" }, 15_000);
  expect(await screen.findByText("The Lee Household’s server is offline")).toBeDefined();
  expect(screen.queryByText(/needs an update/)).toBeNull();
});

test("a move comes before an update", async () => {
  open(OLD, { move: { move: { serverLabel: "Attic PC", state: "MOVE_STATE_COPYING" } } });
  expect(await screen.findByText("The Lee Household is moving to Attic PC")).toBeDefined();
  expect(screen.queryByRole("button", { name: "Update now" })).toBeNull();
});

// Last, because the router stays on that page for the next test.
test("the Household page works meanwhile", async () => {
  const { update } = open(OLD);
  const nav = await screen.findByRole("complementary");
  fireEvent.click(within(nav).getByRole("link", { name: "Household" }));
  expect(await screen.findByText("Needs an update")).toBeDefined();
  expect(screen.getByText("Sam Park")).toBeDefined();
  fireEvent.click(await button("Update now"));
  await waitFor(() => expect(update).toHaveBeenCalledOnce());
  expect(await screen.findByText("Updating")).toBeDefined();
  expect(screen.queryByRole("button", { name: "Update now" })).toBeNull();
  expect(await button("Move to another computer")).toHaveProperty("disabled", true);
});
