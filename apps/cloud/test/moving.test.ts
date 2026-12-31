import { exports } from "cloudflare:workers";
import { timestampFromMs } from "@bufbuild/protobuf/wkt";
import { Code } from "@connectrpc/connect";
import { MoveProgress, MoveState, ServerState } from "@moneymap/contract/cloud";
import { importJWK, jwtVerify } from "jose";
import { expect, test, vi } from "vitest";
import { HomeServer } from "../src/homeServer";
import {
  admitted,
  anotherDevice,
  codeOf,
  connectedComputer,
  type HomeComputer,
  identityOf,
  NOTHING,
  newHousehold,
  type Person,
  pairedHousehold,
  person,
  savedAbout,
  startOn,
} from "./helpers";

async function moving() {
  const jordan = await person("Jordan Lee");
  const { householdId, computer: oldPc } = await pairedHousehold(jordan);
  const newPc = await connectedComputer();
  const move = async (options = {}) => {
    const pairingCode = await newPc.pairingCode();
    const request = { householdId, pairingCode, serverLabel: "Attic PC", ...options };
    return (await jordan.households.moveServer(request)).household;
  };
  const household = async () =>
    (await jordan.households.getHousehold({ householdId })).household ?? null;
  return { jordan, householdId, oldPc, newPc, move, household };
}

test("a household moves once the new computer has its records", async () => {
  const { jordan, householdId, oldPc, newPc, move, household } = await moving();
  oldPc.send({ case: "address", value: { url: "https://old.example" } });
  expect(await move()).toMatchObject({
    server: { id: oldPc.id },
    move: { serverLabel: "Attic PC", state: MoveState.COPYING },
  });
  const leaving = await oldPc.next("assignment");
  expect(leaving.household?.id).toBe(householdId);
  const { movingIn, household: served, tokenKeys, moveId } = await newPc.next("assignment");
  expect(leaving.movingOut?.moveId).toBe(moveId);
  expect(movingIn).toMatchObject({ id: householdId, currency: "CAD" });
  expect(served).toBeUndefined();
  expect((await exports.HomeServer.getByName(newPc.id).info()).isPaired).toBe(true);

  newPc.send({ case: "moveSourceRequest", value: {} });
  const { url, channelKey, token, moveId: sourceOf } = await newPc.next("moveSource");
  expect(sourceOf).toBe(moveId);
  expect({ url, channelKey }).toEqual({ url: "https://old.example", channelKey: oldPc.channelKey });
  const x = tokenKeys[0]?.toBase64({ alphabet: "base64url", omitPadding: true }) ?? "";
  const key = await importJWK({ kty: "OKP", crv: "Ed25519", x }, "EdDSA");
  const { payload } = await jwtVerify(token, key, { audience: oldPc.id });
  expect(payload).toMatchObject({ sub: newPc.id, hid: householdId, mid: moveId, use: "move" });
  expect(payload.role).toBeUndefined();

  const report = (progress: MoveProgress) =>
    newPc.send({ case: "moveReport", value: { moveId, progress } });
  report(MoveProgress.RECORDS_TOO_NEW);
  await expect
    .poll(async () => (await household())?.move?.state)
    .toBe(MoveState.NEW_SERVER_TOO_OLD);
  report(MoveProgress.NOT_APPROVED);
  await expect
    .poll(async () => (await household())?.move)
    .toMatchObject({ id: moveId, state: MoveState.NOT_APPROVED });
  report(MoveProgress.COPYING);
  await expect.poll(async () => (await household())?.move?.state).toBe(MoveState.COPYING);
  report(MoveProgress.READY);
  report(MoveProgress.READY);
  const finished = await newPc.next("assignment");
  expect(finished).toMatchObject({ household: { id: householdId }, moveId });
  expect(finished.movingIn).toBeUndefined();
  const released = await oldPc.next("assignment");
  expect(released.movingOut).toBeUndefined();
  expect(released.moveId).toBe("");
  expect(released.household).toBeUndefined();
  expect(await household()).toMatchObject({ server: { id: newPc.id, label: "Attic PC" } });
  expect((await household())?.move).toBeUndefined();
  const access = await jordan.accessTokens.createAccessToken({ householdId });
  expect(access.channelKey).toEqual(newPc.channelKey);
  await jordan.households.createHousehold(newHousehold(await oldPc.pairingCode()));
});

