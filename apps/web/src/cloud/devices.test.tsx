import { create, fromJson, type JsonValue } from "@bufbuild/protobuf";
import { timestampFromDate, timestampNow } from "@bufbuild/protobuf/wkt";
import { PersonsDevices, StorageFailed } from "@moneymap/client/cloud/devices";
import { HouseholdClient } from "@moneymap/client/data/client";
import { start } from "@moneymap/client/identity/cpace";
import { addDevice, CheckedIdentity, startIdentity } from "@moneymap/client/identity/identity";
import { inviteKeyOf, inviteSecretIn, signJoining } from "@moneymap/client/identity/invite";
import { testKey } from "@moneymap/client/identity/testKeys";
import { sleep } from "@moneymap/client/lib/sleep";
import { DeviceApprovalSchema, DeviceKind, DeviceSchema } from "@moneymap/contract/cloud";
import * as pb from "@moneymap/contract/home";
import { IdentitySchema } from "@moneymap/contract/identity";
import { QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { browser } from "../app/browser";
import { HouseholdContext } from "../app/household";
import { newQueryClient } from "../app/queries";
import { Toasts } from "../ui/toast";
import { kept } from "./__mocks__/deviceStore";
import { Approvals } from "./Approvals";
import { CloudApp } from "./CloudApp";
import { DevicesPage } from "./DevicesPage";
import { deviceStore } from "./deviceStore";
import { HouseholdPage } from "./HouseholdPage";
import { forgetInvite, openedInvite } from "./invite";
import { NewerIdentity } from "./NewerIdentity";
import {
  base64,
  identity,
  inJson,
  key,
  linkedAnswer,
  OnLinkedDevice,
  refusal,
  renderWithQueries,
  stubCloud,
  thisDevice,
} from "./testCloud";

vi.mock("./deviceStore");

const jordan = { id: "u_1", name: "Jordan Lee", email: "jordan@example.com" };
const sam = { id: "u_2", name: "Sam Park", email: "sam@example.com" };
const household = { id: "h_1", name: "Maple Street", myRole: "ROLE_OWNER" };

const watchers: MutationObserver[] = [];
// Everything the page showed from here on, however shortly.
function textsSeen() {
  const texts: string[] = [];
  const watcher = new MutationObserver(() => texts.push(document.body.textContent ?? ""));
  watcher.observe(document.body, { childList: true, subtree: true });
  watchers.push(watcher);
  return () => texts;
}

beforeEach(() => {
  kept.device = thisDevice;
});

afterEach(() => {
  for (const watcher of watchers.splice(0)) watcher.disconnect();
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
  sessionStorage.clear();
  window.history.replaceState(null, "", "/app/");
});

const press = async (name: string | RegExp) =>
  fireEvent.click(await screen.findByRole("button", { name }));

function renderApp() {
  const queries = newQueryClient();
  render(
    <QueryClientProvider client={queries}>
      <CloudApp />
    </QueryClientProvider>,
  );
  return queries;
}

const newPhone = create(DeviceApprovalSchema, {
  id: "a_1",
  deviceKey: testKey(9).publicKey,
  name: "Chrome on Android",
  kind: DeviceKind.PHONE,
  askedAt: timestampNow(),
  cpace: start("123456", { starter: "new", answerer: "linked", about: new Uint8Array() }).message,
});

const deviceNamed = (name: string, publicKey: Uint8Array) =>
  create(DeviceSchema, { publicKey, name, originalName: "Chrome on Linux" });

function openDevices(linked: object) {
  renderWithQueries(
    <OnLinkedDevice user={jordan} linked={linked}>
      <Approvals>
        <DevicesPage />
        <NewerIdentity />
      </Approvals>
      <Toasts />
    </OnLinkedDevice>,
  );
}

test("asks about a new device by itself, and keeps it on the page for later", async () => {
  openDevices({ approvals: [newPhone] });
  const question = await screen.findByRole("dialog", { name: "Is this your new device?" });
  const approve = within(question).getByRole("button", { name: "Approve" });
  expect(approve).toHaveProperty("disabled", true);
  fireEvent.click(within(question).getByRole("button", { name: "Close" }));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.getByText("Waiting for approval")).toBeDefined();
  await press("Approve Chrome on Android…");
  expect(screen.getByRole("dialog", { name: "Is this your new device?" })).toBeDefined();
});

