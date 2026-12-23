import type { ServiceImpl } from "@connectrpc/connect";
import type { UserService } from "@moneymap/contract/cloud";
import { and, asc, eq, isNull } from "drizzle-orm";
import { households, joinRequests, members } from "../db/schema";
import { callerKey, databaseKey } from "./context";
import { householdMessage } from "./households";
import { atOneMoment } from "./membership";

export const userService: Partial<ServiceImpl<typeof UserService>> = {
  async getMe(_, { values }) {
    const { id, name, email } = values.get(callerKey)();
    const db = values.get(databaseKey)();
    // Otherwise someone who's just let in could be missing from both.
    const { rows, waitingFor } = await atOneMoment(db, async (tx) => ({
      rows: await tx
        .select({ household: households, role: members.role })
        .from(members)
        .innerJoin(households, eq(households.id, members.householdId))
        .where(and(eq(members.userId, id), isNull(members.leftAt)))
        .orderBy(asc(members.joinedAt)),
      waitingFor: await tx
        .select({ id: households.id, name: households.name })
        .from(joinRequests)
        .innerJoin(households, eq(households.id, joinRequests.householdId))
        .where(eq(joinRequests.userId, id))
        .orderBy(asc(joinRequests.askedAt)),
    }));
    return {
      user: { id, name, email },
      households: await Promise.all(rows.map((row) => householdMessage(row.household, row.role))),
      waitingFor,
    };
  },
};
