import { securityCode } from "@moneymap/client/channel/securityCode";
import { HouseholdAccess } from "@moneymap/client/cloud/access";
import { fetchMe } from "@moneymap/client/cloud/calls";
import { HouseholdClient } from "@moneymap/client/data/client";
import { approveMove } from "@moneymap/client/data/oneOff";
import { inviteKeyOf } from "@moneymap/client/identity/invite";
import type { GetMeResponse, Household } from "@moneymap/contract/cloud";
import { onlineManager, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { browser } from "../app/browser";
import { HouseholdContext } from "../app/household";
import { newQueryClient } from "../app/queries";
import { Toasts } from "../ui/toast";
import { kept } from "./__mocks__/deviceStore";
import { accessTokens, users } from "./api";
import { CloudApp } from "./CloudApp";
import { CreateHouseholdDialog } from "./CreateHousehold";
import { HouseholdPage } from "./HouseholdPage";
import { knownServers } from "./knownServers";
import { OutsideActions } from "./OutsideActions";
import { RequestDialog } from "./RequestDialog";
import {
  base64,
  identity,
  OnLinkedDevice,
  refusal,
  renderWithQueries,
  stubCloud,
  thisDevice,
} from "./testCloud";
import { useMe } from "./useMe";
import { rememberSignedIn, wasSignedIn } from "./wasSignedIn";

vi.mock("./deviceStore");
vi.mock(import("@moneymap/client/data/oneOff"), async (original) => ({
  ...(await original()),
  approveMove: vi.fn(),
}));

const keyOf = (n: number) => new Uint8Array(32).fill(n);
const channelKey = base64(keyOf(1));
const signedOut = () => refusal(401, "unauthenticated");
const renderApp = (page = <CloudApp />) => renderWithQueries(page);

function WithMe({ children }: { children: ReactNode }) {
  useMe();
  return children;
}

const user = { id: "u_1", name: "Jordan Lee", email: "jordan@example.com" };

const secret = "AAAAAAAAAAAAAAAAAAAAAA";
const inviteLink = `https://moneymap.example/join#${secret}`;
const inviteKey = base64(inviteKeyOf(secret));

beforeEach(() => {
  kept.device = thisDevice;
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  onlineManager.setOnline(true);
  vi.unstubAllGlobals();
  localStorage.clear();
  sessionStorage.clear();
  window.history.replaceState(null, "", "/app/");
});

test("asks people who aren’t signed in to sign in with Google", async () => {
  stubCloud({ GetMe: signedOut });
  renderApp();
  expect(await screen.findByRole("button", { name: "Continue with Google" })).toBeDefined();
  expect(screen.queryByRole("alert")).toBeNull();
});

test("says so when Google sends someone back without signing them in", async () => {
  window.history.replaceState(null, "", "/app/?error=access_denied");
  stubCloud({ GetMe: signedOut });
  renderApp();
  expect((await screen.findByRole("alert")).textContent).toContain("You weren’t signed in");
});

// jsdom can't go to another page, but it goes to another part of this one.
test("can open Google again if the page is still there after a while", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  stubCloud({ GetMe: signedOut, social: () => ({ url: "#google" }) });
  renderApp();
  fireEvent.click(await screen.findByRole("button", { name: "Continue with Google" }));
  await waitFor(() => expect(window.location.hash).toBe("#google"));
  expect(screen.getByRole("button", { name: "Opening Google…" })).toHaveProperty("disabled", true);
  await act(() => vi.advanceTimersByTimeAsync(5000));
  expect(screen.getByRole("button", { name: "Continue with Google" })).toBeDefined();
});

const isDown = () => refusal(503, "unavailable");

async function signsOut(answers: { "sign-out": () => object; GetMe?: () => object }) {
  const { pathname, search, hash } = window.location;
  const page = { pathname, search, hash, assign: vi.fn(), reload: vi.fn() };
  vi.stubGlobal("location", page);
  const GetMe = vi.fn<() => object>(() => ({ user }));
  stubCloud({ ...answers, GetMe });
  renderApp();
  const button = await screen.findByRole("button", { name: "Sign out" });
  if (answers.GetMe) GetMe.mockImplementation(answers.GetMe);
  fireEvent.click(button);
  return page;
}

test.each([
  ["someone is signed out", { "sign-out": () => ({}) }],
  ["someone is signed out but the answer got lost", { "sign-out": isDown, GetMe: signedOut }],
])("leaves the page once %s, and loads it again if the person comes back", async (_, answers) => {
  rememberSignedIn(true);
  const page = await signsOut(answers);
  await waitFor(() => expect(page.assign).toHaveBeenCalledWith("/app/"));
  expect(wasSignedIn()).toBe(false);
  fireEvent(window, new PageTransitionEvent("pageshow", { persisted: true }));
  expect(page.reload).toHaveBeenCalled();
});