test("waits with a new device until the person stops typing", async () => {
  render(<input aria-label="Notes" />);
  screen.getByLabelText("Notes").focus();
  openDevices({ approvals: [newPhone], newerIdentityAt: timestampNow() });
  expect(await screen.findByText("Waiting for approval")).toBeDefined();
  expect(screen.queryByRole("dialog")).toBeNull();
  screen.getByLabelText("Notes").blur();
  expect(await screen.findByRole("dialog", { name: "Is this your new device?" })).toBeDefined();
});

const approvalInJson = ({ id, deviceKey, name, cpace }: typeof newPhone) => ({
  id,
  name,
  deviceKey: base64(deviceKey),
  cpace: base64(cpace),
});

test("says when the code was wrong, or the device stopped waiting", async () => {
  let approvals = [newPhone];
  const { message: cpace } = start("123456", {
    starter: "new",
    answerer: "linked",
    about: new Uint8Array(),
  });
  const fetch = stubCloud({
    GetDevices: () => ({ ...linkedAnswer, approvals: approvals.map(approvalInJson) }),
    AnswerApproval: () => ({}),
    // The new device asks again after a wrong code, but not after the fifth.
    GetApproval() {
      approvals = approvals[0]?.id === "a_2" ? [] : [{ ...newPhone, id: "a_2", cpace }];
      return refusal(404, "not_found");
    },
  });
  openDevices({ approvals: [newPhone] });
  const code = await screen.findByLabelText("Type the code it shows");
  fireEvent.change(code, { target: { value: "12a34-56" } });
  expect(code).toHaveProperty("value", "123456");
  await press("Approve");
  expect(
    await screen.findByText(/^That’s not the code it shows/, {}, { timeout: 3000 }),
  ).toBeDefined();
  const looks = () => fetch.mock.calls.filter(([path]) => String(path).endsWith("/GetDevices"));
  await waitFor(() => expect(looks()).toHaveLength(3));
  await press("Approve");
  // It could have asked again by then.
  expect(await screen.findByText(/isn’t waiting any more/, {}, { timeout: 7000 })).toBeDefined();
  expect(screen.queryByRole("dialog")).toBeNull();
}, 15_000);

test("declines a device that isn’t theirs, and says what to do about it", async () => {
  const declined = vi.fn((_: object) => ({}));
  // It has asked again since the page showed it.
  const approvals = [approvalInJson({ ...newPhone, id: "a_2" })];
  let isDown = true;
  stubCloud({
    GetDevices: () => ({ ...linkedAnswer, approvals }),
    DeclineApproval: (request) => (isDown ? refusal(503, "unavailable") : declined(request)),
  });
  openDevices({ approvals: [newPhone] });
  await press("It’s not me");
  expect(await screen.findByText(/^That may not have worked/)).toBeDefined();
  expect(screen.getByRole("dialog", { name: "Is this your new device?" })).toBeDefined();

  isDown = false;
  await press("It’s not me");
  expect(
    await screen.findByRole("dialog", { name: "Someone else signed in as you" }),
  ).toBeDefined();
  expect(declined).toHaveBeenCalledWith({ approvalId: "a_2" });
});

test("renames and removes devices, except the only one", async () => {
  const renamed = vi.fn(() => ({}));
  const changed = vi.fn(() => ({}));
  stubCloud({ RenameDevice: renamed, ChangeDevices: changed });
  const mine = deviceNamed("Chrome on Linux", key.publicKey);
  openDevices({ devices: [mine] });
  expect(await screen.findByText(/^Add a second one/)).toBeDefined();
  expect(screen.queryByRole("button", { name: /^Remove/ })).toBeNull();
  cleanup();

  openDevices({ devices: [mine, deviceNamed("Work laptop", testKey(2).publicKey)] });
  expect(await screen.findByText("Chrome on Linux · Used today")).toBeDefined();
  await press("Rename Work laptop");
  fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Old laptop" } });
  await press("Save");
  await waitFor(() =>
    expect(renamed).toHaveBeenCalledWith({
      deviceKey: base64(testKey(2).publicKey),
      name: "Old laptop",
    }),
  );
  await press("Remove Work laptop");
  await press("Remove device");
  await waitFor(() => expect(changed).toHaveBeenCalled());
});

test("takes back a new start that was theirs, to approve that device from this one", async () => {
  const keeps = vi.fn(() => ({}));
  stubCloud({ KeepIdentity: keeps });
  openDevices({ newerIdentityAt: timestampNow() });
  await press("It was me");
  expect(await screen.findByText("Now sign in on the other device again")).toBeDefined();
  expect(keeps).toHaveBeenCalled();
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(kept.device?.trusted).not.toBeNull();
});

