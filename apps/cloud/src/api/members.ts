import { exports } from "cloudflare:workers";
import type { MessageInitShape } from "@bufbuild/protobuf";
import { timestampFromDate } from "@bufbuild/protobuf/wkt";
import { Code, ConnectError, type HandlerContext, type ServiceImpl } from "@connectrpc/connect";
import type { HouseholdService, MemberSchema } from "@moneymap/contract/cloud";
import { and, asc, eq, isNotNull, isNull } from "drizzle-orm";
import { newCode, readCode } from "../codes";
import type { Database } from "../db";
import { households, joinRequests, members, users } from "../db/schema";
import { callerKey, databaseKey, envKey } from "./context";
import { changeAsMember, changeAsOwner, isUuid, type Queries, takeTurn } from "./membership";
import { ROLES, readRole } from "./roles";

const INVITE_CODE_LENGTH = 8;

type MemberRow = typeof members.$inferSelect;
type UserRow = typeof users.$inferSelect;

export function memberMessage(
  { id, name, email }: UserRow,
  { role, joinedAt, leftAt }: MemberRow,
): MessageInitShape<typeof MemberSchema> {
  return {
    user: { id, name, email },
    role: ROLES[role],
    joinedAt: timestampFromDate(joinedAt),
    ...(leftAt && { leftAt: timestampFromDate(leftAt) }),
  };
}

// The people in a household, and those who left.
export async function listMembers(db: Queries, householdId: string) {
  const everyone = await db
    .select({ user: users, member: members })
    .from(members)
    .innerJoin(users, eq(users.id, members.userId))
    .where(eq(members.householdId, householdId))
    .orderBy(asc(members.joinedAt));
  return everyone.map(({ user, member }) => memberMessage(user, member));
}

export async function listJoinRequests(db: Queries, householdId: string) {
  const everyone = await db
    .select({ user: users, askedAt: joinRequests.askedAt })
    .from(joinRequests)
    .innerJoin(users, eq(users.id, joinRequests.userId))
    .where(eq(joinRequests.householdId, householdId))
    .orderBy(asc(joinRequests.askedAt));
  return everyone.map(({ user: { id, name, email }, askedAt }) => ({
    user: { id, name, email },
    askedAt: timestampFromDate(askedAt),
  }));
}

async function invitedTo({ values }: HandlerContext, typed: string) {
  const { success } = await values
    .get(envKey)()
    .INVITE_TRIES.limit({ key: values.get(callerKey)().id });
  if (!success) throw new ConnectError("too many tries", Code.ResourceExhausted);
  const code = readCode(typed, INVITE_CODE_LENGTH);
  const [household] = code
    ? await values
        .get(databaseKey)()
        .select()
        .from(households)
        .where(eq(households.inviteCode, code))
    : [];
  if (!household) throw wrongInvite();
  return household;
}

const wrongInvite = () => new ConnectError("no household has this invite code", Code.NotFound);

function readUserId(userId: string): string {
  // Anything else would make the database fail instead of finding nothing.
  if (!isUuid(userId)) throw new ConnectError("no such person", Code.NotFound);
  return userId;
}

// Changes one person's membership, and has the home server forget what they were allowed before.
async function changeMember(
  { values }: HandlerContext,
  householdId: string,
  userId: string,
  { changeAs, change }: { changeAs: typeof changeAsOwner; change: Partial<MemberRow> },
) {
  const db = values.get(databaseKey)();
  const callerId = values.get(callerKey)().id;
  const person = and(
    eq(members.householdId, householdId),
    eq(members.userId, readUserId(userId)),
    isNull(members.leftAt),
  );
  return changeAs(db, callerId, householdId, async (tx, household) => {
    const [changed] = await tx.update(members).set(change).where(person).returning();
    if (!changed) throw new ConnectError("no such person", Code.NotFound);
    const [owner] = await tx
      .select({ userId: members.userId })
      .from(members)
      .where(
        and(
          eq(members.householdId, householdId),
          eq(members.role, "owner"),
          isNull(members.leftAt),
        ),
      )
      .limit(1);
    if (!owner) throw new ConnectError("the household needs an owner", Code.FailedPrecondition);
    // Before the transaction ends, so that nobody loses access here while the home server goes on letting them in.
    await exports.HomeServer.getByName(household.serverId).memberChanged(householdId, userId);
    return changed;
  });
}