test.each([
  ["they’re still signed in", { "sign-out": isDown }],
  ["the cloud can’t be reached", { "sign-out": isDown, GetMe: isDown }],
])("says that someone couldn’t be signed out if %s", async (_, answers) => {
  const page = await signsOut(answers);
  expect(await screen.findByText(/^Couldn’t sign you out/)).toBeDefined();
  expect(page.assign).not.toHaveBeenCalled();
  expect(screen.getByRole("button", { name: "Sign out" })).toBeDefined();
});

const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const start = async () =>
  fireEvent.click(await screen.findByRole("button", { name: /^Create a household/ }));
const startPairing = async () => {
  await start();
  type("Household name", "The Lee Household");
  press("Continue");
};

test.each([
  ["creates a household on the computer that shows the code", false],
  ["opens a household whose creation failed at the last step", true],
])("%s", async (_, fails) => {
  const households: object[] = [];
  const created = vi.fn((request: Record<string, unknown>) => {
    households.push({ id: "h_1", name: request.name, currency: "CAD", myRole: "ROLE_OWNER" });
    return fails ? refusal(500, "internal") : { household: households[0] };
  });
  stubCloud({
    GetMe: () => ({ user, households }),
    CheckPairingCode: () => ({ computerName: "DEN-PC" }),
    CreateHousehold: created,
    GetHousehold: () => ({ members: [{ user, role: "ROLE_OWNER" }] }),
    CreateAccessToken: () => ({ accessToken: "token" }),
  });
  renderApp();

  await start();
  press("Continue");
  expect(screen.getByText("Give your household a name.")).toBeDefined();
  type("Household name", "The Lee Household");
  press("Continue");
  press("Create household");
  expect(screen.getByText(/^Enter the 6-character code/)).toBeDefined();
  expect(created).not.toHaveBeenCalled();
  press("Back");
  expect(screen.getByLabelText("Household name")).toHaveProperty("value", "The Lee Household");
  press("Continue");
  type("Enter the code it shows", "abc-234");
  expect(await screen.findByText("DEN-PC")).toBeDefined();
  fireEvent.click(screen.getByRole("button", { name: "Create household" }));

  expect(await screen.findByText("Connecting to your home server…")).toBeDefined();
  expect(screen.getByRole("button", { name: "Sign out" })).toBeDefined();
  expect(created.mock.calls[0]?.[0]).toMatchObject({
    name: "The Lee Household",
    currency: "CAD",
    pairingCode: "ABC234",
    serverLabel: "DEN-PC",
  });
});

test.each([
  ["opens another household right after creating it", false],
  ["opens another household whose creation failed at the last step", true],
])("%s", async (_, fails) => {
  const cottage = { id: "h_2", name: "Cottage", currency: "CAD", myRole: "ROLE_OWNER" };
  const households: object[] = [{ id: "h_1", name: "The Lee Household" }];
  stubCloud({
    GetMe: () => ({ user, households }),
    CheckPairingCode: () => ({ computerName: "DEN-PC" }),
    CreateHousehold: () => {
      households.push(cottage);
      return fails ? refusal(500, "internal") : { household: cottage };
    },
  });
  const client = newQueryClient();
  const onCreated = vi.fn((id: string) => {
    const me = client.getQueryData<GetMeResponse>(["me"]);
    expect(me?.households.map((household) => household.id)).toContain(id);
  });
  client.setQueryData(["me"], await fetchMe(users, new AbortController().signal));
  render(
    <QueryClientProvider client={client}>
      <WithMe>
        <CreateHouseholdDialog onCreated={onCreated} onClose={() => {}} returnFocus={() => null} />
      </WithMe>
    </QueryClientProvider>,
  );
  type("Household name", "Cottage");
  type("Enter the code it shows", "ABC234");
  await screen.findByText("DEN-PC");
  press("Rename");
  type("Computer name", "Cottage PC");
  fireEvent.click(screen.getByRole("button", { name: "Create household" }));
  await waitFor(() => expect(onCreated).toHaveBeenCalledWith("h_2"));
});

test("says when no computer shows the code", async () => {
  stubCloud({
    GetMe: () => ({ user }),
    CheckPairingCode: () => refusal(404, "not_found"),
  });
  renderApp();
  await startPairing();
  type("Enter the code it shows", "ABC234");
  expect(await screen.findByText(/No computer shows this code/)).toBeDefined();
  fireEvent.click(screen.getByRole("button", { name: "Create household" }));
  expect(screen.getByText(/No computer shows this code/)).toBeDefined();
  expect(screen.queryByLabelText("Computer name")).toBeNull();
});

