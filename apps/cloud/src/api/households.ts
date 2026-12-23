import { exports } from "cloudflare:workers";
import { timestampFromDate, timestampFromMs } from "@bufbuild/protobuf/wkt";
import { Code, ConnectError, type HandlerContext, type ServiceImpl } from "@connectrpc/connect";
import { type HouseholdService, ServerState } from "@moneymap/contract/cloud";
import { and, asc, eq, isNull } from "drizzle-orm";
import type { Database } from "../db";
import { households, members, users } from "../db/schema";
import { readPairingCode } from "../pairingCode";
import { callerKey, databaseKey, envKey } from "./context";
import { type MemberRole, ROLES } from "./roles";

const MAX_NAME = 80;

type HouseholdRow = typeof households.$inferSelect;

export async function householdMessage(household: HouseholdRow, role: MemberRole) {
  const { id, name, currency, serverId, serverLabel } = household;
  const { isOnline, lastSeenAt, version, channelKey } =
    await exports.HomeServer.getByName(serverId).info();
  return {
    id,
    name,
    currency,
    myRole: ROLES[role],
    server: {
      id: serverId,
      label: serverLabel,
      state: isOnline ? ServerState.ONLINE : ServerState.OFFLINE,
      lastSeenAt: timestampFromMs(lastSeenAt),
      version,
      channelKey,
    },
  };
}

export async function membership(db: Database, userId: string, householdId: string) {
  // Anything else would make the database fail instead of finding nothing.
  const isId = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(householdId);
  const [found] = isId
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

const wrongCode = () => new ConnectError("no computer shows this pairing code", Code.NotFound);

async function pairingCode({ values }: HandlerContext, typed: string) {
  const { success } = await values
    .get(envKey)()
    .PAIRING_TRIES.limit({ key: values.get(callerKey)().id });
  if (!success) throw new ConnectError("too many tries", Code.ResourceExhausted);
  const code = readPairingCode(typed);
  if (!code) throw wrongCode();
  return exports.PairingCode.getByName(code);
}

function readText(text: string, what: string): string {
  const trimmed = text.trim();
  if (!trimmed || trimmed.length > MAX_NAME) {
    throw new ConnectError(`${what} has to be 1 to ${MAX_NAME} characters`, Code.InvalidArgument);
  }
  return trimmed;
}

function readCurrency(currency: string) {
  if (currency === "CAD" || currency === "USD") return currency;
  throw new ConnectError("the currency has to be CAD or USD", Code.InvalidArgument);
}

function readTimeZone(timeZone: string): string {
  // It would also accept offsets such as "+05:00", which the home server can't use.
  const isName = /^[A-Za-z]/.test(timeZone);
  try {
    // Its answer has the usual capitals, which the home server needs.
    if (isName) return new Intl.DateTimeFormat("en", { timeZone }).resolvedOptions().timeZone;
  } catch {}
  throw new ConnectError("unknown time zone", Code.InvalidArgument);
}

export const householdService: Partial<ServiceImpl<typeof HouseholdService>> = {
  async checkPairingCode({ code }, context) {
    const serverId = await (await pairingCode(context, code)).serverId();
    if (!serverId) throw wrongCode();
    const { isOnline, isPaired, computerName } =
      await exports.HomeServer.getByName(serverId).info();
    if (!isOnline || isPaired) throw wrongCode();
    return { computerName };
  },

  async createHousehold(request, context) {
    const name = readText(request.name, "the name");
    const serverLabel = readText(request.serverLabel, "the computer's name");
    const currency = readCurrency(request.currency);
    const timeZone = readTimeZone(request.timeZone);

    const serverId = await (await pairingCode(context, request.pairingCode)).take();
    if (!serverId) throw wrongCode();
    const server = exports.HomeServer.getByName(serverId);
    const id = crypto.randomUUID();
    if (!(await server.reserve({ id, currency, timeZone }))) throw wrongCode();

    const { values } = context;
    const household = await values
      .get(databaseKey)()
      .transaction(async (tx) => {
        const [row] = await tx
          .insert(households)
          .values({ id, name, currency, serverId, serverLabel })
          .returning();
        if (!row) throw new Error("the new household wasn't returned");
        await tx
          .insert(members)
          .values({ householdId: id, userId: values.get(callerKey)().id, role: "owner" });
        return row;
      });
    await server.confirm(id);
    return { household: await householdMessage(household, "owner") };
  },

  async getHousehold({ householdId }, { values }) {
    const db = values.get(databaseKey)();
    const { household, role } = await membership(db, values.get(callerKey)().id, householdId);
    const everyone = await db
      .select({ user: users, member: members })
      .from(members)
      .innerJoin(users, eq(users.id, members.userId))
      .where(eq(members.householdId, householdId))
      .orderBy(asc(members.joinedAt));
    return {
      household: await householdMessage(household, role),
      members: everyone.map(({ user: { id, name, email }, member }) => ({
        user: { id, name, email },
        role: ROLES[member.role],
        joinedAt: timestampFromDate(member.joinedAt),
        ...(member.leftAt && { leftAt: timestampFromDate(member.leftAt) }),
      })),
    };
  },
};
