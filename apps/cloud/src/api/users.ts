import type { ServiceImpl } from "@connectrpc/connect";
import type { UserService } from "@moneymap/contract/cloud";
import { and, asc, eq, isNotNull, isNull } from "drizzle-orm";
import { households, joinRequests, members } from "../db/schema";
import { callerKey, databaseKey } from "./context";
import { householdMessage } from "./households";
import { atOneMoment, needsInvite, serverOf } from "./membership";

export const userService: Partial<ServiceImpl<typeof UserService>> = {
  async getMe(_, { values }) {
    const caller = values.get(callerKey)();
    const { id, name, email } = caller;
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
        .select({ id: households.id, name: households.name, identityId: joinRequests.identityId })
        .from(joinRequests)
        .innerJoin(households, eq(households.id, joinRequests.householdId))
        .where(and(eq(joinRequests.userId, id), isNotNull(joinRequests.inviteKey)))
        .orderBy(asc(joinRequests.askedAt)),
    }));
    const joined = await Promise.all(
      rows.map(async (row) => ({ ...row, server: await serverOf(row.household) })),
    );
    const isLetIn = (asked: (typeof waitingFor)[number]) =>
      joined.some(
        ({ household, server }) =>
          household.id === asked.id && !needsInvite(server.people, id, asked.identityId),
      );
    return {
      user: { id, name, email },
      households: await Promise.all(
        joined.map(({ household, role, server }) =>
          householdMessage(db, caller, household, role, server),
        ),
      ),
      waitingFor: waitingFor
        .filter((asked) => !isLetIn(asked))
        .map(({ id, name }) => ({ id, name })),
      ...(caller.device && { identityId: caller.device.identityId }),
    };
  },
};