test("keeps edits that aren’t saved yet when this device would be removed", async () => {
  const changed = vi.fn(() => ({}));
  stubCloud({ ChangeDevices: changed });
  let unsaved = 1;
  const leave = browser.watch({ wake: () => {}, hasUnsaved: () => unsaved > 0 });
  const mine = deviceNamed("Chrome on Linux", key.publicKey);
  openDevices({ devices: [mine, deviceNamed("Work laptop", testKey(2).publicKey)] });
  await press("Remove Chrome on Linux");
  await press("Remove device");
  expect(
    await screen.findByText("You can remove this device once your changes are saved or reviewed."),
  ).toBeDefined();
  expect(changed).not.toHaveBeenCalled();
  unsaved = 0;
  await press("Remove device");
  await waitFor(() => expect(changed).toHaveBeenCalled());
  leave();
});

describe("removing this device", () => {
  const work = { publicKey: base64(testKey(2).publicKey), name: "Work laptop" };
  const devices = [...linkedAnswer.devices, work];
  let both = identity;
  beforeEach(async () => {
    both = identity.with(await addDevice(key, identity, testKey(2).publicKey));
  });

  const removeThis = async () => {
    await press("Your devices");
    await press("Remove Chrome on Linux");
    await press("Remove device");
  };

  test("signs out, even if the cloud can’t be reached after that", async () => {
    let isDown = false;
    const unlessDown = (answer: object) => () => (isDown ? refusal(503, "unavailable") : answer);
    stubCloud({
      GetMe: unlessDown({ user: jordan }),
      GetDevices: unlessDown({ ...linkedAnswer, identity: inJson(both), devices }),
      ChangeDevices() {
        isDown = true;
        return {};
      },
    });
    renderWithQueries(<CloudApp />);
    await removeThis();
    expect(await screen.findByRole("button", { name: "Continue with Google" })).toBeDefined();
    expect(await screen.findByText(/^Removed/)).toBeDefined();
  });

  test("leaves a session alone that another page started in the meantime", async () => {
    let me: object = { user: jordan };
    let finish: (() => void) | undefined;
    stubCloud({
      GetMe: () => me,
      GetDevices: () => ({ ...linkedAnswer, identity: inJson(both), devices }),
      ChangeDevices: () => new Promise((resolve) => (finish = () => resolve({}))),
    });
    const queries = renderApp();
    await removeThis();
    await waitFor(() => expect(finish).toBeDefined());
    me = { user: jordan, identityId: "" };
    await act(() => queries.invalidateQueries({ queryKey: ["me"] }));
    me = new Promise(() => {});
    const seen = textsSeen();
    finish?.();
    await waitFor(() => expect(queries.isMutating()).toBe(0));
    await act(() => sleep(50));
    expect(seen().filter((text) => text.includes("Continue with Google"))).toEqual([]);
    expect(screen.getByText("Opening MoneyMap…")).toBeDefined();
  });

  test("finds a session that another page started and this one didn’t know", async () => {
    let isNewer = false;
    stubCloud({
      GetMe: () => ({
        user: jordan,
        households: [{ ...household, needsInvite: isNewer }],
        identityId: isNewer ? "" : base64(identity.id),
      }),
      async GetDevices() {
        if (!isNewer) return { ...linkedAnswer, identity: inJson(both), devices };
        await sleep(100);
        return { ...linkedAnswer, isLinked: false };
      },
      GetHousehold: () => ({ members: [{ user: jordan, role: "ROLE_OWNER" }] }),
      CreateAccessToken: () => new Promise(() => {}),
      AskForApproval: () => ({ approvalId: "a_1" }),
      GetApproval: () => ({}),
      ChangeDevices() {
        isNewer = true;
        // Its key is off the list now.
        kept.device = { key: testKey(7), trusted: null };
        return {};
      },
    });
    const seen = textsSeen();
    renderWithQueries(<CloudApp />);
    await removeThis();
    expect(await screen.findByText(/^Approve this/, {}, { timeout: 3000 })).toBeDefined();
    expect(seen().filter((text) => text.includes("Get back in"))).toEqual([]);
  });
});

