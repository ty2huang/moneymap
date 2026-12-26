import { env, exports } from "cloudflare:workers";
import { inviteKeyOf, signJoining } from "@moneymap/client/identity/invite";
import { Role } from "@moneymap/contract/cloud";
import { sql } from "drizzle-orm";
import { expect, test, vi } from "vitest";
import { openDatabase } from "../src/db";
import { HomeServer } from "../src/homeServer";
import {
  type Api,
  admit,
  admitted,
  askToJoin,
  codeOf,
  identityOf,
  invite,
  NOTHING,
  newHousehold,
  pairedHousehold,
  person,
  query,
  savedAbout,
} from "./helpers";

async function householdOfTwo(role = Role.EDITOR) {
  const jordan = await person("Jordan Lee");
  const { householdId, computer } = await pairedHousehold(jordan);
  const sam = await admitted(jordan, { householdId, computer }, "Sam Lee", role);
  return { jordan, sam, householdId, computer };
}

test("someone with an invite joins once an owner admits them", async () => {
  const jordan = await person("Jordan Lee");
  const sam = await person("Sam Lee");
  const { householdId } = await pairedHousehold(jordan);
  const secret = await invite(jordan, householdId);
  const inviteKey = inviteKeyOf(secret);

  expect(await sam.households.checkInvite({ inviteKey })).toMatchObject({
    householdId,
    householdName: "The Lee Household",
  });
  expect(await askToJoin(sam, secret)).toMatchObject({ householdId });
  await askToJoin(sam, secret);
  expect(await sam.users.getMe({})).toMatchObject({
    households: [],
    waitingFor: [{ id: householdId, name: "The Lee Household" }],
  });
  expect(await codeOf(sam.accessTokens.createAccessToken({ householdId }))).toBe("NotFound");

  expect(await jordan.households.getHousehold({ householdId })).toMatchObject({
    joinRequests: [
      {
        user: { id: sam.id, name: "Sam Lee" },
        inviteKey,
        signature: signJoining(secret, await identityOf(sam)),
        identity: (await identityOf(sam)).message,
        currentRole: Role.UNSPECIFIED,
      },
    ],
    suggestedRole: Role.VIEWER,
  });
  const editor = { householdId, userId: sam.id, role: Role.EDITOR };
  expect((await admit(jordan, editor)).member).toMatchObject({
    user: { name: "Sam Lee" },
    role: Role.EDITOR,
  });
  expect(await codeOf(admit(jordan, editor))).toBe("NotFound");
  expect(await sam.users.getMe({})).toMatchObject({
    households: [{ id: householdId, myRole: Role.EDITOR }],
    waitingFor: [],
  });
  const { identity } = await sam.accessTokens.createAccessToken({ householdId });
  expect(identity).toEqual((await identityOf(sam)).message);
  expect(await codeOf(askToJoin(sam, await invite(jordan, householdId)))).toBe("AlreadyExists");

  const seenBySam = await sam.households.getHousehold({ householdId });
  expect(seenBySam.members).toHaveLength(2);
  expect(seenBySam.joinRequests).toEqual([]);
});

test("an invite is for one person, until they take their request back", async () => {
  const jordan = await person("Jordan Lee");
  const sam = await person("Sam Lee");
  const alex = await person("Alex Lee");
  const { householdId } = await pairedHousehold(jordan);
  const secret = await invite(jordan, householdId);
  const inviteKey = inviteKeyOf(secret);

  await askToJoin(sam, secret);
  expect(await codeOf(alex.households.checkInvite({ inviteKey }))).toBe("NotFound");
  expect(await codeOf(askToJoin(alex, secret))).toBe("NotFound");
  await sam.households.cancelJoinRequest({ householdId });
  await askToJoin(alex, secret);
  await jordan.households.declineJoinRequest({ householdId, userId: alex.id });
  expect((await alex.users.getMe({})).waitingFor).toEqual([]);
  expect(await codeOf(askToJoin(alex, secret))).toBe("NotFound");
  expect((await jordan.households.getHousehold({ householdId })).joinRequests).toEqual([]);
});

test("an invite stops working after three days, but not for someone who asked before", async () => {
  const jordan = await person("Jordan Lee");
  const [sam, alex] = [await person("Sam Lee"), await person("Alex Lee")];
  const { householdId } = await pairedHousehold(jordan);
  const [used, unused] = [await invite(jordan, householdId), await invite(jordan, householdId)];
  await askToJoin(sam, used);
  await query("UPDATE invites SET expires_at = now() WHERE household_id = $1", [householdId]);
  expect(await codeOf(askToJoin(alex, unused))).toBe("NotFound");
  await sam.households.checkInvite({ inviteKey: inviteKeyOf(used) });
  expect(await codeOf(alex.households.checkInvite({ inviteKey: inviteKeyOf(used) }))).toBe(
    "NotFound",
  );
  // Which also deletes old ones.
  await invite(jordan, householdId);
  await admit(jordan, { householdId, userId: sam.id, role: Role.VIEWER });
  expect((await sam.users.getMe({})).households).toHaveLength(1);
});