test("shows the computer of the newest code, until it’s given another name", async () => {
  let answerFirst: (name: string) => void = () => {};
  const created = vi.fn((_: Record<string, unknown>) => refusal(500, "internal"));
  stubCloud({
    GetMe: () => ({ user }),
    CheckPairingCode: ({ code }) =>
      code === "AAAAAA"
        ? new Promise((resolve) => {
            answerFirst = (computerName) => resolve({ computerName });
          })
        : { computerName: "DEN-PC" },
    CreateHousehold: created,
  });
  renderApp();
  await startPairing();
  type("Enter the code it shows", "AAAAAA");
  expect(await screen.findByText("Looking for the computer…")).toBeDefined();
  type("Enter the code it shows", "BBBBBB");
  expect(await screen.findByText("DEN-PC")).toBeDefined();
  answerFirst("ATTIC-PC");
  await new Promise((resolve) => setTimeout(resolve));
  expect(screen.queryByText("ATTIC-PC")).toBeNull();
  screen.getByRole("button", { name: "Rename" }).focus();
  press("Rename");
  expect(document.activeElement).toBe(screen.getByLabelText("Computer name"));
  type("Computer name", "");
  press("Create household");
  expect(screen.getByText("Give the computer a name.")).toBeDefined();
  type("Computer name", "Den");
  press("Create household");
  await waitFor(() => expect(created).toHaveBeenCalled());
  expect(created.mock.calls[0]?.[0]).toMatchObject({ pairingCode: "BBBBBB", serverLabel: "Den" });
});

test("lets people name the computer when the code can’t be looked up", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const created = vi.fn((_: Record<string, unknown>) => refusal(500, "internal"));
  stubCloud({
    GetMe: () => ({ user }),
    CheckPairingCode: () => new Promise(() => {}),
    CreateHousehold: created,
  });
  renderApp();
  await startPairing();
  type("Enter the code it shows", "ABC234");
  expect(await screen.findByText("Looking for the computer…")).toBeDefined();
  await vi.advanceTimersByTimeAsync(10_000);
  type("Computer name", "Den");
  press("Create household");
  await waitFor(() => expect(created).toHaveBeenCalled());
});

test("says so when a household can’t be created offline, instead of waiting", async () => {
  const unreachable = vi.fn(() => Promise.reject(new TypeError()));
  stubCloud({
    GetMe: () => ({ user }),
    CheckPairingCode: () => Promise.reject(new TypeError()),
    CreateHousehold: unreachable,
  });
  renderApp();
  await startPairing();
  onlineManager.setOnline(false);
  type("Enter the code it shows", "ABC234");
  await screen.findByLabelText("Computer name");
  type("Computer name", "Den");
  press("Create household");
  await waitFor(() => expect(unreachable).toHaveBeenCalled());
  expect(await screen.findByRole("button", { name: "Create household" })).toBeDefined();
  expect(screen.getByText(/The household couldn’t be created/)).toBeDefined();
});

test("a code that was wrong is replaced by typing the next one", async () => {
  stubCloud({
    GetMe: () => ({ user }),
    CheckPairingCode: ({ code }) =>
      code === "ABC234" ? refusal(404, "not_found") : { computerName: "DEN-PC" },
  });
  renderApp();
  await startPairing();
  type("Enter the code it shows", "ABC234");
  await screen.findByText(/No computer shows this code/);
  type("Enter the code it shows", "ABC234X");
  expect(screen.getByLabelText("Enter the code it shows")).toHaveProperty("value", "X");
  expect(screen.queryByText(/No computer shows this code/)).toBeNull();
  type("Enter the code it shows", "XYZ789");
  expect(await screen.findByText("DEN-PC")).toBeDefined();
});

test("nothing can be changed while the household is being created", async () => {
  let fail = () => {};
  stubCloud({
    GetMe: () => ({ user }),
    CheckPairingCode: () => ({ computerName: "DEN-PC" }),
    CreateHousehold: () =>
      new Promise<Response>((resolve) => {
        fail = () => resolve(refusal(404, "not_found"));
      }),
  });
  renderApp();
  await startPairing();
  type("Enter the code it shows", "ABC234");
  expect(screen.getByRole("button", { name: "Create household" })).toHaveProperty("disabled", true);
  await screen.findByText("DEN-PC");
  press("Create household");
  await screen.findByRole("button", { name: "Creating…" });
  expect(screen.getByRole("button", { name: "Back" })).toHaveProperty("disabled", true);
  expect(screen.getByRole("button", { name: "Rename" })).toHaveProperty("disabled", true);
  expect(screen.getByLabelText("Enter the code it shows")).toHaveProperty("readOnly", true);
  fail();
  expect(await screen.findByText(/No computer shows this code/)).toBeDefined();
  expect(screen.getByRole("button", { name: "Back" })).toHaveProperty("disabled", false);
});

test("a computer that can’t be looked up can be named by hand", async () => {
  stubCloud({ GetMe: () => ({ user }), CheckPairingCode: () => refusal(503, "unavailable") });
  renderApp();
  await startPairing();
  type("Enter the code it shows", "ABC234");
  expect(await screen.findByLabelText("Computer name")).toBeDefined();
});

test("joins with a link that’s pasted, and can do something else while waiting", async () => {
  stubCloud({
    GetMe: () => ({ user, waitingFor: [{ id: "h_1", name: "Cottage" }] }),
    CheckInvite: () => ({ householdName: "The Lee Household" }),
  });
  renderApp();
  expect(await screen.findByText("Waiting for Cottage")).toBeDefined();
  press("Create or join another household");
  fireEvent.click(screen.getByRole("button", { name: /^Join a household/ }));
  press("Continue");
  expect(screen.getByText(/^That’s not a whole invite link/)).toBeDefined();
  type("Invite link", inviteLink);
  press("Continue");
  expect(await screen.findByText("Join The Lee Household?")).toBeDefined();
  press("Not now");
  expect(screen.getByText("Waiting for Cottage")).toBeDefined();
});

