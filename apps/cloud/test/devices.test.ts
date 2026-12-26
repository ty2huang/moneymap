import { exports } from "cloudflare:workers";
import {
  addDevice,
  type DeviceKey,
  removeDevice,
  signSession,
  startIdentity,
} from "@moneymap/client/identity/identity";
import { DeviceKind, Role, ServerState } from "@moneymap/contract/cloud";
import { decodeJwt } from "jose";
import { expect, test } from "vitest";
import {
  admit,
  admitted,
  anotherDevice,
  apiFor,
  askToJoin,
  codeOf,
  type HomeComputer,
  hasBeenOffline,
  identityOf,
  invite,
  newDeviceKey,
  type Person,
  pairedHousehold,
  person,
  query,
  signIn,
  startOn,
  whileSigningOut,
} from "./helpers";

const HMAC = new Uint8Array(32).fill(7);
const CPACE = new Uint8Array(48).fill(7);

async function ask({ devices, key }: Person, signer = key) {
  const deviceKey = key.publicKey;
  const { sessionId } = await devices.getDevices({ deviceKey });
  const signature = await signSession(signer, sessionId);
  return devices.askForApproval({
    deviceKey,
    signature,
    name: "Pixel 9",
    kind: DeviceKind.PHONE,
    cpace: CPACE,
  });
}

async function link({ devices, key }: Person) {
  const { sessionId } = await devices.getDevices({ deviceKey: key.publicKey });
  const signature = await signSession(key, sessionId);
  await devices.linkSession({ deviceKey: key.publicKey, signature });
}

// As far as the cloud can tell. Whether the code was right is for the devices to check.
async function approve(first: Person, second: Person) {
  const { approvalId } = await ask(second);
  const identity = await identityOf(first);
  const answer = { approvalId, identityId: identity.id, confirmation: HMAC };
  await first.devices.answerApproval({ ...answer, cpace: HMAC });
  await second.devices.confirmApproval({ ...answer, answer: HMAC });
  const statement = await addDevice(first.key, identity, second.key.publicKey);
  await first.devices.changeDevices({ statement, approvalId });
}

async function linkedSecond(first: Person) {
  const second = await anotherDevice(first);
  await approve(first, second);
  await link(second);
  return second;
}

const devicesSeenBy = ({ devices, key }: Person) =>
  devices.getDevices({ deviceKey: key.publicKey });

test("a person's first device starts their identity", async () => {
  const sam = await person("Sam Lee");
  expect(await devicesSeenBy(sam)).toMatchObject({
    devices: [
      { publicKey: sam.key.publicKey, name: "Chrome on Windows", kind: DeviceKind.COMPUTER },
    ],
    isLinked: true,
    approvals: [],
  });
  expect(await codeOf(startOn(sam, await newDeviceKey()))).toBe("Aborted");
});

test("only the device itself can start an identity", async () => {
  const api = apiFor((await signIn("Sam Lee")).cookie);
  const [own, other] = [await newDeviceKey(), await newDeviceKey()];
  const { sessionId } = await api.devices.getDevices({ deviceKey: own.publicKey });
  const start = async (statement: Awaited<ReturnType<typeof startIdentity>>, signer: DeviceKey) =>
    codeOf(
      api.devices.startIdentity({
        statement,
        signature: await signSession(signer, sessionId),
        name: "Phone",
        kind: DeviceKind.PHONE,
      }),
    );
  const statement = await startIdentity(own);
  expect(await start(statement, other)).toBe("InvalidArgument");
  expect(await start({ ...statement, signature: HMAC }, own)).toBe("InvalidArgument");
  const padded = new Uint8Array([...statement.signature, 0]);
  expect(await start({ ...statement, signature: padded }, own)).toBe("InvalidArgument");
  const elsewhere = { publicKey: own.publicKey, sign: other.sign };
  expect(await start(await startIdentity(elsewhere), own)).toBe("InvalidArgument");
});