test("closes the household once another page linked this device to another identity, even if the cloud can’t be reached then", async () => {
  const other = new CheckedIdentity(
    create(IdentitySchema, { statements: [await startIdentity(testKey(7))] }),
  );
  let isOther = false;
  stubCloud({
    GetMe: () => (isOther ? refusal(503, "unavailable") : { user: jordan }),
    GetDevices: () => ({ ...linkedAnswer, ...(isOther && { identity: inJson(other) }) }),
  });
  const queries = renderApp();
  expect(await screen.findByText("Welcome, Jordan")).toBeDefined();
  isOther = true;
  kept.device = { key: testKey(7), trusted: other };
  void queries.invalidateQueries({ queryKey: ["devices"] });
  expect(await screen.findByText("Opening MoneyMap…")).toBeDefined();
  expect(await screen.findByText("Can’t reach MoneyMap", {}, { timeout: 12_000 })).toBeDefined();
}, 15_000);

test("opens soon if GetMe’s answer from before this device was linked comes after that", async () => {
  let me = { user: jordan, identityId: base64(identity.id) };
  stubCloud({ GetMe: () => me });
  const queries = renderApp();
  expect(await screen.findByText("Welcome, Jordan")).toBeDefined();
  me = { user: jordan, identityId: "" };
  void queries.invalidateQueries({ queryKey: ["me"] });
  expect(await screen.findByText("Opening MoneyMap…")).toBeDefined();
  me = { user: jordan, identityId: base64(identity.id) };
  expect(await screen.findByText("Welcome, Jordan", {}, { timeout: 3000 })).toBeDefined();
});

test("asks GetMe again after linking this device, but then lets it take its time", async () => {
  let isLinked = false;
  let finishLinking: (() => void) | undefined;
  let answer: ((me: object) => void) | undefined;
  const GetMe = vi.fn(() => new Promise((resolve) => (answer = resolve)) as object);
  GetMe.mockReturnValueOnce({ user: jordan, identityId: "" });
  const GetDevices = vi.fn(() => ({ ...linkedAnswer, isLinked }));
  stubCloud({
    GetMe,
    GetDevices,
    LinkSession: () => new Promise((resolve) => (finishLinking = () => resolve({}))),
  });
  const queries = renderApp();
  await waitFor(() => expect(finishLinking).toBeDefined());
  void queries.invalidateQueries({ queryKey: ["me"] });
  await waitFor(() => expect(GetMe).toHaveBeenCalledTimes(2));
  isLinked = true;
  finishLinking?.();
  await waitFor(() => expect(GetMe).toHaveBeenCalledTimes(3));
  const looks = GetDevices.mock.calls.length;
  await waitFor(() => expect(GetDevices.mock.calls.length).toBeGreaterThan(looks + 1), {
    timeout: 4000,
  });
  expect(GetMe).toHaveBeenCalledTimes(3);
  answer?.({ user: jordan });
  expect(await screen.findByText("Welcome, Jordan")).toBeDefined();
}, 10_000);

test("asks someone to get back in at once, even if the cloud can’t be reached any more", async () => {
  const GetMe = vi.fn(() => refusal(503, "unavailable") as object);
  GetMe.mockReturnValueOnce({ user: jordan, households: [{ ...household, needsInvite: true }] });
  stubCloud({ GetMe });
  renderWithQueries(<CloudApp />);
  expect(await screen.findByText("Get back in")).toBeDefined();
});

test("doesn’t ask someone to get back in while their household was only looked up too early", async () => {
  let isLinked = false;
  let isDown = false;
  let tries = 0;
  const seen = textsSeen();
  const me = () => ({
    user: jordan,
    households: [{ ...household, needsInvite: !isLinked }],
    identityId: isLinked ? base64(identity.id) : "",
  });
  stubCloud({
    GetMe: () => (isLinked && ++tries < 3 ? refusal(503, "unavailable") : me()),
    GetDevices() {
      if (!isDown) return { ...linkedAnswer, isLinked };
      isDown = false;
      return refusal(503, "unavailable");
    },
    LinkSession() {
      isLinked = true;
      isDown = true;
      return {};
    },
    GetHousehold: () => ({ members: [{ user: jordan, role: "ROLE_OWNER" }] }),
    CreateAccessToken: () => ({ accessToken: "token" }),
  });
  renderWithQueries(<CloudApp />);
  expect(
    await screen.findByText("Connecting to your home server…", {}, { timeout: 15_000 }),
  ).toBeDefined();
  expect(tries).toBeGreaterThan(2);
  expect(seen().filter((text) => text.includes("Get back in"))).toEqual([]);
}, 20_000);