test("a cancelled move leaves everything as it was", async () => {
  const { jordan, householdId, oldPc, newPc, move, household } = await moving();
  await jordan.households.cancelServerMove({ householdId });
  await move();
  const pairingCode = await (await connectedComputer()).pairingCode();
  const another = { householdId, pairingCode, serverLabel: "Den PC" };
  expect(await codeOf(jordan.households.moveServer(another))).toBe("FailedPrecondition");
  await jordan.households.cancelServerMove({ householdId });
  await oldPc.next("assignment");
  const { household: kept, movingOut } = await oldPc.next("assignment");
  expect(kept?.id).toBe(householdId);
  expect(movingOut).toBeUndefined();
  const { moveId } = await newPc.next("assignment");
  expect((await newPc.next("assignment")).movingIn).toBeUndefined();
  const late = { case: "moveReport", value: { moveId, progress: MoveProgress.READY } } as const;
  newPc.send(late);
  await move();
  expect((await newPc.next("assignment")).moveId).not.toBe(moveId);
  newPc.send(late);
  newPc.send({ case: "moveSourceRequest", value: {} });
  await newPc.next("moveSource");
  expect((await household())?.move?.state).toBe(MoveState.COPYING);
  await jordan.households.cancelServerMove({ householdId });
  expect(await household()).toMatchObject({ server: { id: oldPc.id } });
  expect((await household())?.move).toBeUndefined();
});

test("a lost computer can be replaced without its records", async () => {
  const { householdId, oldPc, newPc, move, household } = await moving();
  oldPc.disconnect();
  await expect.poll(async () => (await household())?.server?.state).toBe(ServerState.OFFLINE);
  expect(await codeOf(move())).toBe("FailedPrecondition");
  await move({ withoutRecords: true });
  expect((await newPc.next("assignment")).movingIn).toMatchObject({ id: householdId });
  expect((await newPc.next("assignment")).household).toMatchObject({ id: householdId });
  expect(await savedAbout(oldPc)).toEqual(NOTHING);
  await oldPc.connect();
  expect((await oldPc.next("assignment")).household).toBeUndefined();
});

test("a new computer doesn't take someone else for the owner", async () => {
  const { jordan, householdId, oldPc, newPc, move } = await moving();
  const identityId = (await identityOf(jordan)).id;
  const people = [{ userId: jordan.id, identityId }];
  oldPc.send({ case: "peopleReport", value: { householdId, people } });
  const stranger = await anotherDevice(jordan);
  await startOn(stranger, stranger.key, identityId);
  const access = (who: Person) => codeOf(who.accessTokens.createAccessToken({ householdId }));
  const isKnown = async () => (await stranger.users.getMe({})).households[0]?.needsInvite;
  await expect.poll(isKnown).toBe(true);
  // To get back in, which the computer itself decides.
  expect(await access(stranger)).toBe("worked");

  oldPc.disconnect();
  await move({ withoutRecords: true });
  await newPc.next("assignment");
  await newPc.next("assignment");
  expect(await access(stranger)).toBe("PermissionDenied");
  expect(await isKnown()).toBe(true);
  expect(await access(jordan)).toBe("worked");
  newPc.send({ case: "peopleReport", value: { householdId, people } });
  await expect.poll(() => access(stranger)).toBe("worked");
});

test("an older backup on a new computer doesn't bring a replaced identity back", async () => {
  const { jordan: lost, householdId, oldPc, newPc } = await moving();
  const jordan = await anotherDevice(lost);
  await startOn(jordan, jordan.key, (await identityOf(lost)).id);
  const known = async (who: Person, minute: number) => {
    const knownSince = timestampFromMs(Date.UTC(2026, 0, 1, 0, minute));
    const people = [{ userId: who.id, identityId: (await identityOf(who)).id, knownSince }];
    return { case: "peopleReport" as const, value: { householdId, people } };
  };
  const access = (who: Person) => codeOf(who.accessTokens.createAccessToken({ householdId }));
  const seenBy = async (who: Person) => (await who.users.getMe({})).households;
  oldPc.send(await known(lost, 1));
  await expect.poll(() => seenBy(jordan)).toMatchObject([{ needsInvite: true }]);
  oldPc.send(await known(jordan, 2));
  await expect.poll(() => seenBy(jordan)).toMatchObject([{ needsInvite: false }]);

  const pairingCode = await newPc.pairingCode();
  const replacement = { householdId, pairingCode, serverLabel: "Attic PC", withoutRecords: true };
  await jordan.households.moveServer(replacement);
  await newPc.next("assignment");
  await newPc.next("assignment");
  newPc.send(await known(lost, 1));
  await expect.poll(() => seenBy(jordan)).toMatchObject([{ needsInvite: true, lostDevices: true }]);
  expect(await seenBy(lost)).toMatchObject([{ needsInvite: true }]);
  expect(await access(lost)).toBe("PermissionDenied");
  expect(await access(jordan)).toBe("worked");
  newPc.send(await known(jordan, 3));
  await expect.poll(() => seenBy(jordan)).toMatchObject([{ needsInvite: false }]);
});

