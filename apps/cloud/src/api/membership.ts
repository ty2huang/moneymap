import { exports } from "cloudflare:workers";
import { Code, ConnectError } from "@connectrpc/connect";
import { and, eq, gt, inArray, isNull, ne } from "drizzle-orm";
import type { Database } from "../db";
import { devices, households, members, users } from "../db/schema";
import type { KnownPeople, ServerInfo } from "../homeServer";
import type { Caller } from "./context";
import { checkStillSignedIn, newestIdentities, newestIdentity, type Session } from "./linkedDevice";
import type { MemberRole } from "./roles";

// A database, or a transaction in it.
export type Queries = Pick<Database, "select">;

export const isUuid = (id: string) => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id);

const noHousehold = () => new ConnectError("no such household", Code.NotFound);

export async function membership(
  db: Queries,
  userId: string,
  householdId: string,
  { waitForChange = false } = {},
) {
  // Anything else would make the database fail instead of finding nothing.
  if (!isUuid(householdId)) throw noHousehold();
  const query = db
    .select({ household: households, role: members.role })
    .from(members)
    .innerJoin(households, eq(households.id, members.householdId))
    .where(
      and(eq(members.householdId, householdId), eq(members.userId, userId), isNull(members.leftAt)),
    );
  const [found] = await (waitForChange ? query.for("share", { of: members }) : query);
  if (!found) throw noHousehold();
  return found;
}

type Household = typeof households.$inferSelect;
export const serverOf = ({ serverId }: Household): Promise<ServerInfo> =>
  exports.HomeServer.getByName(serverId).info();

export type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
type Change<T> = (tx: Transaction, household: Household, server: ServerInfo) => Promise<T>;
// Throws if the caller may not.
type Check = (tx: Transaction, caller: Caller, household: Household, server: ServerInfo) => unknown;

// Whether the household's computer would refuse the devices of this identity, or of someone without one.
export const needsInvite = (
  known: KnownPeople | undefined,
  userId: string,
  identityId: Uint8Array | null | undefined,
) => known !== undefined && (!identityId || known.get(userId) !== identityId.toHex());

// Of someone who needs an invite, whether they have access with another identity.
export const lostDevices = (
  { people, replacedPeople }: Pick<ServerInfo, "people" | "replacedPeople">,
  userId: string,
) => !!people?.has(userId) || replacedPeople.has(userId);

// The identities that people get into households with, by their ids: the caller's own, and everyone else's newest.
export async function identitiesOf(db: Queries, { id, device }: Caller, userIds: string[]) {
  const identities = await newestIdentities(db, userIds);
  if (device) identities.set(id, device.identityId);
  return identities;
}

// Signing in to someone's Google account isn't enough to use their households, or to manage them.
export function letInOnly(caller: Caller, { people }: Pick<ServerInfo, "people">) {
  if (needsInvite(people, caller.id, caller.device?.identityId)) {
    throw new ConnectError("an owner has to let you back in", Code.PermissionDenied);
  }
}

export async function otherOwners(db: Queries, householdId: string, userId: string) {
  const owners = await db
    .select({ name: users.name })
    .from(members)
    .innerJoin(users, eq(users.id, members.userId))
    .where(
      and(
        eq(members.householdId, householdId),
        eq(members.role, "owner"),
        isNull(members.leftAt),
        ne(members.userId, userId),
      ),
    );
  return owners.map(({ name }) => name);
}

const listOwners = async (db: Queries, householdId: string) =>
  (
    await db
      .select({ userId: members.userId })
      .from(members)
      .where(
        and(
          eq(members.householdId, householdId),
          eq(members.role, "owner"),
          isNull(members.leftAt),
        ),
      )
  ).map(({ userId }) => userId);