test("shows the code in one window at a time, and not in the next once the device is approved", async () => {
  kept.device = { key: testKey(7), trusted: null };
  stubCloud({
    GetMe: () => ({ user: jordan }),
    GetDevices: () => ({ identity: inJson(identity), sessionId: "session" }),
    AskForApproval: () => ({ approvalId: "a_1" }),
    GetApproval: () => ({}),
  });
  let otherIsDone = () => {};
  const other = new Promise<void>((resolve) => {
    otherIsDone = resolve;
  });
  vi.spyOn(navigator.locks, "request").mockImplementation((async (
    _: string,
    { ifAvailable }: LockOptions,
    use: (lock: object | null) => unknown,
  ) => {
    if (ifAvailable) return use(null);
    await other;
    return use({});
  }) as typeof navigator.locks.request);
  const asking = vi.spyOn(PersonsDevices.prototype, "waitForApproval");
  renderWithQueries(<CloudApp />);
  expect(await screen.findByText("The code is in your other MoneyMap window.")).toBeDefined();
  kept.device = thisDevice;
  stubCloud({ GetMe: () => ({ user: jordan }), GetDevices: () => linkedAnswer });
  otherIsDone();
  expect(await screen.findByText("Create a household")).toBeDefined();
  expect(asking).not.toHaveBeenCalled();
});

test("offers the page about devices to someone without a household", async () => {
  stubCloud({ GetMe: () => ({ user: jordan }) });
  renderWithQueries(<CloudApp />);
  await press(/^Join a household/);
  const link = await screen.findByRole("textbox");
  fireEvent.change(link, { target: { value: "https://example.com/half-a-link" } });
  const open = screen.getByRole("button", { name: "Your devices" });
  open.focus();
  fireEvent.click(open);
  expect(await screen.findByRole("heading", { name: "Your devices" })).toBeDefined();
  const back = screen.getByRole("button", { name: "Back" });
  expect(document.activeElement).toBe(back);
  fireEvent.click(back);
  expect(await screen.findByRole("textbox")).toHaveProperty(
    "value",
    "https://example.com/half-a-link",
  );
});

test("takes back a new start that wasn’t theirs", async () => {
  const keeps = vi.fn(() => ({}));
  stubCloud({ KeepIdentity: keeps });
  openDevices({ newerIdentityAt: timestampNow() });
  await press("It wasn’t me");
  await waitFor(() => expect(keeps).toHaveBeenCalled());
  expect(
    await screen.findByRole("dialog", { name: "Someone else signed in as you" }),
  ).toBeDefined();
});

test("says which households someone else got into", async () => {
  stubCloud({ KeepIdentity: () => ({}) });
  openDevices({ newerIdentityAt: timestampNow(), newerIdentityHouseholds: ["Cottage"] });
  await press("It wasn’t me");
  expect(await screen.findByText(/^They can see the records of Cottage until/)).toBeDefined();
});

const hasNewer = { ...linkedAnswer, newerIdentityAt: "2026-01-02T03:04:05Z" };

test("offers a device that was replaced to use it too, once the cloud can be reached", async () => {
  let isDown = true;
  stubCloud({ GetDevices: () => (isDown ? refusal(503, "unavailable") : hasNewer) });
  openDevices({ newerIdentityAt: timestampNow(), isReplaced: true });
  expect(await screen.findByRole("dialog", { name: "Use this device too?" })).toBeDefined();
  expect(screen.queryByRole("button", { name: "It was me" })).toBeNull();
  await press("Approve this device");
  expect(await screen.findByText(/^That couldn’t be saved/)).toBeDefined();
  expect(kept.device?.trusted).not.toBeNull();
  isDown = false;
  await press("Approve this device");
  await waitFor(() => expect(kept.device?.trusted).toBeNull());
});

test("a device that joins the other one shows its code even if its households can’t be looked up", async () => {
  let isDown = false;
  stubCloud({
    GetMe: () => (isDown ? refusal(503, "unavailable") : { user: jordan }),
    GetDevices: () =>
      kept.device?.trusted ? { ...hasNewer, isReplaced: true } : { identity: inJson(identity) },
    AskForApproval: () => ({ approvalId: "a_1" }),
    GetApproval: () => ({}),
  });
  renderWithQueries(<CloudApp />);
  const approve = await screen.findByRole("button", { name: "Approve this device" });
  isDown = true;
  fireEvent.click(approve);
  expect(await screen.findByText(/^\d{3} \d{3}$/)).toBeDefined();
});