test("another device needs approval from one that's linked", async () => {
  const first = await person("Sam Lee");
  const { householdId } = await pairedHousehold(first);
  const second = await anotherDevice(first);
  const stranger = await person("Alex Stranger");
  expect(await devicesSeenBy(second)).toMatchObject({ isLinked: false, approvals: [] });
  expect(await codeOf(second.households.getHousehold({ householdId }))).toBe("PermissionDenied");
  expect(await codeOf(second.accessTokens.createAccessToken({ householdId }))).toBe(
    "PermissionDenied",
  );
  expect(await codeOf(link(second))).toBe("NotFound");
  expect(await codeOf(ask(second, stranger.key))).toBe("InvalidArgument");

  const { approvalId } = await ask(second);
  const identity = await identityOf(first);
  const answer = { approvalId, cpace: HMAC, identityId: identity.id, confirmation: HMAC };
  const statement = await addDevice(first.key, identity, second.key.publicKey);
  expect((await devicesSeenBy(first)).approvals).toMatchObject([
    { id: approvalId, deviceKey: second.key.publicKey, name: "Pixel 9", cpace: CPACE },
  ]);
  expect((await devicesSeenBy(second)).approvals).toEqual([]);

  expect(await codeOf(second.devices.answerApproval(answer))).toBe("PermissionDenied");
  expect(await codeOf(stranger.devices.getApproval({ approvalId }))).toBe("NotFound");
  const confirmed = { ...answer, answer: HMAC };
  expect(await codeOf(second.devices.confirmApproval(confirmed))).toBe("NotFound");
  await first.devices.answerApproval(answer);
  expect(await second.devices.getApproval({ approvalId })).toMatchObject({
    answer: HMAC,
    identityId: identity.id,
    answerConfirmation: HMAC,
  });
  expect(await codeOf(first.devices.changeDevices({ statement, approvalId }))).toBe("NotFound");
  const { id: elsewhere } = await identityOf(stranger);
  for (const other of [{ identityId: elsewhere }, { answer: CPACE }]) {
    expect(await codeOf(second.devices.confirmApproval({ ...confirmed, ...other }))).toBe(
      "NotFound",
    );
  }
  await second.devices.confirmApproval(confirmed);
  expect(await codeOf(first.devices.answerApproval(answer))).toBe("NotFound");
  await first.devices.changeDevices({ statement, approvalId });

  expect(await codeOf(second.devices.getApproval({ approvalId }))).toBe("NotFound");
  await link(second);
  expect((await devicesSeenBy(second)).devices.map(({ name }) => name)).toEqual([
    "Chrome on Windows",
    "Pixel 9",
  ]);
  await second.households.getHousehold({ householdId });
  expect(await identityOf(second)).toEqual(await identityOf(first));
});

test("GetMe says which identity its answer is about", async () => {
  const first = await person("Jordan Lee");
  const { id } = await identityOf(first);
  expect((await first.users.getMe({})).identityId).toEqual(id);
  const second = await anotherDevice(first);
  expect((await second.users.getMe({})).identityId).toHaveLength(0);
});

test("a device that's removed while its call waits can't change anything any more", async () => {
  const sam = await person("Sam Lee");
  const { householdId } = await pairedHousehold(sam);
  await startsAgain(sam);
  const { approvalId } = await ask(await anotherDevice(sam));
  const alex = await person("Alex Kim");
  await askToJoin(alex, await invite(sam, householdId));
  const joining = (await sam.households.getHousehold({ householdId })).joinRequests[0];
  const admitted = { householdId, userId: alex.id, role: Role.OWNER };
  const seen = async () => {
    const back = await signsInAgain(sam);
    const { newerIdentityAt, approvals, devices } = await devicesSeenBy(back);
    const { household, members } = await back.households.getHousehold({ householdId });
    const names = [devices[0]?.name, household?.name, ...members.map(({ user }) => user?.name)];
    return { newerIdentityAt, approvals, names };
  };
  const before = await seen();
  expect(before).toMatchObject({ newerIdentityAt: {}, approvals: [{}] });

  const deviceKey = sam.key.publicKey;
  const calls = [
    ({ devices }: Person) => devices.keepIdentity({}),
    ({ devices }: Person) => devices.declineApproval({ approvalId }),
    ({ devices }: Person) => devices.renameDevice({ deviceKey, name: "Mine" }),
    ({ households }: Person) => households.updateHousehold({ householdId, name: "Mine" }),
  ];
  for (const call of calls) {
    const removed = await signsInAgain(sam);
    expect(await whileSigningOut(removed, () => call(removed))).toBe("Unauthenticated");
  }
  const removed = await signsInAgain(sam);
  const signature = joining?.signature ?? new Uint8Array();
  const admitting = () => removed.households.admitMember({ ...admitted, signature });
  expect(await whileSigningOut(removed, admitting, 2)).toBe("Unauthenticated");
  expect(await seen()).toEqual(before);
});