test("someone waiting for two households can cancel one, and goes on from the title", async () => {
  vi.stubGlobal("navigator", { ...navigator, userActivation: { hasBeenActive: true } });
  let waitingFor = [
    { id: "h_1", name: "The Lee Household" },
    { id: "h_2", name: "Cottage" },
  ];
  stubCloud({
    GetMe: () => ({ user, waitingFor }),
    CancelJoinRequest: ({ householdId }) => {
      waitingFor = waitingFor.filter(({ id }) => id !== householdId);
      return {};
    },
  });
  renderApp();
  expect(await screen.findByText("Waiting to be let in")).toBeDefined();
  press("Cancel your request to join Cottage");
  expect(await screen.findByText("Waiting for The Lee Household")).toBeDefined();
  expect(document.activeElement).toBe(screen.getByRole("heading"));
  press("Cancel your request to join The Lee Household");
  expect(await screen.findByText("Welcome, Jordan")).toBeDefined();
  expect(document.activeElement).toBe(screen.getByRole("heading"));
});

test("a request that takes the place of a cancelled one can be cancelled too", async () => {
  let waitingFor = [{ id: "h_1", name: "The Lee Household" }];
  stubCloud({
    GetMe: () => ({ user, waitingFor }),
    CancelJoinRequest: () => {
      waitingFor = [{ id: "h_2", name: "Cottage" }];
      return {};
    },
  });
  renderApp();
  await screen.findByText("Waiting for The Lee Household");
  press("Cancel your request to join The Lee Household");
  await screen.findByText("Waiting for Cottage");
  expect(
    screen.getByRole("button", { name: "Cancel your request to join Cottage" }),
  ).toHaveProperty("disabled", false);
});

test("an invite link that doesn’t work can be corrected", async () => {
  stubCloud({ GetMe: () => ({ user }), CheckInvite: () => refusal(404, "not_found") });
  renderApp();
  fireEvent.click(await screen.findByRole("button", { name: /^Join a household/ }));
  type("Invite link", inviteLink);
  press("Continue");
  fireEvent.click(await screen.findByRole("button", { name: "Check the link" }));
  expect((screen.getByLabelText("Invite link") as HTMLInputElement).value).toContain(secret);
});

const accessToHousehold = () =>
  new HouseholdAccess({
    householdId: "h_1",
    device: { key: thisDevice.key, identity },
    accessTokens,
    servers: knownServers,
  });

test("access is asked for again when it’s old, or to look for an offline home server", async () => {
  vi.useFakeTimers();
  let url = "";
  // The cloud doesn't know the key of a server from before encryption, until that's updated.
  let key: { channelKey?: string } = {};
  const fetch = stubCloud({ CreateAccessToken: () => ({ accessToken: "token", url, ...key }) });
  const { get: getAccess } = accessToHousehold();
  const retryFor = async (ms: number) => {
    const before = fetch.mock.calls.length;
    for (let waited = 0; waited < ms; waited += 1000) {
      vi.advanceTimersByTime(1000);
      await expect(getAccess({ isRefused: false })).rejects.toThrow("no address");
    }
    return fetch.mock.calls.length - before;
  };
  await expect(getAccess({ isRefused: false })).rejects.toThrow("no address");
  expect(fetch).toHaveBeenCalledOnce();
  expect(await retryFor(60_000)).toBe(10);
  await retryFor(4 * 60_000);
  expect(await retryFor(10 * 60_000)).toBeLessThan(11);

  url = "wss://home.example/ws";
  vi.advanceTimersByTime(65_000);
  await expect(getAccess({ isRefused: false })).rejects.toMatchObject({
    refusal: "server-too-old",
  });
  key = { channelKey };
  const asked = fetch.mock.calls.length;
  expect(await getAccess({ isRefused: false })).toMatchObject({
    url,
    token: "token",
    serverKey: keyOf(1),
  });
  await getAccess({ isRefused: false });
  expect(fetch).toHaveBeenCalledTimes(asked + 1);
});

test("asks to sign in again if the session ends while the app opens", async () => {
  let isSignedIn = true;
  stubCloud({
    GetMe: () => {
      if (!isSignedIn) return signedOut();
      isSignedIn = false;
      return { user, households: [{ id: "h_1", name: "The Lee Household" }] };
    },
    GetHousehold: signedOut,
  });
  renderApp();
  expect(await screen.findByRole("button", { name: /Google/ })).toBeDefined();
});

test("someone who lost access or was signed out isn’t kept waiting", async () => {
  stubCloud({ CreateAccessToken: () => refusal(404, "not_found") });
  await expect(accessToHousehold().get({ isRefused: false })).rejects.toMatchObject({
    refusal: "no-access",
  });
  stubCloud({ CreateAccessToken: signedOut });
  await expect(accessToHousehold().get({ isRefused: false })).rejects.toMatchObject({
    refusal: "signed-out",
  });
});

