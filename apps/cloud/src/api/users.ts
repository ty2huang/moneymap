import type { ServiceImpl } from "@connectrpc/connect";
import type { UserService } from "@moneymap/contract/cloud";
import { and, asc, eq, isNull } from "drizzle-orm";
import { households, members } from "../db/schema";
import { callerKey, databaseKey } from "./context";
import { householdMessage } from "./households";

export const userService: Partial<ServiceImpl<typeof UserService>> = {
  async getMe(_, { values }) {
    const { id, name, email } = values.get(callerKey)();
    const rows = await values
      .get(databaseKey)()
      .select({ household: households, role: members.role })
      .from(members)
      .innerJoin(households, eq(households.id, members.householdId))
      .where(and(eq(members.userId, id), isNull(members.leftAt)))
      .orderBy(asc(members.joinedAt));
    return {
      user: { id, name, email },
      households: await Promise.all(rows.map((row) => householdMessage(row.household, row.role))),
    };
  },
};