test("a request is replaced by the next one, and runs out", async () => {
  const first = await person("Sam Lee");
  const second = await anotherDevice(first);
  const askAgain = async () => (await ask(second)).approvalId;
  const look = (approvalId: string) => codeOf(first.devices.getApproval({ approvalId }));
  const [earlier, later] = [await askAgain(), await askAgain()];
  expect(await look(earlier)).toBe("NotFound");
  expect(await look(later)).toBe("worked");
  const longAgo =
    "UPDATE device_approvals SET asked_at = now() - interval '11 minutes' WHERE id = $1";
  await query(longAgo, [later]);
  expect(await look(later)).toBe("NotFound");
  expect((await devicesSeenBy(first)).approvals).toEqual([]);
});

test("declining signs the other device out", async () => {
  const first = await person("Sam Lee");
  const second = await anotherDevice(first);
  const { approvalId } = await ask(second);
  await first.devices.declineApproval({ approvalId });
  expect(await codeOf(second.users.getMe({}))).toBe("Unauthenticated");
  await first.users.getMe({});
});

test("the list only takes what follows it, signed by the device that sends it", async () => {
  const first = await person("Sam Lee");
  const old = await identityOf(first);
  const second = await linkedSecond(first);
  const change = async (from: Person, statement: ReturnType<typeof removeDevice>) =>
    codeOf(from.devices.changeDevices({ statement: await statement }));
  const now = await identityOf(first);
  expect(await change(first, removeDevice(first.key, old, second.key.publicKey))).toBe("Aborted");
  expect(await change(first, removeDevice(second.key, now, first.key.publicKey))).toBe(
    "InvalidArgument",
  );
  const unknown = await newDeviceKey();
  expect(await change(first, removeDevice(first.key, now, unknown.publicKey))).toBe("NotFound");
  expect(await identityOf(first)).toEqual(now);
});

test("a removed device is signed out everywhere, and its key can't come back", async () => {
  const first = await person("Sam Lee");
  const { computer } = await pairedHousehold(first);
  const second = await linkedSecond(first);
  const removed = await removeDevice(first.key, await identityOf(first), second.key.publicKey);
  await first.devices.changeDevices({ statement: removed });
  expect((await computer.next("assignment")).memberChanges).toMatchObject([
    { userId: first.id, removed: false },
  ]);
  expect(await codeOf(second.users.getMe({}))).toBe("Unauthenticated");
  expect((await devicesSeenBy(first)).devices).toHaveLength(1);

  const again = { ...(await anotherDevice(first)), key: second.key };
  expect(await codeOf(link(again))).toBe("NotFound");
  expect(await codeOf(approve(first, again))).toBe("AlreadyExists");
  const last = await removeDevice(first.key, await identityOf(first), first.key.publicKey);
  expect(await codeOf(first.devices.changeDevices({ statement: last }))).toBe("FailedPrecondition");
});

test("devices can be renamed", async () => {
  const sam = await person("Sam Lee");
  const deviceKey = sam.key.publicKey;
  await sam.devices.renameDevice({ deviceKey, name: " Kitchen laptop " });
  expect((await devicesSeenBy(sam)).devices).toMatchObject([
    { name: "Kitchen laptop", originalName: "Chrome on Windows" },
  ]);
  expect(await codeOf(sam.devices.renameDevice({ deviceKey, name: "" }))).toBe("InvalidArgument");
  const other = await newDeviceKey();
  expect(await codeOf(sam.devices.renameDevice({ deviceKey: other.publicKey, name: "A" }))).toBe(
    "NotFound",
  );
});

test("requests for approval are limited", async () => {
  const second = await anotherDevice(await person("Sam Lee"));
  const answers = [];
  // Counting starts again at each full minute, so the tries can be split over two of them. This is one more than both allow.
  for (let i = 0; i < 2 * 10 + 1; i++) answers.push(await codeOf(ask(second)));
  expect(answers).toContain("ResourceExhausted");
});

const DAY_MS = 24 * 60 * 60_000;

async function startedDaysAgo({ id }: Person, days: number) {
  await query("UPDATE identities SET newest_since = $1 WHERE user_id = $2", [
    new Date(Date.now() - days * DAY_MS).toISOString(),
    id,
  ]);
}