const bothIn = {
  newerIdentityAt: timestampNow(),
  newerIdentityHouseholds: ["Office"],
  ownIdentityHouseholds: ["Cottage"],
};

test("has this device join the other one if each is in other households", async () => {
  stubCloud({ GetDevices: () => hasNewer });
  openDevices(bothIn);
  await press("It was me");
  expect(await screen.findByText(/You’d then have to get back in to Cottage\.$/)).toBeDefined();
  expect(kept.device?.trusted).not.toBeNull();
  await press("Approve this device");
  await waitFor(() => expect(kept.device?.trusted).toBeNull());
});

test("has the other device join this one instead if the person prefers that", async () => {
  const keeps = vi.fn(() => ({}));
  stubCloud({ KeepIdentity: keeps });
  openDevices(bothIn);
  await press("It was me");
  await press("Approve the other one from here instead");
  expect(await screen.findByText("Now sign in on the other device again")).toBeDefined();
  expect(keeps).toHaveBeenCalled();
});

test("doesn’t take a computer’s word for it that a device was replaced", async () => {
  const keeps = vi.fn(() => ({}));
  stubCloud({ KeepIdentity: keeps });
  openDevices({ newerIdentityAt: timestampNow(), isReplaced: true });
  await press("It wasn’t me");
  await waitFor(() => expect(keeps).toHaveBeenCalled());
});

test("shows no old code while the cloud can’t be reached", async () => {
  kept.device = { key: testKey(7), trusted: null };
  let isOffline = false;
  stubCloud({
    GetMe: () => ({ user: jordan }),
    GetDevices: () =>
      isOffline
        ? refusal(503, "unavailable")
        : { identity: inJson(identity), sessionId: "session" },
    AskForApproval: () => ({ approvalId: "a_1" }),
    GetApproval: () => ({}),
  });
  vi.spyOn(PersonsDevices.prototype, "waitForApproval").mockImplementationOnce(
    async (_, { onChange }) => {
      onChange({ code: "111222", isLate: false });
      return "too-many-wrong";
    },
  );
  renderWithQueries(<CloudApp />);
  const again = await screen.findByRole("button", { name: "Show a new code" });
  isOffline = true;
  fireEvent.click(again);
  expect(
    await screen.findByText("Can’t reach MoneyMap. Still trying…", {}, { timeout: 12_000 }),
  ).toBeDefined();
  expect(screen.queryByText("111 222")).toBeNull();
  isOffline = false;
  expect(await screen.findByText(/^\d{3} \d{3}$/, {}, { timeout: 5000 })).toBeDefined();
  expect(screen.queryByText("Can’t reach MoneyMap. Still trying…")).toBeNull();
}, 20_000);

test("asks before showing another code after too many wrong ones", async () => {
  kept.device = { key: testKey(7), trusted: null };
  stubCloud({
    GetMe: () => ({ user: jordan }),
    GetDevices: () => ({ identity: inJson(identity), sessionId: "session" }),
    AskForApproval: () => ({ approvalId: "a_1" }),
    GetApproval: () => ({}),
  });
  vi.spyOn(PersonsDevices.prototype, "waitForApproval").mockResolvedValueOnce("too-many-wrong");
  renderWithQueries(<CloudApp />);
  await press("Show a new code");
  expect(await screen.findByText(/^\d{3} \d{3}$/)).toBeDefined();
});

test("a new device shows a code, and can start again without the others", async () => {
  kept.device = { key: testKey(7), trusted: null };
  let started: Record<string, JsonValue> | undefined;
  const startedIdentity = () =>
    new CheckedIdentity(fromJson(IdentitySchema, { statements: [started?.statement ?? null] }));
  stubCloud({
    GetMe: () => ({
      user: jordan,
      households: [
        {
          id: "h_1",
          name: "Maple Street",
          myRole: "ROLE_EDITOR",
          needsInvite: true,
          otherOwners: ["Sam Park"],
        },
        { id: "h_2", name: "Cottage", myRole: "ROLE_OWNER", needsInvite: true, canDelete: true },
      ],
      identityId: started ? base64(startedIdentity().id) : "",
    }),
    GetDevices: () => ({
      identity: started ? inJson(startedIdentity()) : inJson(identity),
      sessionId: "session",
      isLinked: started !== undefined,
    }),
    AskForApproval: () => ({ approvalId: "a_1" }),
    GetApproval: () => ({}),
    StartIdentity(request) {
      started = request as Record<string, JsonValue>;
      return {};
    },
  });
  renderWithQueries(<CloudApp />);
  expect(await screen.findByText(/^Code( \d){6}$/)).toBeDefined();
  expect(screen.getByText(/^\d{3} \d{3}$/)).toBeDefined();
  await press("I’ve lost all my other devices");
  await press("Start again");
  expect(await screen.findByText("Get back in")).toBeDefined();
  expect(started?.replaces).toBe(base64(identity.id));
  expect(screen.getByText("Ask Sam for a new invite link, then open it here")).toBeDefined();
  expect(screen.queryByRole("button", { name: "Delete Maple Street" })).toBeNull();
  await press("Delete Cottage");
  fireEvent.click(await screen.findByRole("button", { name: "Cancel" }));
  await press("Use the computer of Cottage");
  expect(screen.getByText("Go to Cottage’s computer")).toBeDefined();
});