test("an owner only admits someone with the request that the household's computer accepted", async () => {
  const jordan = await person("Jordan Lee");
  const sam = await person("Sam Lee");
  const { householdId } = await pairedHousehold(jordan);
  await askToJoin(sam, await invite(jordan, householdId));
  const [accepted] = (await jordan.households.getHousehold({ householdId })).joinRequests;
  await askToJoin(sam, await invite(jordan, householdId));
  const admitting = jordan.households.admitMember({
    householdId,
    userId: sam.id,
    role: Role.EDITOR,
    signature: accepted?.signature ?? new Uint8Array(),
  });
  expect(await codeOf(admitting)).toBe("NotFound");
  expect((await jordan.households.getHousehold({ householdId })).joinRequests).toHaveLength(1);
});

test("an invite has to be used with the person's own identity", async () => {
  const jordan = await person("Jordan Lee");
  const sam = await person("Sam Lee");
  const { householdId } = await pairedHousehold(jordan);
  const secret = await invite(jordan, householdId);
  const signature = signJoining(secret, await identityOf(jordan));
  const ask = sam.households.askToJoin({ inviteKey: inviteKeyOf(secret), signature });
  expect(await codeOf(ask)).toBe("InvalidArgument");
  expect(
    await codeOf(jordan.households.createInvite({ householdId, key: new Uint8Array(5) })),
  ).toBe("InvalidArgument");
});

test("only owners can manage a household", async () => {
  const { jordan, sam, householdId } = await householdOfTwo();
  const stranger = await person("Alex Stranger");
  const attempts = ({ households }: Api) => [
    households.createInvite({ householdId, key: new Uint8Array(32) }),
    households.updateHousehold({ householdId, name: "Mine" }),
    households.deleteHousehold({ householdId, confirmName: "The Lee Household" }),
    households.admitMember({ householdId, userId: stranger.id, role: Role.OWNER }),
    households.declineJoinRequest({ householdId, userId: stranger.id }),
    households.setMemberRole({ householdId, userId: sam.id, role: Role.OWNER }),
    households.removeMember({ householdId, userId: jordan.id }),
  ];
  const answers = (api: Api) => Promise.all(attempts(api).map(codeOf));
  expect(new Set(await answers(sam))).toEqual(new Set(["PermissionDenied"]));
  expect(new Set(await answers(stranger))).toEqual(new Set(["NotFound"]));
  expect(await codeOf(stranger.households.leaveHousehold({ householdId }))).toBe("NotFound");
});

test("the home server hears at once when someone's role changes or they're removed", async () => {
  const { jordan, sam, householdId, computer } = await householdOfTwo();
  const before = Date.now();
  await jordan.households.setMemberRole({ householdId, userId: sam.id, role: Role.VIEWER });
  const [change] = (await computer.next("assignment")).memberChanges;
  expect(change).toMatchObject({ userId: sam.id, removed: false });
  expect(Number(change?.changedAt?.seconds) * 1000).toBeGreaterThan(before - 2000);
  expect((await sam.users.getMe({})).households).toMatchObject([{ myRole: Role.VIEWER }]);

  await jordan.households.removeMember({ householdId, userId: sam.id });
  expect((await computer.next("assignment")).memberChanges).toMatchObject([
    { userId: sam.id, removed: true },
  ]);
  expect(await codeOf(sam.accessTokens.createAccessToken({ householdId }))).toBe("NotFound");
  const { members } = await jordan.households.getHousehold({ householdId });
  expect(members.find(({ user }) => user?.id === sam.id)?.leftAt).toBeDefined();
  expect(await codeOf(jordan.households.removeMember({ householdId, userId: sam.id }))).toBe(
    "NotFound",
  );
});

test("someone isn’t removed until the home server knows", async () => {
  const { jordan, sam, householdId, computer } = await householdOfTwo();
  const remove = () => jordan.households.removeMember({ householdId, userId: sam.id });
  const notice = vi.spyOn(HomeServer.prototype, "memberChanged").mockImplementationOnce(() => {
    throw new Error("try later");
  });
  expect(await codeOf(remove())).toBe("Internal");
  notice.mockRestore();
  expect((await sam.users.getMe({})).households).toHaveLength(1);

  await remove();
  expect((await computer.next("assignment")).memberChanges).toMatchObject([{ userId: sam.id }]);
  expect((await sam.users.getMe({})).households).toEqual([]);
});

test("someone who left can come back", async () => {
  const { jordan, sam, householdId, computer } = await householdOfTwo();
  await sam.households.leaveHousehold({ householdId });
  await computer.next("assignment");
  await askToJoin(sam, await invite(jordan, householdId));
  await admit(jordan, { householdId, userId: sam.id, role: Role.VIEWER });
  const { members } = await jordan.households.getHousehold({ householdId });
  expect(members).toHaveLength(2);
  expect(members.every(({ leftAt }) => !leftAt)).toBe(true);
  expect((await computer.next("assignment")).memberChanges).toMatchObject([
    { userId: sam.id, removed: false },
  ]);
});