async function usedDaysAgo({ key }: Person, days: number) {
  await query("UPDATE devices SET last_used_at = $1 WHERE public_key = decode($2, 'hex')", [
    new Date(Date.now() - days * DAY_MS).toISOString(),
    key.publicKey.toHex(),
  ]);
}

async function startsAgain(lost: Person) {
  const next = await anotherDevice(lost);
  // Of a device that isn't on any list, it's the newest one.
  await startOn(next, next.key, (await identityOf(next)).id);
  return next;
}

// On the same device.
async function signsInAgain(who: Person) {
  const back = { ...(await anotherDevice(who)), key: who.key };
  await link(back);
  return back;
}

async function report(computer: HomeComputer, householdId: string, people: Person[]) {
  const known = [];
  for (const one of people) {
    known.push({ userId: one.id, identityId: (await identityOf(one)).id });
  }
  computer.send({ case: "peopleReport", value: { householdId, people: known } });
}

test("someone who lost their devices is let back in by an owner", async () => {
  const jordan = await person("Jordan Lee");
  const { householdId, computer } = await pairedHousehold(jordan);
  const lost = await admitted(jordan, { householdId, computer }, "Sam Lee");
  await report(computer, householdId, [jordan, lost]);
  const membersSeen = async () => {
    const { members } = await jordan.households.getHousehold({ householdId });
    return members.map(({ needsInvite, lostDevices }) => ({ needsInvite, lostDevices }));
  };
  const isFine = { needsInvite: false, lostDevices: false };
  await expect.poll(membersSeen).toEqual([isFine, isFine]);
  const isPlainMember = { needsInvite: false, otherOwners: [] };
  expect((await lost.users.getMe({})).households).toMatchObject([isPlainMember]);

  const sam = await anotherDevice(lost);
  await startOn(sam, sam.key, (await identityOf(lost)).id);
  expect((await sam.users.getMe({})).households).toMatchObject([
    {
      needsInvite: true,
      lostDevices: true,
      otherOwners: ["Jordan Lee"],
      myRole: Role.EDITOR,
    },
  ]);
  expect(await codeOf(sam.households.getHousehold({ householdId }))).toBe("PermissionDenied");
  expect(await codeOf(sam.households.leaveHousehold({ householdId }))).toBe("PermissionDenied");
  await lost.households.getHousehold({ householdId });
  expect(await membersSeen()).toEqual([isFine, { needsInvite: true, lostDevices: true }]);

  await askToJoin(sam, await invite(jordan, householdId));
  const { joinRequests } = await jordan.households.getHousehold({ householdId });
  expect(joinRequests).toMatchObject([{ user: { id: sam.id }, currentRole: Role.EDITOR }]);
  const isAsking = async () => (await sam.users.getMe({})).waitingFor.length > 0;
  expect(await isAsking()).toBe(true);
  await report(computer, householdId, [jordan, sam]);
  await expect.poll(membersSeen).toEqual([isFine, isFine]);
  // Also if the owner's app doesn't get to tell the cloud.
  expect(await isAsking()).toBe(false);
  expect((await jordan.households.getHousehold({ householdId })).joinRequests).toEqual([]);
  const { signature = new Uint8Array() } = joinRequests[0] ?? {};
  const samIsBack = { householdId, userId: sam.id, role: Role.OWNER, signature };
  const { member } = await jordan.households.admitMember(samIsBack);
  expect(member?.role).toBe(Role.EDITOR);
  await sam.households.getHousehold({ householdId });
  expect(await codeOf(lost.households.getHousehold({ householdId }))).toBe("PermissionDenied");

  // Whoever has the lost device can't undo that.
  expect(await devicesSeenBy(lost)).toMatchObject({ isReplaced: true });
  await lost.devices.keepIdentity({});
  expect(await codeOf(lost.households.getHousehold({ householdId }))).toBe("PermissionDenied");
  const back = await signsInAgain(sam);
  await back.households.getHousehold({ householdId });
  expect(await devicesSeenBy(back)).toMatchObject({ isReplaced: false });
});