test("never connects to a server that can’t encrypt", async () => {
  stubCloud({ CreateAccessToken: () => ({ accessToken: "token", url: "wss://home.example/ws" }) });
  const { get } = accessToHousehold();
  await expect(get({ isRefused: false })).rejects.toMatchObject({ refusal: "server-too-old" });
});

test("asks before connecting to another computer than last time", async () => {
  const opened = vi.fn();
  vi.stubGlobal(
    "WebSocket",
    class {
      constructor(url: string) {
        opened(url);
      }
      close() {}
    },
  );
  let key = channelKey;
  stubCloud({
    GetMe: () => ({ user, households: [{ id: "h_1", name: "The Lee Household" }] }),
    GetHousehold: () => ({ members: [{ user, role: "ROLE_OWNER" }] }),
    CreateAccessToken: () => ({ accessToken: "t", url: "wss://home.example/ws", channelKey: key }),
  });
  renderApp();
  await waitFor(() => expect(opened).toHaveBeenCalledOnce());
  cleanup();

  key = btoa(String.fromCharCode(...keyOf(2)));
  renderApp();
  const button = await screen.findByRole("button", { name: "It’s the right computer" });
  expect(screen.getByText(securityCode(keyOf(2)))).toBeDefined();
  expect(opened).toHaveBeenCalledOnce();
  fireEvent.click(button);
  await waitFor(() => expect(opened).toHaveBeenCalledTimes(2));
});

test("someone who opens an invite link asks to join, and can take it back", async () => {
  window.history.replaceState(null, "", `/app/join#${secret}`);
  let waitingFor: object[] = [];
  const asked = vi.fn(() => {
    waitingFor = [{ id: "h_1", name: "The Lee Household" }];
    return { householdId: "h_1", householdName: "The Lee Household" };
  });
  const cancelled = vi.fn(() => {
    waitingFor = [];
    return {};
  });
  stubCloud({
    GetMe: () => ({ user, waitingFor }),
    CheckInvite: () => ({ householdName: "The Lee Household" }),
    AskToJoin: asked,
    CancelJoinRequest: cancelled,
  });
  renderApp();
  fireEvent.click(await screen.findByRole("button", { name: "Ask to join" }));
  expect(await screen.findByText("Waiting for The Lee Household")).toBeDefined();
  expect(asked).toHaveBeenCalledWith({ inviteKey, signature: expect.any(String) });
  await waitFor(() => expect(window.location.pathname).not.toContain("join"));
  fireEvent.click(
    screen.getByRole("button", { name: "Cancel your request to join The Lee Household" }),
  );
  await waitFor(() => expect(screen.queryByText(/^Waiting for/)).toBeNull());
  expect(cancelled).toHaveBeenCalledWith({ householdId: "h_1" });
});

test("an invite that was closed doesn’t close the next one once its answer is in", async () => {
  window.history.replaceState(null, "", `/app/join#${secret}`);
  let answer: ((me: object) => void) | undefined;
  let isSlow = false;
  stubCloud({
    GetMe: () => (isSlow ? new Promise((resolve) => (answer = resolve)) : { user }),
    CheckInvite: (request) => ({
      householdName: request.inviteKey === inviteKey ? "The Lee Household" : "Cottage",
    }),
    AskToJoin() {
      isSlow = true;
      return {};
    },
  });
  renderApp();
  fireEvent.click(await screen.findByRole("button", { name: "Ask to join" }));
  await waitFor(() => expect(answer).toBeDefined());
  press("Not now");
  fireEvent.click(screen.getByRole("button", { name: /^Join a household/ }));
  type("Invite link", inviteLink.replace(secret, "BBBBBBBBBBBBBBBBBBBBBA"));
  press("Continue");
  expect(await screen.findByText("Join Cottage?")).toBeDefined();
  answer?.({ user, waitingFor: [{ id: "h_1", name: "The Lee Household" }] });
  await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
  expect(screen.getByText("Join Cottage?")).toBeDefined();
});

test("a request to join that got no answer shows once the person goes on", async () => {
  window.history.replaceState(null, "", `/app/join#${secret}`);
  let waitingFor: object[] = [];
  stubCloud({
    GetMe: () => ({ user, waitingFor }),
    CheckInvite: () => ({ householdName: "The Lee Household" }),
    AskToJoin() {
      waitingFor = [{ id: "h_1", name: "The Lee Household" }];
      return refusal(503, "unavailable");
    },
  });
  renderApp();
  fireEvent.click(await screen.findByRole("button", { name: "Ask to join" }));
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "Ask to join" })).toHaveProperty("disabled", false),
  );
  press("Not now");
  expect(await screen.findByText("Waiting for The Lee Household")).toBeDefined();
});