test("doesn’t go on in a browser that can’t keep the device’s key", async () => {
  stubCloud({ GetMe: () => ({ user: jordan }) });
  const get = vi.spyOn(deviceStore, "get").mockRejectedValue(new StorageFailed());
  renderWithQueries(<CloudApp />);
  expect(await screen.findByText("This browser can’t remember you")).toBeDefined();
  get.mockRestore();
  await press("Try again");
  expect(await screen.findByText("Welcome, Jordan")).toBeDefined();
});

const secret = "AAAAAAAAAAAAAAAAAAAAAA";

test("keeps an invite’s secret while Google signs the person in", () => {
  const open = (path: string) => {
    window.history.replaceState(null, "", path);
    return openedInvite();
  };
  expect(open("/app/")).toBeNull();
  expect(open("/app/join")).toBe("");
  expect(open(`/app/join#${secret}`)).toBe(secret);
  expect(open("/app/join")).toBe(secret);
  expect(open("/app/join#cut-off")).toBe("");
  expect(open("/app/join")).toBe("");
  expect(open(`/app/join#${secret}`)).toBe(secret);
  forgetInvite();
  expect(open("/app/join/ABCD2345")).toBe("");
});

function openHousehold(details: object, homeServer: () => object, AdmitMember = () => ({})) {
  const client = new HouseholdClient({
    device: browser,
    getAccess: () => new Promise(() => {}),
    appVersion: "",
  });
  client.store.setState({ status: "live" });
  const asked = vi.spyOn(client, "ask").mockImplementation(async () => homeServer() as never);
  const me = { userId: "u_1", name: jordan.name, role: "owner", hasLeft: false } as const;
  const fetch = stubCloud({
    GetHousehold: () => ({ household: { id: "h_1", name: "Maple Street" }, ...details }),
    AdmitMember,
    CreateInvite: () => ({ expiresAt: "2030-01-05T12:00:00Z" }),
  });
  renderWithQueries(
    <HouseholdContext value={{ client, me, people: [me] }}>
      <HouseholdPage householdId="h_1" userId="u_1" />
      <Toasts />
    </HouseholdContext>,
  );
  const toCloud = (method: string) =>
    fetch.mock.calls
      .filter(([path]) => String(path).endsWith(`/${method}`))
      .map(([, init]) => JSON.parse(new TextDecoder().decode(init?.body as Uint8Array)));
  return { asked, toCloud };
}

const done = () => ({ case: "done", value: {} });
const inviteKey = inviteKeyOf(secret);
const signature = signJoining(secret, identity);
const samAsks = {
  user: sam,
  identity: inJson(identity),
  inviteKey: base64(inviteKey),
  signature: base64(signature),
  askedAt: "2026-01-02T03:04:05Z",
};

test("has the household’s computer remember someone before the cloud lets them in", async () => {
  const { asked, toCloud } = openHousehold(
    {
      members: [{ user: jordan, role: "ROLE_OWNER" }],
      joinRequests: [samAsks],
      suggestedRole: "ROLE_EDITOR",
    },
    () => {
      expect(toCloud("AdmitMember")).toEqual([]);
      return done();
    },
  );
  await press("Admit Sam Park");
  await waitFor(() => expect(toCloud("AdmitMember")).toHaveLength(1));
  expect(toCloud("AdmitMember")[0]).toEqual({
    householdId: "h_1",
    userId: "u_2",
    role: "ROLE_EDITOR",
    signature: base64(signature),
  });
  const value = create(pb.AdmitPersonRequestSchema, {
    userId: "u_2",
    identity: identity.message,
    inviteKey,
    signature,
    askedAt: timestampFromDate(new Date("2026-01-02T03:04:05Z")),
  });
  expect(asked).toHaveBeenCalledWith({ case: "admitPerson", value });
});