test("someone new keeps asking until an owner's app tells the cloud that they're let in", async () => {
  const jordan = await person("Jordan Lee");
  const { householdId, computer } = await pairedHousehold(jordan);
  const sam = await person("Sam Lee");
  await askToJoin(sam, await invite(jordan, householdId));
  await report(computer, householdId, [jordan, sam]);
  const known = async () => (await exports.HomeServer.getByName(computer.id).info()).people?.size;
  await expect.poll(known).toBe(2);
  expect((await sam.users.getMe({})).waitingFor).toHaveLength(1);
  await admit(jordan, { householdId, userId: sam.id, role: Role.EDITOR });
  await sam.households.getHousehold({ householdId });
});

test.each(["is removed", "leaves"])("someone who %s doesn't ask to be let back in", async (how) => {
  const jordan = await person("Jordan Lee");
  const { householdId, computer } = await pairedHousehold(jordan);
  const lost = await admitted(jordan, { householdId, computer }, "Sam Lee");
  await report(computer, householdId, [jordan, lost]);
  const sam = await startsAgain(lost);
  const seen = async () => (await sam.users.getMe({})).households;
  await expect.poll(seen).toMatchObject([{ needsInvite: true }]);
  await askToJoin(sam, await invite(jordan, householdId));
  if (how === "leaves") await lost.households.leaveHousehold({ householdId });
  else await jordan.households.removeMember({ householdId, userId: sam.id });
  expect((await jordan.households.getHousehold({ householdId })).joinRequests).toEqual([]);
  expect((await sam.users.getMe({})).waitingFor).toEqual([]);
});

test("the last owner who can let others in has to stay", async () => {
  const jordan = await person("Jordan Lee");
  const { householdId, computer } = await pairedHousehold(jordan);
  const sam = await admitted(jordan, { householdId, computer }, "Sam Lee", Role.OWNER);
  await report(computer, householdId, [jordan]);
  const needInvites = async () => {
    const { members } = await jordan.households.getHousehold({ householdId });
    return members.map(({ needsInvite }) => needsInvite);
  };
  await expect.poll(needInvites).toEqual([false, true]);
  expect(await codeOf(jordan.households.leaveHousehold({ householdId }))).toBe(
    "FailedPrecondition",
  );
  const stepDown = { householdId, userId: jordan.id, role: Role.EDITOR };
  expect(await codeOf(jordan.households.setMemberRole(stepDown))).toBe("FailedPrecondition");
  await report(computer, householdId, [jordan, sam]);
  await expect.poll(needInvites).toEqual([false, false]);
  await jordan.households.leaveHousehold({ householdId });
});

test("an owner who lost their devices and their computer can delete the household", async () => {
  const lost = await person("Sam Lee");
  const { householdId, computer } = await pairedHousehold(lost);
  await report(computer, householdId, [lost]);
  const sam = await anotherDevice(lost);
  await startOn(sam, sam.key, (await identityOf(lost)).id);
  const seen = async () => (await sam.users.getMe({})).households;
  await expect.poll(seen).toMatchObject([{ needsInvite: true, canDelete: false }]);
  const remove = () =>
    codeOf(sam.households.deleteHousehold({ householdId, confirmName: "The Lee Household" }));
  expect(await remove()).toBe("PermissionDenied");
  computer.disconnect();
  const stateOf = async () => (await seen())[0]?.server?.state;
  await expect.poll(stateOf).toBe(ServerState.OFFLINE);
  await hasBeenOffline(computer, 2);
  expect(await remove()).toBe("PermissionDenied");
  await hasBeenOffline(computer, 4);
  await startedDaysAgo(sam, 2);
  expect(await remove()).toBe("PermissionDenied");
  await startedDaysAgo(sam, 4);
  expect(await remove()).toBe("PermissionDenied");
  await usedDaysAgo(lost, 4);
  expect(await seen()).toMatchObject([{ canDelete: true }]);
  expect(await remove()).toBe("worked");
});

test("owners who all lost their devices can delete the household, but not while one still has theirs", async () => {
  const jordan = await person("Jordan Lee");
  const { householdId, computer } = await pairedHousehold(jordan);
  const sam = await admitted(jordan, { householdId, computer }, "Sam Lee", Role.OWNER);
  await report(computer, householdId, [jordan, sam]);
  const found = await startsAgain(jordan);
  await startedDaysAgo(found, 4);
  const seen = async () => (await found.users.getMe({})).households;
  await expect.poll(seen).toMatchObject([{ needsInvite: true }]);
  computer.disconnect();
  await expect.poll(async () => (await seen())[0]?.server?.state).toBe(ServerState.OFFLINE);
  await hasBeenOffline(computer, 4);
  expect(await seen()).toMatchObject([{ canDelete: false, otherOwners: ["Sam Lee"] }]);
  await startsAgain(sam);
  await usedDaysAgo(jordan, 4);
  await usedDaysAgo(sam, 4);
  expect(await seen()).toMatchObject([{ canDelete: true, otherOwners: ["Sam Lee"] }]);
});