test("someone who’s already in the household sees it after opening an invite", async () => {
  window.history.replaceState(null, "", `/app/join#${secret}`);
  let households: object[] = [];
  stubCloud({
    GetMe: () => ({ user, households }),
    CheckInvite: () => ({ householdName: "The Lee Household" }),
    AskToJoin: () => {
      households = [{ id: "h_1", name: "The Lee Household" }];
      return refusal(409, "already_exists");
    },
    GetHousehold: () => ({ members: [{ user, role: "ROLE_OWNER" }] }),
    CreateAccessToken: () => ({ accessToken: "token" }),
  });
  renderApp();
  fireEvent.click(await screen.findByRole("button", { name: "Ask to join" }));
  expect(await screen.findByText("Connecting to your home server…")).toBeDefined();
});

test("says when an invite was used", async () => {
  window.history.replaceState(null, "", `/app/join#${secret}`);
  stubCloud({ GetMe: () => ({ user }), CheckInvite: () => refusal(404, "not_found") });
  renderApp();
  expect(await screen.findByText("This invite doesn’t work")).toBeDefined();
  fireEvent.click(screen.getByRole("button", { name: "Continue to MoneyMap" }));
  expect(screen.getByText("Welcome, Jordan")).toBeDefined();
});

const sam = { id: "u_2", name: "Sam Park", email: "sam@example.com" };

test("a new role shows while it’s being saved, and is taken back if it can’t be", async () => {
  let isReachable = true;
  let refuse = () => {};
  const refused = new Promise<Response>((resolve) => {
    refuse = () => resolve(refusal(503, "unavailable"));
  });
  stubCloud({
    GetHousehold: () =>
      isReachable
        ? {
            household: { id: "h_1", name: "The Lee Household" },
            members: [
              { user, role: "ROLE_OWNER" },
              { user: sam, role: "ROLE_VIEWER" },
            ],
          }
        : refusal(503, "unavailable"),
    SetMemberRole: () => refused,
  });
  renderApp(<HouseholdPage householdId="h_1" userId="u_1" />);
  const role = await screen.findByRole("combobox", { name: "Role for Sam Park" });
  fireEvent.change(role, { target: { value: "editor" } });
  await waitFor(() => expect(role).toHaveProperty("value", "editor"));
  isReachable = false;
  refuse();
  await waitFor(() => expect(role).toHaveProperty("value", "viewer"));
});

test("changes to one person’s role are saved one after the other", async () => {
  let role = "ROLE_VIEWER";
  const finish: (() => void)[] = [];
  const saved = vi.fn(async (request: Record<string, unknown>) => {
    await new Promise<void>((resolve) => finish.push(resolve));
    role = String(request.role);
    return {};
  });
  stubCloud({
    GetHousehold: () => ({
      household: { id: "h_1", name: "The Lee Household" },
      members: [
        { user, role: "ROLE_OWNER" },
        { user: sam, role },
      ],
    }),
    SetMemberRole: saved,
  });
  renderApp(<HouseholdPage householdId="h_1" userId="u_1" />);
  const select = await screen.findByRole("combobox", { name: "Role for Sam Park" });
  fireEvent.change(select, { target: { value: "editor" } });
  await waitFor(() => expect(saved).toHaveBeenCalledTimes(1));
  fireEvent.change(select, { target: { value: "owner" } });
  await waitFor(() => expect(select).toHaveProperty("value", "owner"));
  expect(saved).toHaveBeenCalledTimes(1);
  finish[0]?.();
  await waitFor(() => expect(saved).toHaveBeenCalledTimes(2));
  expect(select).toHaveProperty("value", "owner");
  finish[1]?.();
  await waitFor(() => expect(role).toBe("ROLE_OWNER"));
  expect(select).toHaveProperty("value", "owner");
});

test("the dialogs of the switcher can be closed when the cloud can’t be reached", async () => {
  let isReachable = true;
  const down = () => refusal(503, "unavailable");
  stubCloud({
    GetMe: () => (isReachable ? { user, households: [] } : down()),
    CheckPairingCode: () => ({ computerName: "DEN-PC" }),
    CreateHousehold: down,
    CancelJoinRequest: down,
  });
  const onClose = vi.fn();
  const dialog = { onClose, returnFocus: () => null };
  const close = async () => {
    const button = screen.getByRole("button", { name: "Close" });
    await waitFor(() => expect(button).toHaveProperty("disabled", false));
    fireEvent.click(button);
  };
  const { unmount } = renderApp(
    <WithMe>
      <RequestDialog household={{ id: "h_2", name: "Cottage" } as Household} {...dialog} />
    </WithMe>,
  );
  fireEvent.click(await screen.findByRole("button", { name: "Cancel request" }));
  isReachable = false;
  await close();
  expect(onClose).toHaveBeenCalledTimes(1);
  unmount();
  isReachable = true;
  renderApp(
    <WithMe>
      <CreateHouseholdDialog onCreated={() => {}} {...dialog} />
    </WithMe>,
  );
  fireEvent.change(await screen.findByLabelText("Household name"), { target: { value: "Den" } });
  fireEvent.change(screen.getByLabelText("Enter the code it shows"), {
    target: { value: "ABC234" },
  });
  await screen.findByText("DEN-PC");
  isReachable = false;
  fireEvent.click(screen.getByRole("button", { name: "Create household" }));
  await close();
  expect(onClose).toHaveBeenCalledTimes(2);
});