async function removeJoinRequest(
  db: Pick<Database, "delete">,
  householdId: string,
  userId: string,
) {
  const [removed] = await db
    .delete(joinRequests)
    .where(and(eq(joinRequests.householdId, householdId), eq(joinRequests.userId, userId)))
    .returning();
  return removed;
}

export const memberService = {
  async checkInviteCode({ inviteCode }, context) {
    return { householdName: (await invitedTo(context, inviteCode)).name };
  },

  async askToJoin({ inviteCode }, context) {
    const { id, name, inviteCode: usedCode } = await invitedTo(context, inviteCode);
    const db = context.values.get(databaseKey)();
    const userId = context.values.get(callerKey)().id;
    await db.transaction(async (tx) => {
      if ((await takeTurn(tx, id)).inviteCode !== usedCode) throw wrongInvite();
      const [member] = await tx
        .select({ userId: members.userId })
        .from(members)
        .where(
          and(eq(members.householdId, id), eq(members.userId, userId), isNull(members.leftAt)),
        );
      if (member) throw new ConnectError("already in this household", Code.AlreadyExists);
      await tx.insert(joinRequests).values({ householdId: id, userId }).onConflictDoNothing();
    });
    return { householdId: id, householdName: name };
  },

  async cancelJoinRequest({ householdId }, { values }) {
    if (isUuid(householdId)) {
      await removeJoinRequest(values.get(databaseKey)(), householdId, values.get(callerKey)().id);
    }
    return {};
  },

  async admitMember({ householdId, userId, role }, { values }) {
    const newRole = readRole(role);
    const db = values.get(databaseKey)();
    const callerId = values.get(callerKey)().id;
    const member = await changeAsOwner(db, callerId, householdId, async (tx) => {
      if (!(await removeJoinRequest(tx, householdId, readUserId(userId)))) {
        throw new ConnectError("they aren't asking to join any more", Code.NotFound);
      }
      const joined = { role: newRole, joinedAt: new Date(), leftAt: null };
      const [row] = await tx
        .insert(members)
        .values({ householdId, userId, ...joined })
        .onConflictDoUpdate({
          target: [members.householdId, members.userId],
          set: joined,
          setWhere: isNotNull(members.leftAt),
        })
        .returning();
      if (!row) throw new ConnectError("already in this household", Code.AlreadyExists);
      return row;
    });
    return { member: await withUser(db, member) };
  },

  async declineJoinRequest({ householdId, userId }, { values }) {
    const db = values.get(databaseKey)();
    await changeAsOwner(db, values.get(callerKey)().id, householdId, (tx) =>
      removeJoinRequest(tx, householdId, readUserId(userId)),
    );
    return {};
  },

  async regenerateInviteCode({ householdId }, { values }) {
    const db = values.get(databaseKey)();
    const inviteCode = newCode(INVITE_CODE_LENGTH);
    await changeAsOwner(db, values.get(callerKey)().id, householdId, (tx) =>
      tx.update(households).set({ inviteCode }).where(eq(households.id, householdId)),
    );
    return { inviteCode };
  },

  async setMemberRole({ householdId, userId, role }, context) {
    const change = { role: readRole(role) };
    const member = await changeMember(context, householdId, userId, {
      changeAs: changeAsOwner,
      change,
    });
    return { member: await withUser(context.values.get(databaseKey)(), member) };
  },

  async removeMember({ householdId, userId }, context) {
    const change = { leftAt: new Date() };
    await changeMember(context, householdId, userId, { changeAs: changeAsOwner, change });
    return {};
  },

  async leaveHousehold({ householdId }, context) {
    const { id } = context.values.get(callerKey)();
    const change = { leftAt: new Date() };
    await changeMember(context, householdId, id, { changeAs: changeAsMember, change });
    return {};
  },
} satisfies Partial<ServiceImpl<typeof HouseholdService>>;

async function withUser(db: Database, member: MemberRow) {
  const [user] = await db.select().from(users).where(eq(users.id, member.userId));
  if (!user) throw new Error("a member isn't a user");
  return memberMessage(user, member);
}