test("an access token is only for the device that got it", async () => {
  const sam = await person("Sam Lee");
  const { householdId } = await pairedHousehold(sam);
  const { accessToken } = await sam.accessTokens.createAccessToken({ householdId });
  expect(decodeJwt(accessToken)).toMatchObject({
    device: sam.key.publicKey.toBase64(),
    identity: (await identityOf(sam)).id.toBase64(),
  });
});

test("a device can keep its identity after someone else started another", async () => {
  const sam = await person("Sam Lee");
  const { householdId, computer } = await pairedHousehold(sam);
  await report(computer, householdId, [sam]);
  const { id } = await identityOf(sam);
  const thief = await startsAgain(sam);
  expect((await devicesSeenBy(sam)).newerIdentityAt).toBeDefined();
  expect((await identityOf(await anotherDevice(sam))).id).not.toEqual(id);
  await expect
    .poll(async () => (await thief.users.getMe({})).households)
    .toMatchObject([{ needsInvite: true }]);

  const alsoTheThief = await anotherDevice(sam);
  await sam.devices.keepIdentity({});
  expect((await devicesSeenBy(sam)).newerIdentityAt).toBeUndefined();
  expect((await identityOf(await anotherDevice(sam))).id).toEqual(id);
  expect(await codeOf(thief.users.getMe({}))).toBe("Unauthenticated");
  expect(await codeOf(alsoTheThief.users.getMe({}))).toBe("Unauthenticated");
  await sam.households.getHousehold({ householdId });

  // They can sign in again, which doesn't get them any further.
  const back = await signsInAgain(thief);
  expect(await codeOf(back.households.getHousehold({ householdId }))).toBe("PermissionDenied");
  await back.devices.keepIdentity({});
  expect(await codeOf(back.households.getHousehold({ householdId }))).toBe("PermissionDenied");
  await (await signsInAgain(sam)).households.getHousehold({ householdId });
});

test("a device that keeps its identity stays signed in, with the others that have it", async () => {
  const sam = await person("Sam Lee");
  const laptop = await anotherDevice(sam);
  await approve(sam, laptop);
  await link(laptop);
  await startsAgain(sam);
  await sam.devices.keepIdentity({});
  expect((await devicesSeenBy(laptop)).devices).toHaveLength(2);
  // There's nothing newer to change then.
  const other = await anotherDevice(sam);
  await sam.devices.keepIdentity({});
  await other.users.getMe({});
});

test("keeping an identity takes back what the others asked to join", async () => {
  const sam = await person("Sam Lee");
  const thief = await startsAgain(sam);
  const alex = await person("Alex Kim");
  const { householdId } = await pairedHousehold(alex);
  const requests = async () => (await alex.households.getHousehold({ householdId })).joinRequests;
  await askToJoin(thief, await invite(alex, householdId));
  expect(await requests()).toHaveLength(1);
  await sam.devices.keepIdentity({});
  expect(await requests()).toEqual([]);

  await startsAgain(sam);
  await askToJoin(sam, await invite(alex, householdId));
  await sam.devices.keepIdentity({});
  expect(await requests()).toHaveLength(1);
});