test("people who aren’t owners only see who’s in the household", async () => {
  stubCloud({
    GetHousehold: () => ({
      household: { id: "h_1", name: "The Lee Household", server: { label: "Office PC" } },
      members: [
        { user, role: "ROLE_OWNER" },
        { user: sam, role: "ROLE_VIEWER" },
      ],
    }),
  });
  renderApp(<HouseholdPage householdId="h_1" userId="u_2" />);
  expect(await screen.findByText("Sam Park")).toBeDefined();
  expect(screen.queryByRole("combobox")).toBeNull();
  const buttons = screen.getAllByRole("button").map((button) => button.getAttribute("aria-label"));
  expect(buttons).toEqual(["What each role can do", "How the server works", "Leave household"]);
});

test.each([
  ["copying the records from a computer that’s on", "SERVER_STATE_ONLINE", false],
  ["leaving the records on a lost computer", "SERVER_STATE_OFFLINE", true],
])("an owner moves to another computer, %s, and can cancel", async (_, state, isLost) => {
  let move: object | undefined;
  let start = () => {};
  const started = new Promise<void>((resolve) => {
    start = resolve;
  });
  const moved = vi.fn(async (_: Record<string, unknown>) => {
    await started;
    move = { serverLabel: "New PC", state: "MOVE_STATE_NEW_SERVER_OFFLINE" };
    return {};
  });
  const cancelled = vi.fn((_: Record<string, unknown>) => {
    move = undefined;
    return {};
  });
  stubCloud({
    GetHousehold: () => ({
      household: { id: "h_1", name: "Lee", server: { label: "Office PC", state }, move },
      members: [{ user, role: "ROLE_OWNER" }],
    }),
    CheckPairingCode: () => ({ computerName: "New PC" }),
    MoveServer: moved,
    CancelServerMove: cancelled,
  });
  renderApp(<HouseholdPage householdId="h_1" userId="u_1" />);
  fireEvent.click(await screen.findByRole("button", { name: "Move to another computer" }));
  if (isLost) {
    expect(screen.queryByLabelText("Enter the code it shows")).toBeNull();
    fireEvent.click(screen.getByRole("checkbox"));
  }
  const warning = screen.getByText(/Save the new computer’s recovery key/);
  expect(warning.textContent?.includes("Your backup history won’t move")).toBe(!isLost);
  expect(warning.textContent).toContain("the file and its original key");
  fireEvent.change(screen.getByLabelText("Enter the code it shows"), {
    target: { value: "ABC234" },
  });
  await screen.findByText("New PC");
  fireEvent.click(screen.getByRole("button", { name: "Move" }));
  expect(await screen.findByRole("button", { name: "Starting…" })).toHaveProperty("disabled", true);
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
  expect(screen.getByRole("dialog")).toBeDefined();
  start();

  expect(await screen.findByText("New PC is offline. Turn it on to continue.")).toBeDefined();
  expect(moved.mock.calls[0]?.[0]).toEqual({
    householdId: "h_1",
    pairingCode: "ABC234",
    serverLabel: "New PC",
    ...(isLost && { withoutRecords: true }),
  });
  fireEvent.click(screen.getByRole("button", { name: "Cancel move" }));
  await waitFor(() => expect(screen.queryByText("Moving to New PC")).toBeNull());
  expect(cancelled).toHaveBeenCalledWith({ householdId: "h_1" });
});

test("an owner lets the records go to the computer that shows the code, and others wait", async () => {
  const move = { id: "m_1", serverLabel: "New PC", state: "MOVE_STATE_NOT_APPROVED" };
  stubCloud({
    GetHousehold: () => ({
      household: { id: "h_1", server: { label: "Office PC", state: "SERVER_STATE_ONLINE" }, move },
      members: [
        { user, role: "ROLE_OWNER" },
        { user: { id: "u_2", name: "Sam Park" }, role: "ROLE_EDITOR" },
      ],
    }),
    CreateAccessToken: () => ({ accessToken: "t", url: "wss://home.example/ws", channelKey }),
  });
  const renderFor = (userId: string) =>
    renderApp(
      <OnLinkedDevice user={{ ...user, id: userId }}>
        <HouseholdPage householdId="h_1" userId={userId} />
      </OnLinkedDevice>,
    );
  const label = "Enter the code that MoneyMap Server shows on New PC";
  const waiting = "Waiting for an owner to enter the code that New PC shows.";
  renderFor("u_2");
  expect(await screen.findByText(waiting)).toBeDefined();
  expect(screen.queryByLabelText(label)).toBeNull();
  cleanup();

  renderFor("u_1");
  const copy = async () =>
    fireEvent.click(await screen.findByRole("button", { name: "Copy the records" }));
  await copy();
  expect(screen.getByRole("alert").textContent).toContain("Enter the 6 characters");
  expect(approveMove).not.toHaveBeenCalled();

  vi.mocked(approveMove).mockResolvedValueOnce("wrong-code").mockResolvedValueOnce("approved");
  type(label, "abc235");
  await copy();
  expect(await screen.findByText(/^That’s not the code it shows/)).toBeDefined();
  type(label, "ABC234");
  await copy();
  expect(await screen.findByText(/^Copying the records/)).toBeDefined();
  expect(screen.queryByLabelText(label)).toBeNull();
  expect(vi.mocked(approveMove).mock.calls.map(([, typed]) => typed)).toEqual([
    { moveId: "m_1", code: "ABC235" },
    { moveId: "m_1", code: "ABC234" },
  ]);
});

