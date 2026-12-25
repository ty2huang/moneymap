import { env, exports } from "cloudflare:workers";
import { Role } from "@moneymap/contract/cloud";
import { sql } from "drizzle-orm";
import { expect, test, vi } from "vitest";
import { openDatabase } from "../src/db";
import { joinRequests } from "../src/db/schema";
import { HomeServer } from "../src/homeServer";
import {
  type Api,
  admitted,
  codeOf,
  NOTHING,
  newHousehold,
  pairedHousehold,
  person,
  savedAbout,
} from "./helpers";

async function householdOfTwo(role = Role.EDITOR) {
  const jordan = await person("Jordan Lee");
  const { householdId, computer } = await pairedHousehold(jordan);
  const { member: sam, inviteCode } = await admitted(jordan, householdId, "Sam Lee", role);
  return { jordan, sam, householdId, computer, inviteCode };
}

test("someone with the invite code joins once an owner admits them", async () => {
  const jordan = await person("Jordan Lee");
  const sam = await person("Sam Lee");
  const { householdId } = await pairedHousehold(jordan);
  expect((await jordan.households.getHousehold({ householdId })).inviteCode).toBe("");
  const { inviteCode } = await jordan.households.regenerateInviteCode({ householdId });
  expect(inviteCode).toMatch(/^[A-Z2-9]{8}$/);

  const typed = `${inviteCode.slice(0, 4).toLowerCase()} ${inviteCode.slice(4)}`;
  expect(await sam.households.checkInviteCode({ inviteCode: typed })).toMatchObject({
    householdName: "The Lee Household",
  });
  expect(await sam.households.askToJoin({ inviteCode })).toMatchObject({ householdId });
  await sam.households.askToJoin({ inviteCode });
  expect(await sam.users.getMe({})).toMatchObject({
    households: [],
    waitingFor: [{ id: householdId, name: "The Lee Household" }],
  });
  expect(await codeOf(sam.accessTokens.createAccessToken({ householdId }))).toBe("NotFound");

  expect(await jordan.households.getHousehold({ householdId })).toMatchObject({
    joinRequests: [{ user: { id: sam.id, name: "Sam Lee" } }],
    inviteCode,
    suggestedRole: Role.VIEWER,
  });
  const admit = { householdId, userId: sam.id, role: Role.EDITOR };
  expect((await jordan.households.admitMember(admit)).member).toMatchObject({
    user: { name: "Sam Lee" },
    role: Role.EDITOR,
  });
  expect(await codeOf(jordan.households.admitMember(admit))).toBe("NotFound");
  expect(await sam.users.getMe({})).toMatchObject({
    households: [{ id: householdId, myRole: Role.EDITOR }],
    waitingFor: [],
  });
  await sam.accessTokens.createAccessToken({ householdId });
  expect(await codeOf(sam.households.askToJoin({ inviteCode }))).toBe("AlreadyExists");

  const seenBySam = await sam.households.getHousehold({ householdId });
  expect(seenBySam.members).toHaveLength(2);
  expect(seenBySam.inviteCode).toBe("");
});

test("a request to join can be taken back or declined", async () => {
  const jordan = await person("Jordan Lee");
  const sam = await person("Sam Lee");
  const { householdId } = await pairedHousehold(jordan);
  const { inviteCode } = await jordan.households.regenerateInviteCode({ householdId });
  const requests = async () =>
    (await jordan.households.getHousehold({ householdId })).joinRequests.length;

  await sam.households.askToJoin({ inviteCode });
  expect(await requests()).toBe(1);
  await sam.households.cancelJoinRequest({ householdId });
  expect(await requests()).toBe(0);
  await sam.households.askToJoin({ inviteCode });
  await jordan.households.declineJoinRequest({ householdId, userId: sam.id });
  expect((await sam.users.getMe({})).waitingFor).toEqual([]);
});

test("a new invite code replaces the old one, and guesses are limited", async () => {
  const jordan = await person("Jordan Lee");
  const sam = await person("Sam Lee");
  const { householdId } = await pairedHousehold(jordan);
  const { inviteCode } = await jordan.households.regenerateInviteCode({ householdId });
  await jordan.households.regenerateInviteCode({ householdId });
  const answers = [];
  // Counting starts again at each full minute, so the tries can be split over two of them. This is one more than both allow.
  for (let i = 0; i < 2 * 10 + 1; i++)
    answers.push(await codeOf(sam.households.checkInviteCode({ inviteCode })));
  expect(answers.at(0)).toBe("NotFound");
  expect(answers).toContain("ResourceExhausted");
});

test("only owners can manage a household", async () => {
  const { jordan, sam, householdId } = await householdOfTwo();
  const stranger = await person("Alex Stranger");
  const attempts = ({ households }: Api) => [
    households.regenerateInviteCode({ householdId }),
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
  expect(change?.userId).toBe(sam.id);
  expect(Number(change?.changedAt?.seconds) * 1000).toBeGreaterThan(before - 2000);
  expect((await sam.users.getMe({})).households).toMatchObject([{ myRole: Role.VIEWER }]);

  await jordan.households.removeMember({ householdId, userId: sam.id });
  expect((await computer.next("assignment")).memberChanges).toHaveLength(1);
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

test("a leftover request can’t change the role of someone who’s in", async () => {
  const { jordan, sam, householdId } = await householdOfTwo(Role.OWNER);
  await jordan.households.leaveHousehold({ householdId });
  await openDatabase(env).insert(joinRequests).values({ householdId, userId: sam.id });
  const admit = { householdId, userId: sam.id, role: Role.VIEWER };
  expect(await codeOf(sam.households.admitMember(admit))).toBe("AlreadyExists");
  expect((await sam.users.getMe({})).households).toMatchObject([{ myRole: Role.OWNER }]);
});

test("someone who left can come back", async () => {
  const { jordan, sam, householdId, inviteCode } = await householdOfTwo();
  await sam.households.leaveHousehold({ householdId });
  await sam.households.askToJoin({ inviteCode });
  await jordan.households.admitMember({ householdId, userId: sam.id, role: Role.VIEWER });
  const { members } = await jordan.households.getHousehold({ householdId });
  expect(members).toHaveLength(2);
  expect(members.every(({ leftAt }) => !leftAt)).toBe(true);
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
  const { jordan, sam, householdId, inviteCode } = await householdOfTwo(Role.OWNER);
  const alex = await person("Alex Lee");
  await alex.households.askToJoin({ inviteCode });
  const [admitted] = await Promise.all([
    codeOf(jordan.households.admitMember({ householdId, userId: alex.id, role: Role.OWNER })),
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