test("a device hears which households let in a newer identity", async () => {
  const lost = await person("Sam Lee");
  const first = await pairedHousehold(lost);
  await report(first.computer, first.householdId, [lost]);
  const next = await startsAgain(lost);
  const seen = async () => {
    const about = await devicesSeenBy(lost);
    const { newerIdentityHouseholds: newer, ownIdentityHouseholds: own, isReplaced } = about;
    return { newer, own, isReplaced };
  };
  const name = "The Lee Household";
  await expect.poll(seen).toEqual({ newer: [], own: [name], isReplaced: false });
  const second = await pairedHousehold(next);
  await report(second.computer, second.householdId, [next]);
  await expect.poll(seen).toEqual({ newer: [name], own: [name], isReplaced: false });
  await report(first.computer, first.householdId, [next]);
  await expect.poll(seen).toEqual({ newer: [name, name], own: [], isReplaced: true });
  // Nobody else gets the person to give up the one that's let in, also with a household of their own.
  await lost.devices.keepIdentity({});
  const third = await pairedHousehold(lost);
  await report(third.computer, third.householdId, [lost]);
  const back = await signsInAgain(next);
  await expect
    .poll(async () => (await devicesSeenBy(back)).newerIdentityHouseholds)
    .toEqual([name]);
  expect(await devicesSeenBy(back)).toMatchObject({
    newerIdentityAt: expect.anything(),
    isReplaced: false,
  });
});

test("someone else can't delete a household while an owner's device is still used", async () => {
  const sam = await person("Sam Lee");
  const { householdId, computer } = await pairedHousehold(sam);
  await report(computer, householdId, [sam]);
  const thief = await startsAgain(sam);
  computer.disconnect();
  const seen = async () => (await thief.users.getMe({})).households;
  await expect.poll(async () => (await seen())[0]?.server?.state).toBe(ServerState.OFFLINE);
  await hasBeenOffline(computer, 4);
  await startedDaysAgo(sam, 4);
  expect(await seen()).toMatchObject([{ needsInvite: true, canDelete: false }]);
  await usedDaysAgo(sam, 4);
  expect(await seen()).toMatchObject([{ needsInvite: true, canDelete: true }]);
});

test("a new device can withdraw what it asked", async () => {
  const sam = await person("Sam Lee");
  const second = await anotherDevice(sam);
  const { approvalId } = await ask(second);
  await (await anotherDevice(sam)).devices.withdrawApproval({ approvalId });
  expect((await devicesSeenBy(sam)).approvals).toHaveLength(1);
  await second.devices.withdrawApproval({ approvalId });
  expect((await devicesSeenBy(sam)).approvals).toEqual([]);
});

test("a removed device can't start an identity with its old key", async () => {
  const sam = await person("Sam Lee");
  const laptop = await anotherDevice(sam);
  await approve(sam, laptop);
  const removed = await removeDevice(sam.key, await identityOf(sam), laptop.key.publicKey);
  await sam.devices.changeDevices({ statement: removed });
  const back = await anotherDevice(sam);
  const { id } = await identityOf(sam);
  expect(await codeOf(startOn(back, laptop.key, id))).toBe("FailedPrecondition");
  expect(await codeOf(startOn(back, back.key, id))).toBe("worked");
});

test("an owner can change their household while someone else has started a newer identity", async () => {
  const jordan = await person("Jordan Lee");
  const { householdId, computer } = await pairedHousehold(jordan);
  const sam = await admitted(jordan, { householdId, computer }, "Sam Lee", Role.OWNER);
  await report(computer, householdId, [jordan, sam]);
  const thief = await startsAgain(jordan);
  await expect
    .poll(async () => (await thief.users.getMe({})).households)
    .toMatchObject([{ needsInvite: true }]);
  const step = { householdId, userId: sam.id, role: Role.EDITOR };
  expect(await codeOf(jordan.households.setMemberRole(step))).toBe("worked");
  const { members } = await jordan.households.getHousehold({ householdId });
  expect(members.map(({ needsInvite }) => needsInvite)).toEqual([false, false]);
});

test("a household whose computer doesn't check devices needs no invites", async () => {
  const jordan = await person("Jordan Lee");
  const { householdId } = await pairedHousehold(jordan);
  const again = await anotherDevice(jordan);
  await startOn(again, again.key, (await identityOf(jordan)).id);
  expect((await again.users.getMe({})).households).toMatchObject([{ needsInvite: false }]);
  await again.households.getHousehold({ householdId });
});

test("a web app from before there were identities goes on working", async () => {
  const sam = apiFor((await signIn("Sam Lee")).cookie);
  const { householdId } = await pairedHousehold(sam);
  const { accessToken } = await sam.accessTokens.createAccessToken({ householdId });
  expect(decodeJwt(accessToken)).not.toHaveProperty("device");
  expect(
    await sam.devices.getDevices({ deviceKey: (await newDeviceKey()).publicKey }),
  ).toMatchObject({ isLinked: false, devices: [] });
});