test("doesn’t let someone in whose invite the household’s computer refuses", async () => {
  const { toCloud } = openHousehold(
    { members: [{ user: jordan, role: "ROLE_OWNER" }], joinRequests: [samAsks] },
    () => ({ case: "error", value: { code: pb.Error_Code.INVALID } }),
  );
  await press("Admit Sam Park");
  expect(await screen.findByText(/^This link can’t be used any more/)).toBeDefined();
  expect(toCloud("AdmitMember")).toEqual([]);
});

test("has the household’s computer remember who asked last", async () => {
  const joinRequests = [{ ...samAsks, signature: base64(new Uint8Array(64)) }];
  const details = { members: [{ user: jordan, role: "ROLE_OWNER" }], joinRequests };
  const { asked } = openHousehold(details, done);
  await screen.findByRole("button", { name: "Admit Sam Park" });
  details.joinRequests = [samAsks];
  await press("Admit Sam Park");
  await waitFor(() => expect(asked).toHaveBeenCalled());
  expect(asked.mock.calls[0]?.[0].value).toMatchObject({ signature });
});

test("doesn’t let someone in whose request was withdrawn since the page showed it", async () => {
  const details = { members: [{ user: jordan, role: "ROLE_OWNER" }], joinRequests: [samAsks] };
  const { asked, toCloud } = openHousehold(details, done);
  await screen.findByRole("button", { name: "Admit Sam Park" });
  details.joinRequests = [];
  await press("Admit Sam Park");
  expect(await screen.findByText("Sam Park isn’t asking to join any more.")).toBeDefined();
  expect(asked).not.toHaveBeenCalled();
  expect(toCloud("AdmitMember")).toEqual([]);
});

test("sends a link to someone who lost their devices, whose secret the cloud never gets", async () => {
  const { asked, toCloud } = openHousehold(
    {
      members: [
        { user: jordan, role: "ROLE_OWNER" },
        { user: sam, role: "ROLE_EDITOR", needsInvite: true, lostDevices: true },
      ],
    },
    done,
  );
  expect(await screen.findByText("Needs to be let back in")).toBeDefined();
  await press("Send Sam Park a new link");
  expect(await screen.findByText(/^Works once, until Jan 5/)).toBeDefined();
  const field = screen.getByRole("textbox", { name: "Invite link for Sam" }) as HTMLInputElement;
  const sent = inviteSecretIn(field.value) ?? "";
  const itsKey = inviteKeyOf(sent);
  expect(asked.mock.calls[0]?.[0].value).toMatchObject({ key: itsKey });
  expect(toCloud("CreateInvite")).toEqual([{ householdId: "h_1", key: base64(itsKey) }]);
});

test("someone who lost their devices rejoins with the role they had", async () => {
  openHousehold(
    {
      members: [
        { user: jordan, role: "ROLE_OWNER" },
        { user: sam, role: "ROLE_EDITOR", needsInvite: true, lostDevices: true },
      ],
      joinRequests: [{ ...samAsks, currentRole: "ROLE_EDITOR" }],
    },
    done,
  );
  expect(await screen.findByText("Waiting to rejoin")).toBeDefined();
  expect(screen.queryByRole("combobox", { name: "Role for Sam Park" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Send Sam Park a new link" })).toBeNull();
  await press("Let Sam Park back in");
  expect(await screen.findByText("is back in")).toBeDefined();
});

test.each([
  ["is in", () => ({}), "is back in"],
  ["isn’t asking", () => refusal(404, "not_found"), /request was answered or taken back already/],
])(
  "has the cloud say that someone %s whose request to rejoin isn’t listed any more",
  async (_, answer, said) => {
    const details = {
      members: [
        { user: jordan, role: "ROLE_OWNER" },
        { user: sam, role: "ROLE_EDITOR", needsInvite: true, lostDevices: true },
      ],
      joinRequests: [{ ...samAsks, currentRole: "ROLE_EDITOR" }],
    };
    const { asked, toCloud } = openHousehold(details, done, answer);
    await screen.findByRole("button", { name: "Let Sam Park back in" });
    details.joinRequests = [];
    await press("Let Sam Park back in");
    expect(await screen.findByText(said)).toBeDefined();
    expect(asked).not.toHaveBeenCalled();
    expect(toCloud("AdmitMember")).toMatchObject([{ signature: base64(signature) }]);
  },
);
