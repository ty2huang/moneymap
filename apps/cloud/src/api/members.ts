import { exports } from "cloudflare:workers";
import type { MessageInitShape } from "@bufbuild/protobuf";
import { timestampFromDate } from "@bufbuild/protobuf/wkt";
import { Code, ConnectError, type HandlerContext, type ServiceImpl } from "@connectrpc/connect";
import type { HouseholdService, JoinRequestSchema, MemberSchema } from "@moneymap/contract/cloud";
import { and, asc, eq, gt, isNotNull, isNull, lte, notExists, or } from "drizzle-orm";
import { households, invites, joinRequests, members, users } from "../db/schema";
import type { ServerInfo } from "../homeServer";
import { type Caller, callerKey, databaseKey } from "./context";
import { checkStillSignedIn, statementsOf } from "./linkedDevice";
import {
  changeAsMember,
  changeAsOwner,
  identitiesOf,
  isUuid,
  lostDevices,
  needsInvite,
  ownersIn,
  type Queries,
  serverOf,
  type Transaction,
  takeOwnTurn,
  takePersonsTurn,
  takeTurn,
} from "./membership";
import { ROLES, readRole } from "./roles";
import { checkJoining } from "./signatures";

const INVITE_LASTS_MS = 3 * 24 * 60 * 60_000;
const INVITE_KEY_LENGTH = 32;

type MemberRow = typeof members.$inferSelect;

// The people in a household, and those who left.
export async function listMembers(
  db: Queries,
  caller: Caller,
  householdId: string,
  server: ServerInfo,
  only?: { userId: string },
): Promise<MessageInitShape<typeof MemberSchema>[]> {
  const rows = await db
    .select({ user: users, member: members })
    .from(members)
    .innerJoin(users, eq(users.id, members.userId))
    .where(and(eq(members.householdId, householdId), only && eq(members.userId, only.userId)))
    .orderBy(asc(members.joinedAt));
  const ids = rows.map(({ user }) => user.id);
  const identities = await identitiesOf(db, caller, ids);
  return rows.map(({ user: { id, name, email }, member: { role, joinedAt, leftAt } }) => ({
    user: { id, name, email },
    role: ROLES[role],
    joinedAt: timestampFromDate(joinedAt),
    ...(leftAt && { leftAt: timestampFromDate(leftAt) }),
    ...(!leftAt &&
      needsInvite(server.people, id, identities.get(id)) && {
        needsInvite: true,
        lostDevices: lostDevices(server, id),
      }),
  }));
}

export async function listJoinRequests(
  db: Queries,
  householdId: string,
  { people }: Pick<ServerInfo, "people">,
): Promise<MessageInitShape<typeof JoinRequestSchema>[]> {
  const rows = await db
    .select({ user: users, request: joinRequests, role: members.role })
    .from(joinRequests)
    .innerJoin(users, eq(users.id, joinRequests.userId))
    .leftJoin(
      members,
      and(
        eq(members.householdId, joinRequests.householdId),
        eq(members.userId, joinRequests.userId),
        isNull(members.leftAt),
      ),
    )
    .where(eq(joinRequests.householdId, householdId))
    .orderBy(asc(joinRequests.askedAt));
  const listed = [];
  for (const { user, request, role } of rows) {
    const { askedAt, inviteKey, signature, identityId } = request;
    if (!inviteKey || !signature || !identityId) continue;
    // The home computer let them back in, and the cloud may never hear that from the owner's app.
    if (role && !needsInvite(people, user.id, identityId)) continue;
    listed.push({
      user: { id: user.id, name: user.name, email: user.email },
      askedAt: timestampFromDate(askedAt),
      inviteKey,
      signature,
      identity: { statements: await statementsOf(db, identityId) },
      ...(role && { currentRole: ROLES[role] }),
    });
  }
  return listed;
}

const wrongInvite = () => new ConnectError("the invite doesn't work", Code.NotFound);

// Someone else's request uses it up, even while an owner hasn't answered. This person's own keeps it from running out.
async function invitedTo(db: Queries, inviteKey: Uint8Array, userId: string) {
  const [found] = await db
    .select({ household: households, askedBy: joinRequests.userId })
    .from(invites)
    .innerJoin(households, eq(households.id, invites.householdId))
    .leftJoin(joinRequests, eq(joinRequests.inviteKey, invites.key))
    .where(
      and(
        eq(invites.key, inviteKey),
        or(gt(invites.expiresAt, new Date()), eq(joinRequests.userId, userId)),
      ),
    );
  if (!found || (found.askedBy && found.askedBy !== userId)) throw wrongInvite();
  return found.household;
}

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
  const person = and(
    eq(members.householdId, householdId),
    eq(members.userId, readUserId(userId)),
    isNull(members.leftAt),
  );
  const caller = values.get(callerKey)();
  return changeAs(db, caller, householdId, async (tx, household, server) => {
    const before = await ownersIn(tx, caller, householdId, server);
    const changed = await tx.update(members).set(change).where(person).returning();
    if (!changed.length) throw new ConnectError("no such person", Code.NotFound);
    if (change.leftAt) await endJoinRequest(tx, householdId, userId);
    // Without one, nobody could let anyone else back in.
    if (before.has(userId) && !(await ownersIn(tx, caller, householdId, server)).size) {
      throw new ConnectError("the household needs an owner", Code.FailedPrecondition);
    }
    const member = await memberIn(tx, caller, householdId, server, userId);
    // Before the transaction ends, so that nobody loses access here while the home server goes on letting them in. Last,
    // because the home server can't undo it if something here fails.
    await exports.HomeServer.getByName(household.serverId).memberChanged(householdId, userId, {
      removed: !!change.leftAt,
    });
    return member;
  });
}