test("says that another owner started a move, and what to do with an old new computer", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  let move: object | undefined;
  let isReachable = true;
  const details = () => ({
    household: {
      id: "h_1",
      name: "Lee",
      server: { label: "Office PC", state: "SERVER_STATE_ONLINE" },
      move,
    },
    members: [{ user, role: "ROLE_OWNER" }],
  });
  stubCloud({
    GetHousehold: () => (isReachable ? details() : refusal(503, "unavailable")),
    CheckPairingCode: () => ({ computerName: "New PC" }),
    MoveServer() {
      isReachable = false;
      return refusal(501, "unimplemented");
    },
  });
  const client = new HouseholdClient({
    device: browser,
    getAccess: () => new Promise(() => {}),
    appVersion: "",
  });
  const me = { userId: "u_1", name: user.name, role: "owner", hasLeft: false } as const;
  renderApp(
    <HouseholdContext value={{ client, me, people: [me] }}>
      <HouseholdPage householdId="h_1" userId="u_1" />
      <OutsideActions
        householdId="h_1"
        others={[]}
        onOpen={() => {}}
        onManage={() => {}}
        onDevices={() => {}}
      />
      <Toasts />
    </HouseholdContext>,
  );
  fireEvent.click(await screen.findByRole("button", { name: "Move to another computer" }));
  fireEvent.change(screen.getByLabelText("Enter the code it shows"), {
    target: { value: "ABC234" },
  });
  await screen.findByText("New PC");
  fireEvent.click(screen.getByRole("button", { name: "Move" }));
  expect(await screen.findByText(/^The new computer has an older MoneyMap Server/)).toBeDefined();
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(screen.queryByLabelText("Enter the code it shows")).toBeNull());
  isReachable = true;
  move = { serverLabel: "Attic PC", state: "MOVE_STATE_COPYING" };
  await vi.advanceTimersByTimeAsync(15_000);
  expect(await screen.findByText(/^Its records are moving to Attic PC/)).toBeDefined();
  vi.useRealTimers();
});

test("shows the main currency of the records, not the cloud’s", async () => {
  stubCloud({
    GetHousehold: () => ({
      household: { id: "h_1", name: "The Lee Household", currency: "CAD" },
      members: [{ user, role: "ROLE_OWNER" }],
    }),
  });
  const page = <HouseholdPage householdId="h_1" userId="u_1" />;
  const { unmount } = renderApp(page);
  expect(await screen.findByText("1 member")).toBeDefined();
  unmount();
  const client = new HouseholdClient({
    device: browser,
    getAccess: () => new Promise(() => {}),
    appVersion: "",
  });
  const { records } = client.store.getState();
  const settings = {
    id: "s_1",
    currency: "USD",
    startFrom: null,
  } as const;
  client.store.setState({
    records: { ...records, householdSettings: new Map([["s_1", { ...settings, startSkips: [] }]]) },
  });
  const me = { userId: "u_1", name: user.name, role: "owner", hasLeft: false } as const;
  renderApp(<HouseholdContext value={{ client, me, people: [me] }}>{page}</HouseholdContext>);
  expect(await screen.findByText("1 member · Totals in USD")).toBeDefined();
});

test("asks before closing a household with changes that aren’t saved", async () => {
  stubCloud({
    GetHousehold: () => ({
      household: { id: "h_1", name: "The Lee Household" },
      members: [{ user, role: "ROLE_OWNER" }],
    }),
  });
  const client = new HouseholdClient({
    device: browser,
    getAccess: () => new Promise(() => {}),
    appVersion: "",
  });
  client.store.setState({ unsaved: 2 });
  const me = { userId: "u_1", name: user.name, role: "owner", hasLeft: false } as const;
  const onManage = vi.fn();
  renderApp(
    <HouseholdContext value={{ client, me, people: [me] }}>
      <HouseholdPage householdId="h_1" userId="u_1" />
      <OutsideActions
        householdId="h_1"
        others={[]}
        onOpen={() => {}}
        onManage={onManage}
        onDevices={() => {}}
      />
    </HouseholdContext>,
  );
  for (const name of ["Leave household", "Delete household"]) {
    fireEvent.click(await screen.findByRole("button", { name }));
    expect(screen.queryByRole("dialog")).toBeNull();
  }
  const manage = screen.getByRole("button", { name: "Manage household" });
  fireEvent.click(manage);
  expect(onManage).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Leave without saving" }));
  expect(onManage).toHaveBeenCalledOnce();

  client.store.setState({ unsaved: 0 });
  fireEvent.click(manage);
  expect(onManage).toHaveBeenCalledTimes(2);
});
