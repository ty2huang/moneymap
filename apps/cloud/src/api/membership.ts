import { Code, ConnectError } from "@connectrpc/connect";
import { and, eq, isNull } from "drizzle-orm";
import type { Database } from "../db";
import { households, members } from "../db/schema";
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
type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
type Change<T> = (tx: Transaction, household: Household) => Promise<T>;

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

// Everything that read looks up is from the same moment.
export const atOneMoment = <T>(db: Database, read: (tx: Transaction) => Promise<T>): Promise<T> =>
  db.transaction(read, { isolationLevel: "repeatable read", accessMode: "read only" });

const changeAs =
  (allowed: readonly MemberRole[]) =>
  <T>(db: Database, userId: string, householdId: string, change: Change<T>): Promise<T> =>
    db.transaction(async (tx) => {
      const household = await takeTurn(tx, householdId);
      const { role } = await membership(tx, userId, householdId);
      if (!allowed.includes(role)) {
        throw new ConnectError("only for owners", Code.PermissionDenied);
      }
      return change(tx, household);
    });

export const changeAsOwner = changeAs(["owner"]);
export const changeAsMember = changeAs(["owner", "editor", "viewer"]);