// The owners that the household's computer lets in, by their ids.
export async function ownersIn(
  db: Queries,
  caller: Caller,
  householdId: string,
  { people }: Pick<ServerInfo, "people">,
) {
  const ids = await listOwners(db, householdId);
  const identities = await identitiesOf(db, caller, ids);
  return new Set(ids.filter((id) => !needsInvite(people, id, identities.get(id))));
}

const STRANDED_AFTER_MS = 3 * 24 * 60 * 60_000;
const isLongAgo = (at: number) => Date.now() - at >= STRANDED_AFTER_MS;

// Whether nothing is left that could let this owner back in. Someone else who signed in to an owner's Google account can
// have the newest identity too. So it's never so while the household's computer lets in a device that's still used.
export async function isStranded(
  db: Queries,
  caller: Caller,
  householdId: string,
  server: ServerInfo,
) {
  if (server.isOnline || !isLongAgo(server.lastSeenAt) || !caller.device) return false;
  const newest = await newestIdentity(db, caller.id);
  if (newest?.id.toHex() !== caller.device.identityId.toHex()) return false;
  if (!isLongAgo(newest.newestSince.getTime())) return false;
  if ((await ownersIn(db, caller, householdId, server)).size) return false;
  const known = (await listOwners(db, householdId)).flatMap((id) => server.people?.get(id) ?? []);
  const stillUsed = await db
    .select({ name: devices.name })
    .from(devices)
    .where(
      and(
        inArray(
          devices.identityId,
          known.map((id) => Uint8Array.fromHex(id)),
        ),
        isNull(devices.removedAt),
        gt(devices.lastUsedAt, new Date(Date.now() - STRANDED_AFTER_MS)),
      ),
    )
    .limit(1);
  return !stillUsed.length;
}

// Changes to a household and its people take turns, which last until the transaction ends. Read what a change depends on
// after this and in another query, or it would be from before the wait.
export async function takeTurn(tx: Transaction, householdId: string) {
  if (!isUuid(householdId)) throw noHousehold();
  const [household] = await tx
    .select()
    .from(households)
    .where(eq(households.id, householdId))
    .for("update");
  if (!household) throw noHousehold();
  return household;
}

// Changes to one person's identities take turns, which last until the transaction ends. A change to a household that needs
// this too calls takeTurn first and changes members after, because the others change them.
export async function takePersonsTurn(tx: Transaction, userId: string) {
  await tx
    .select({ id: users.id })
    .from(users)
    .where(eq(users.id, userId))
    // Unlike "update", it doesn't wait for changes that refer to the person while they have another turn that this needs.
    .for("no key update");
}

export async function takeOwnTurn(tx: Transaction, caller: Session) {
  await takePersonsTurn(tx, caller.id);
  await checkStillSignedIn(tx, caller);
}

// Everything that read looks up is from the same moment.
export const atOneMoment = <T>(db: Database, read: (tx: Transaction) => Promise<T>): Promise<T> =>
  db.transaction(read, { isolationLevel: "repeatable read", accessMode: "read only" });

const changeAs =
  (
    allowed: readonly MemberRole[],
    check: Check = (_, caller, __, server) => letInOnly(caller, server),
  ) =>
  <T>(db: Database, caller: Caller, householdId: string, change: Change<T>): Promise<T> =>
    db.transaction(async (tx) => {
      const household = await takeTurn(tx, householdId);
      await checkStillSignedIn(tx, caller);
      const { role } = await membership(tx, caller.id, householdId);
      if (!allowed.includes(role)) {
        throw new ConnectError("only for owners", Code.PermissionDenied);
      }
      const server = await serverOf(household);
      await check(tx, caller, household, server);
      return change(tx, household, server);
    });

export const changeAsOwner = changeAs(["owner"]);
export const deleteAsOwner = changeAs(["owner"], async (tx, caller, household, server) => {
  if (!(await isStranded(tx, caller, household.id, server))) letInOnly(caller, server);
});
export const changeAsMember = changeAs(["owner", "editor", "viewer"]);
