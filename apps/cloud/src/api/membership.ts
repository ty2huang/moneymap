import { Code, ConnectError } from "@connectrpc/connect";
import { and, eq, isNull } from "drizzle-orm";
import type { Database } from "../db";
import { households, members } from "../db/schema";

// A database, or a transaction in it.
export type Queries = Pick<Database, "select">;

export const isUuid = (id: string) => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id);

export async function membership(db: Queries, userId: string, householdId: string) {
  // Anything else would make the database fail instead of finding nothing.
  const [found] = isUuid(householdId)
    ? await db
        .select({ household: households, role: members.role })
        .from(members)
        .innerJoin(households, eq(households.id, members.householdId))
        .where(
          and(
            eq(members.householdId, householdId),
            eq(members.userId, userId),
            isNull(members.leftAt),
          ),
        )
    : [];
  if (!found) throw new ConnectError("no such household", Code.NotFound);
  return found;
}

export async function ownedHousehold(db: Queries, userId: string, householdId: string) {
  const found = await membership(db, userId, householdId);
  if (found.role !== "owner") throw new ConnectError("only for owners", Code.PermissionDenied);
  return found;
}