async function memberIn(
  tx: Transaction,
  caller: Caller,
  householdId: string,
  server: ServerInfo,
  userId: string,
) {
  const [member] = await listMembers(tx, caller, householdId, server, { userId });
  if (!member) throw new Error("a member isn't a user");
  return member;
}

const isRequestOf = (householdId: string, userId: string) =>
  and(eq(joinRequests.householdId, householdId), eq(joinRequests.userId, userId));

// Together with the invite that it used. Undefined if there was none, or not the one with this signature.
async function endJoinRequest(
  tx: Transaction,
  householdId: string,
  userId: string,
  signature?: Uint8Array,
) {
  const isIt = signature && eq(joinRequests.signature, signature);
  const [removed] = await tx
    .delete(joinRequests)
    .where(and(isRequestOf(householdId, readUserId(userId)), isIt))
    .returning();
  if (removed?.inviteKey) await tx.delete(invites).where(eq(invites.key, removed.inviteKey));
  return removed;
}

export const memberService = {
  async checkInvite({ inviteKey }, { values }) {
    const userId = values.get(callerKey)().id;
    const household = await invitedTo(values.get(databaseKey)(), inviteKey, userId);
    return { householdId: household.id, householdName: household.name };
  },

  async askToJoin({ inviteKey, signature }, { values }) {
    const caller = values.get(callerKey)();
    const { id: userId, device } = caller;
    if (!device) throw new ConnectError("start an identity first", Code.FailedPrecondition);
    const { identityId } = device;
    return values
      .get(databaseKey)()
      .transaction(async (tx) => {
        const { id: householdId } = await invitedTo(tx, inviteKey, userId);
        const household = await takeTurn(tx, householdId);
        await takeOwnTurn(tx, caller);
        // Someone else may have used it, or an owner may have answered this person, during the wait.
        await invitedTo(tx, inviteKey, userId);
        const newest = (await statementsOf(tx, identityId)).at(-1);
        if (!newest) throw new Error("an identity without statements");
        await checkJoining(inviteKey, newest.statement, signature);
        const [member] = await tx
          .select({ userId: members.userId })
          .from(members)
          .where(
            and(
              eq(members.householdId, householdId),
              eq(members.userId, userId),
              isNull(members.leftAt),
            ),
          );
        const { people } = await serverOf(household);
        if (member && !needsInvite(people, userId, identityId)) {
          throw new ConnectError("already in this household", Code.AlreadyExists);
        }
        const request = { inviteKey, signature, identityId, askedAt: new Date() };
        await tx
          .insert(joinRequests)
          .values({ householdId, userId, ...request })
          .onConflictDoUpdate({
            target: [joinRequests.householdId, joinRequests.userId],
            set: request,
          });
        return { householdId, householdName: household.name };
      });
  },

  async cancelJoinRequest({ householdId }, { values }) {
    if (isUuid(householdId)) {
      const isOwn = isRequestOf(householdId, values.get(callerKey)().id);
      await values.get(databaseKey)().delete(joinRequests).where(isOwn);
    }
    return {};
  },

  async admitMember({ householdId, userId, role, signature }, { values }) {
    const db = values.get(databaseKey)();
    const caller = values.get(callerKey)();
    const newRole = readRole(role);
    const member = await changeAsOwner(db, caller, householdId, async (tx, household, server) => {
      await takePersonsTurn(tx, readUserId(userId));
      await checkStillSignedIn(tx, caller);
      const request = await endJoinRequest(tx, householdId, userId, signature);
      if (!request) {
        throw new ConnectError("they aren't asking to join any more", Code.NotFound);
      }
      const joined = { role: newRole, joinedAt: new Date(), leftAt: null };
      // Changes nothing for someone who's being let back in.
      await tx
        .insert(members)
        .values({ householdId, userId, ...joined })
        .onConflictDoUpdate({
          target: [members.householdId, members.userId],
          set: joined,
          setWhere: isNotNull(members.leftAt),
        });
      const admitted = await memberIn(tx, caller, householdId, server, userId);
      // Otherwise the home server would go on hearing that they were removed, if they were.
      await exports.HomeServer.getByName(household.serverId).memberChanged(householdId, userId);
      return admitted;
    });
    return { member };
  },

  async declineJoinRequest({ householdId, userId }, { values }) {
    const db = values.get(databaseKey)();
    await changeAsOwner(db, values.get(callerKey)(), householdId, (tx) =>
      endJoinRequest(tx, householdId, userId),
    );
    return {};
  },

  async createInvite({ householdId, key }, { values }) {
    if (key.length !== INVITE_KEY_LENGTH) {
      throw new ConnectError("not an invite's key", Code.InvalidArgument);
    }
    const db = values.get(databaseKey)();
    const now = Date.now();
    const expiresAt = new Date(now + INVITE_LASTS_MS);
    await changeAsOwner(db, values.get(callerKey)(), householdId, async (tx) => {
      const itsRequest = tx
        .select()
        .from(joinRequests)
        .where(eq(joinRequests.inviteKey, invites.key));
      await tx
        .delete(invites)
        .where(
          and(
            eq(invites.householdId, householdId),
            lte(invites.expiresAt, new Date(now)),
            notExists(itsRequest),
          ),
        );
      const added = await tx
        .insert(invites)
        .values({ key, householdId, expiresAt })
        .onConflictDoNothing()
        .returning({ key: invites.key });
      if (!added.length) throw new ConnectError("the key was used before", Code.AlreadyExists);
    });
    return { expiresAt: timestampFromDate(expiresAt) };
  },

  async setMemberRole({ householdId, userId, role }, context) {
    const change = { role: readRole(role) };
    const member = await changeMember(context, householdId, userId, {
      changeAs: changeAsOwner,
      change,
    });
    return { member };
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
