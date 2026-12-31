import { runInDurableObject } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import { Code } from "@connectrpc/connect";
import { ServerState, UpdateState } from "@moneymap/contract/cloud";
import { expect, test, vi } from "vitest";
import { HomeServer } from "../src/homeServer";
import {
  admitted,
  codeOf,
  connectedComputer,
  type HomeComputer,
  pairedHousehold,
  person,
} from "./helpers";

const MINUTE = 60_000;

async function household() {
  const owner = await person("Jordan Lee");
  const { householdId, computer } = await pairedHousehold(owner);
  const update = () => owner.households.updateServer({ householdId });
  const server = async () =>
    (await owner.households.getHousehold({ householdId })).household?.server;
  const report = async (state: UpdateState, expected: object, latestVersion = "1.1.0") => {
    computer.send({ case: "updateReport", value: { state, latestVersion } });
    await expect.poll(server).toMatchObject(expected);
  };
  return { owner, householdId, computer, update, server, report };
}

async function afterMinutes<T>(minutes: number, check: () => Promise<T>): Promise<T> {
  const later = vi.spyOn(Date, "now").mockReturnValue(Date.now() + minutes * MINUTE);
  try {
    return await check();
  } finally {
    later.mockRestore();
  }
}

// Without this, a computer counts as gone 75 seconds after it was last heard, and slow tests use up some of those.
async function staysConnected(computer: HomeComputer, minutes: number) {
  await runInDurableObject(exports.HomeServer.getByName(computer.id), (_, state) => {
    for (const socket of state.getWebSockets()) {
      socket.serializeAttachment({
        ...socket.deserializeAttachment(),
        provedAt: Date.now() + minutes * MINUTE,
      });
    }
  });
}

async function reconnect(computer: HomeComputer, options: object) {
  await computer.connect(options);
  await computer.next("assignment");
}

test("an owner has the server update itself", async () => {
  const { householdId, computer, update, server, report } = await household();
  await report(UpdateState.UNSPECIFIED, { state: ServerState.ONLINE, latestVersion: "1.1.0" });
  expect(await server()).toMatchObject({ version: "1.0.0", protocol: 1, canUpdate: true });

  await update();
  await computer.next("updateRequest");
  expect(await server()).toMatchObject({ state: ServerState.UPDATING, updateStep: 0 });
  await update();
  // The server isn't asked twice, so something else is the next thing it hears.
  await exports.HomeServer.getByName(computer.id).memberChanged(householdId, "u_sam");
  await computer.next("assignment");
  await report(UpdateState.INSTALLING, { state: ServerState.UPDATING, updateStep: 1 });
  await report(UpdateState.RESTARTING, { state: ServerState.UPDATING, updateStep: 2 });
  computer.disconnect();
  expect(await server()).toMatchObject({ state: ServerState.UPDATING, updateStep: 2 });

  await reconnect(computer, { version: "1.1.0", protocol: 2 });
  await report(UpdateState.UNSPECIFIED, { state: ServerState.ONLINE, version: "1.1.0" });
  expect((await server())?.protocol).toBe(2);
});

test("a failed update can be tried again", async () => {
  const { computer, update, server, report } = await household();
  await report(UpdateState.FAILED, { state: ServerState.UPDATE_FAILED });
  await update();
  await computer.next("updateRequest");
  expect((await server())?.state).toBe(ServerState.UPDATING);
  await report(UpdateState.FAILED, { state: ServerState.UPDATE_FAILED });
  computer.disconnect();
  await expect.poll(async () => (await server())?.state).toBe(ServerState.OFFLINE);
});

test("a server that doesn't answer or come back isn't updating anymore", async () => {
  const { computer, update, server, report } = await household();
  await update();
  await staysConnected(computer, 1);
  expect(await afterMinutes(1, server)).toMatchObject({ state: ServerState.ONLINE });
  await report(UpdateState.RESTARTING, { state: ServerState.UPDATING });
  computer.disconnect();
  expect(await afterMinutes(15, server)).toMatchObject({ state: ServerState.UPDATING });
  expect(await afterMinutes(17, server)).toMatchObject({ state: ServerState.OFFLINE });
});

test("a server that updates for long can still be gone for a moment", async () => {
  const { computer, server, report } = await household();
  await report(UpdateState.RESTARTING, { state: ServerState.UPDATING });
  await staysConnected(computer, 20);
  computer.disconnect();
  expect(await afterMinutes(30, server)).toMatchObject({ state: ServerState.UPDATING });
  expect(await afterMinutes(36, server)).toMatchObject({ state: ServerState.OFFLINE });
});

test("only owners can update, and only a server that's able to", async () => {
  const { owner, householdId, computer, update, server } = await household();
  const member = await admitted(owner, { householdId, computer }, "Sam Lee");
  const asMember = member.households.updateServer({ householdId });
  expect(await codeOf(asMember)).toBe(Code[Code.PermissionDenied]);
  computer.disconnect();
  await expect.poll(async () => (await server())?.state).toBe(ServerState.OFFLINE);
  expect(await codeOf(update())).toBe(Code[Code.FailedPrecondition]);
  await reconnect(computer, { canUpdate: false });
  expect(await server()).toMatchObject({ state: ServerState.ONLINE, canUpdate: false });
  expect(await codeOf(update())).toBe(Code[Code.FailedPrecondition]);
});

test("a household can't move while either computer updates", async () => {
  const { owner, householdId, report } = await household();
  const newPc = await connectedComputer();
  const pairingCode = await newPc.pairingCode();
  const move = () =>
    owner.households.moveServer({ householdId, pairingCode, serverLabel: "Attic PC" });
  await report(UpdateState.INSTALLING, { state: ServerState.UPDATING });
  expect(await codeOf(move())).toBe(Code[Code.Unavailable]);
  await report(UpdateState.UNSPECIFIED, { state: ServerState.ONLINE });

  const reported = async (state: UpdateState) => {
    newPc.send({ case: "updateReport", value: { state, latestVersion: "1.1.0" } });
    const { updateState } = await exports.HomeServer.getByName(newPc.id).info();
    expect(updateState).toBe(state);
  };
  await reported(UpdateState.INSTALLING);
  expect(await codeOf(move())).toBe(Code[Code.Unavailable]);
  await reported(UpdateState.UNSPECIFIED);
  await move();
});

test("a server that connected to an older cloud connects again to say what it can do", async () => {
  const { computer, server } = await household();
  await runInDurableObject(exports.HomeServer.getByName(computer.id), (_, state) => {
    state.storage.kv.delete("protocol");
    new HomeServer(state, env);
  });
  await expect.poll(() => computer.closed?.code).toBe(1012);
  await reconnect(computer, { protocol: 2 });
  expect(await server()).toMatchObject({ state: ServerState.ONLINE, protocol: 2 });
});

test("time zones that an older cloud kept are erased", async () => {
  const { computer, householdId } = await household();
  const kept = { id: householdId, currency: "CAD", timeZone: "America/Toronto" };
  const saved = await runInDurableObject(exports.HomeServer.getByName(computer.id), (_, state) => {
    const { kv } = state.storage;
    kv.put("household", kept);
    kv.put("movingIn", { id: "move", household: kept });
    kv.put("reservations", [kept]);
    new HomeServer(state, env);
    return [kv.get("household"), kv.get("movingIn"), kv.get("reservations")];
  });
  const erased = { id: householdId, currency: "CAD" };
  expect(saved).toEqual([erased, { id: "move", household: erased }, [erased]]);
});