test("a move that's cancelled after the new computer was lost erases that computer", async () => {
  const { jordan, householdId, newPc, move, household } = await moving();
  await move();
  newPc.disconnect();
  await expect
    .poll(async () => (await exports.HomeServer.getByName(newPc.id).info()).isOnline)
    .toBe(false);
  expect((await savedAbout(newPc)).keys).toContain("movingIn");
  await jordan.households.cancelServerMove({ householdId });
  expect(await savedAbout(newPc)).toEqual(NOTHING);
  expect((await household())?.move).toBeUndefined();
});

test("only owners can move a household, and deleting it ends the move", async () => {
  const { jordan, householdId, oldPc, newPc, move } = await moving();
  const sam = await person("Sam Lee");
  expect(await codeOf(sam.households.cancelServerMove({ householdId }))).toBe("NotFound");
  await move();
  await jordan.households.deleteHousehold({ householdId, confirmName: "The Lee Household" });
  await newPc.next("assignment");
  expect((await newPc.next("assignment")).movingIn).toBeUndefined();
  for (const isPaired of [oldPc, newPc].map(async ({ id }) => {
    return (await exports.HomeServer.getByName(id).info()).isPaired;
  })) {
    expect(await isPaired).toBe(false);
  }
});

test("a household deleted just as its move finishes stays deleted", async () => {
  const { jordan, householdId, oldPc, newPc, move } = await moving();
  const deleted = Promise.withResolvers<void>();
  const { release } = HomeServer.prototype;
  const releasing = vi
    .spyOn(HomeServer.prototype, "release")
    .mockImplementationOnce(async function (this: HomeServer, ...args) {
      await jordan.households.deleteHousehold({ householdId, confirmName: "The Lee Household" });
      deleted.resolve();
      await release.apply(this, args);
    });
  await move({ withoutRecords: true });
  await newPc.next("assignment");
  const { household, movingIn } = await newPc.next("assignment");
  expect(household).toBeUndefined();
  expect(movingIn).toBeUndefined();
  await deleted.promise;
  await expect
    .poll(async () => (await exports.HomeServer.getByName(oldPc.id).info()).isPaired)
    .toBe(false);
  expect((await exports.HomeServer.getByName(newPc.id).info()).isPaired).toBe(false);
  releasing.mockRestore();
});

test("deleting a household whose move got stuck at the end frees both computers", async () => {
  const { jordan, householdId, oldPc, newPc, move, household } = await moving();
  const releasing = vi
    .spyOn(HomeServer.prototype, "release")
    .mockRejectedValueOnce(new Error("the old server's object is gone for a moment"));
  await move({ withoutRecords: true });
  await expect.poll(() => releasing.mock.calls.length).toBe(1);
  expect(await household()).toMatchObject({
    server: { id: newPc.id },
    move: { serverLabel: "Attic PC", state: MoveState.FINISHING },
  });
  await expect(jordan.households.cancelServerMove({ householdId })).rejects.toMatchObject({
    code: Code.FailedPrecondition,
  });
  await jordan.households.deleteHousehold({ householdId, confirmName: "The Lee Household" });
  for (const computer of [oldPc, newPc]) {
    await computer.next("assignment");
    expect((await computer.next("assignment")).household).toBeUndefined();
    await jordan.households.createHousehold(newHousehold(await computer.pairingCode()));
  }
  releasing.mockRestore();
});

test("a household can't move to a computer that another one was just created on", async () => {
  const { jordan, newPc, move, household } = await moving();
  const confirming = vi
    .spyOn(HomeServer.prototype, "confirm")
    .mockRejectedValueOnce(new Error("the connection was lost"));
  const create = async () =>
    codeOf(jordan.households.createHousehold(newHousehold(await newPc.pairingCode())));
  expect(await create()).toBe("Internal");
  confirming.mockRestore();
  expect(await create()).toBe("NotFound");
  expect(await codeOf(move())).toBe("NotFound");
  expect((await household())?.move).toBeUndefined();
});

test("a new computer that went offline isn't mistaken for one that's too old", async () => {
  const { jordan, householdId, newPc } = await moving();
  const pairingCode = await newPc.pairingCode();
  newPc.disconnect();
  await expect.poll(() => savedAbout(newPc)).toEqual(NOTHING);
  const request = { householdId, pairingCode, serverLabel: "Attic PC" };
  expect(await codeOf(jordan.households.moveServer(request))).toBe("NotFound");
});

