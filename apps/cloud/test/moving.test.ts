import { exports } from "cloudflare:workers";
import { MoveProgress, MoveState, ServerState } from "@moneymap/contract/cloud";
import { importJWK, jwtVerify } from "jose";
import { expect, test, vi } from "vitest";
import { HomeServer } from "../src/homeServer";
import { codeOf, connectedComputer, newHousehold, pairedHousehold, person } from "./helpers";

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
  expect(await oldPc.next("assignment")).toMatchObject({
    household: { id: householdId },
    movingOut: true,
  });
  const { movingIn, household: served, tokenKeys } = await newPc.next("assignment");
  expect(movingIn).toMatchObject({ id: householdId, currency: "CAD" });
  expect(served).toBeUndefined();
  expect((await exports.HomeServer.getByName(newPc.id).info()).isPaired).toBe(true);

  newPc.send({ case: "moveSourceRequest", value: {} });
  const { url, channelKey, token } = await newPc.next("moveSource");
  expect({ url, channelKey }).toEqual({ url: "https://old.example", channelKey: oldPc.channelKey });
  const x = tokenKeys[0]?.toBase64({ alphabet: "base64url", omitPadding: true }) ?? "";
  const key = await importJWK({ kty: "OKP", crv: "Ed25519", x }, "EdDSA");
  const { payload } = await jwtVerify(token, key, { audience: oldPc.id });
  expect(payload).toMatchObject({ sub: newPc.id, hid: householdId, use: "move" });
  expect(payload.role).toBeUndefined();

  const report = (progress: MoveProgress) =>
    newPc.send({ case: "moveReport", value: { householdId, progress } });
  report(MoveProgress.RECORDS_TOO_NEW);
  await expect
    .poll(async () => (await household())?.move?.state)
    .toBe(MoveState.NEW_SERVER_TOO_OLD);
  report(MoveProgress.READY);
  report(MoveProgress.READY);
  const finished = await newPc.next("assignment");
  expect(finished).toMatchObject({ household: { id: householdId } });
  expect(finished.movingIn).toBeUndefined();
  const released = await oldPc.next("assignment");
  expect(released).toMatchObject({ movingOut: false });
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
  expect(await oldPc.next("assignment")).toMatchObject({
    household: { id: householdId },
    movingOut: false,
  });
  await newPc.next("assignment");
  expect((await newPc.next("assignment")).movingIn).toBeUndefined();
  newPc.send({ case: "moveReport", value: { householdId, progress: MoveProgress.READY } });
  await newPc.pairingCode();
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
  await oldPc.connect();
  expect((await oldPc.next("assignment")).household).toBeUndefined();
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
  expect(await household()).toMatchObject({ server: { id: newPc.id } });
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
  const create = jordan.households.createHousehold(newHousehold(await newPc.pairingCode()));
  expect(await codeOf(create)).toBe("Internal");
  confirming.mockRestore();
  expect(await codeOf(move())).toBe("NotFound");
  expect((await household())?.move).toBeUndefined();
});