test("a household always keeps an owner, even if two leave at once", async () => {
  const { jordan, sam, householdId } = await householdOfTwo(Role.OWNER);
  const both = await Promise.all([
    codeOf(jordan.households.leaveHousehold({ householdId })),
    codeOf(sam.households.leaveHousehold({ householdId })),
  ]);
  expect(both.sort()).toEqual(["FailedPrecondition", "worked"]);

  const remaining = (await jordan.users.getMe({})).households.length ? jordan : sam;
  expect(
    await codeOf(
      remaining.households.setMemberRole({
        householdId,
        userId: remaining.id,
        role: Role.EDITOR,
      }),
    ),
  ).toBe("FailedPrecondition");
});

test("an owner renames the household and its computer", async () => {
  const jordan = await person("Jordan Lee");
  const { householdId } = await pairedHousehold(jordan);
  await jordan.households.updateHousehold({
    householdId,
    name: " Lee & Co ",
    serverLabel: "Attic",
  });
  await jordan.households.updateHousehold({ householdId, suggestedRole: Role.EDITOR });
  expect(await jordan.households.getHousehold({ householdId })).toMatchObject({
    household: { name: "Lee & Co", server: { label: "Attic" } },
    suggestedRole: Role.EDITOR,
  });
  for (const bad of [{}, { name: "" }, { serverLabel: " " }, { suggestedRole: Role.OWNER }]) {
    expect(await codeOf(jordan.households.updateHousehold({ householdId, ...bad }))).toBe(
      "InvalidArgument",
    );
  }
});

test("a deleted household's computer can be paired again", async () => {
  const jordan = await person("Jordan Lee");
  const { householdId, computer } = await pairedHousehold(jordan);
  const remove = (confirmName: string) =>
    jordan.households.deleteHousehold({ householdId, confirmName });
  expect(await codeOf(remove("the lee"))).toBe("InvalidArgument");
  await remove("The Lee Household");
  expect((await computer.next("assignment")).household).toBeUndefined();
  expect((await jordan.users.getMe({})).households).toEqual([]);
  expect((await exports.HomeServer.getByName(computer.id).info()).isPaired).toBe(false);
  await jordan.households.createHousehold(newHousehold(await computer.pairingCode()));
});

test("an owner who was just removed can’t let anyone in", async () => {
  const { jordan, sam, householdId } = await householdOfTwo(Role.OWNER);
  const alex = await person("Alex Lee");
  await askToJoin(alex, await invite(jordan, householdId));
  const [request] = (await jordan.households.getHousehold({ householdId })).joinRequests;
  const { signature = new Uint8Array() } = request ?? {};
  const alexJoins = { householdId, userId: alex.id, role: Role.OWNER, signature };
  const [admitted] = await Promise.all([
    codeOf(jordan.households.admitMember(alexJoins)),
    sam.households.removeMember({ householdId, userId: jordan.id }),
  ]);
  if (admitted !== "worked") return expect(admitted).toBe("NotFound");
  // Transactions get their numbers in the order that they change something.
  const changes = await openDatabase(env).execute<{ user_id: string }>(
    sql`select user_id from members where household_id = ${householdId} order by xmin::text::bigint`,
  );
  expect(changes.map((row) => row.user_id)).toEqual([sam.id, alex.id, jordan.id]);
});

test.each(["before", "after"])(
  "deleting a household erases its computer, which disconnects %s that",
  async (when) => {
    const jordan = await person("Jordan Lee");
    const { householdId, computer } = await pairedHousehold(jordan);
    const disconnect = async () => {
      computer.disconnect();
      await expect
        .poll(async () => (await exports.HomeServer.getByName(computer.id).info()).isOnline)
        .toBe(false);
    };
    if (when === "before") await disconnect();
    expect((await savedAbout(computer)).keys).toContain("computerName");
    await jordan.households.deleteHousehold({ householdId, confirmName: "The Lee Household" });
    if (when === "after") {
      expect((await savedAbout(computer)).keys).toContain("computerName");
      await disconnect();
    }
    await expect.poll(() => savedAbout(computer)).toEqual(NOTHING);

    await computer.connect();
    expect((await computer.next("assignment")).household).toBeUndefined();
    await jordan.households.createHousehold(newHousehold(await computer.pairingCode()));
  },
);

test("a computer that disconnects keeps its household", async () => {
  const jordan = await person("Jordan Lee");
  const { householdId, computer } = await pairedHousehold(jordan);
  computer.disconnect();
  const server = exports.HomeServer.getByName(computer.id);
  await expect.poll(async () => (await server.info()).isOnline).toBe(false);
  expect(await server.info()).toMatchObject({ isPaired: true, computerName: "Den PC" });
  await computer.connect();
  expect((await computer.next("assignment")).household).toMatchObject({ id: householdId });
});