test("computers that are too old to copy records are refused, and keep their code", async () => {
  const { jordan, householdId, oldPc, newPc, household } = await moving();
  const reconnect = async (computer: HomeComputer, canMove: boolean, protocol = 4) => {
    await computer.connect({ canMove, protocol });
    await computer.next("assignment");
  };
  await reconnect(newPc, false);
  const pairingCode = await newPc.pairingCode();
  const request = { householdId, pairingCode, serverLabel: "Attic PC" };
  expect(await codeOf(jordan.households.moveServer(request))).toBe("Unimplemented");
  await reconnect(newPc, true);
  await reconnect(oldPc, false);
  expect(await codeOf(jordan.households.moveServer(request))).toBe("FailedPrecondition");
  // It would wait for a code that the new one doesn't show.
  await reconnect(oldPc, true, 5);
  expect(await codeOf(jordan.households.moveServer(request))).toBe("Unimplemented");
  expect((await household())?.move).toBeUndefined();
  await reconnect(newPc, true, 5);
  await jordan.households.moveServer(request);
});

test("a move that can't start on the new computer leaves the old one as it was", async () => {
  const { move, household, oldPc } = await moving();
  const starting = vi
    .spyOn(HomeServer.prototype, "startMovingIn")
    .mockRejectedValueOnce(new Error("the connection was lost"));
  expect(await codeOf(move())).toBe("Internal");
  starting.mockRestore();
  expect((await household())?.move).toBeUndefined();
  await oldPc.next("assignment");
  expect((await oldPc.next("assignment")).movingOut).toBeUndefined();
});

test("a replacement isn't undone by the new computer still asking for the records", async () => {
  const { householdId, newPc, move, household } = await moving();
  let isReleased = false;
  const { release } = HomeServer.prototype;
  const releasing = vi
    .spyOn(HomeServer.prototype, "release")
    .mockImplementationOnce(async function (this: HomeServer, ...args) {
      await release.apply(this, args);
      isReleased = true;
      // Leaves time for the question below.
      await new Promise((resolve) => setTimeout(resolve, 300));
    });
  await move({ withoutRecords: true });
  await newPc.next("assignment");
  await expect.poll(() => isReleased).toBe(true);
  newPc.send({ case: "moveSourceRequest", value: {} });
  expect((await newPc.next("assignment")).household).toMatchObject({ id: householdId });
  expect(await household()).toMatchObject({ server: { id: newPc.id } });
  releasing.mockRestore();
});

test("moving back doesn't let in people who were removed meanwhile", async () => {
  const { jordan, householdId, oldPc, newPc, move } = await moving();
  const sam = await admitted(jordan, { householdId, computer: oldPc }, "Sam Lee");
  const served = async (computer: HomeComputer, isServed = true) => {
    let assignment = await computer.next("assignment");
    while (!!assignment.household !== isServed) assignment = await computer.next("assignment");
    return assignment;
  };
  await move({ withoutRecords: true });
  await served(newPc);
  await served(oldPc, false);
  await jordan.households.removeMember({ householdId, userId: sam.id });

  const pairingCode = await oldPc.pairingCode();
  const back = { householdId, pairingCode, serverLabel: "Den PC", withoutRecords: true };
  await jordan.households.moveServer(back);
  const { memberChanges } = await served(oldPc);
  expect(memberChanges.map(({ userId }) => userId)).toContain(sam.id);
});

test("someone who's removed just as a move finishes stays removed", async () => {
  const { jordan, householdId, oldPc, newPc, move } = await moving();
  const sam = await admitted(jordan, { householdId, computer: oldPc }, "Sam Lee");
  const { leftFor } = HomeServer.prototype;
  const removing = async (left: ReturnType<typeof leftFor>) => {
    await jordan.households.removeMember({ householdId, userId: sam.id });
    return left;
  };
  const leaving = vi
    .spyOn(HomeServer.prototype, "leftFor")
    // Calls of a Durable Object's functions can also give a promise.
    .mockImplementationOnce(function (this: HomeServer, id: string) {
      return removing(leftFor.call(this, id)) as unknown as ReturnType<typeof leftFor>;
    });
  await move({ withoutRecords: true });
  let assignment = await newPc.next("assignment");
  while (!assignment.household) assignment = await newPc.next("assignment");
  expect(assignment.memberChanges.filter(({ userId }) => userId === sam.id)).toMatchObject([
    { removed: true },
  ]);
  leaving.mockRestore();
});
