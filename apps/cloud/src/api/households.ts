import { exports } from "cloudflare:workers";
import { timestampFromMs } from "@bufbuild/protobuf/wkt";
import { Code, ConnectError, type HandlerContext, type ServiceImpl } from "@connectrpc/connect";
import { type HouseholdService, Role, ServerState } from "@moneymap/contract/cloud";
import { eq } from "drizzle-orm";
import { households, members } from "../db/schema";
import { readPairingCode } from "../pairingCode";
import { callerKey, databaseKey, envKey } from "./context";
import { listJoinRequests, listMembers, memberService } from "./members";
import { atOneMoment, changeAsOwner, membership } from "./membership";
import { type MemberRole, ROLES, readRole } from "./roles";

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
  ...memberService,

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
    const callerId = values.get(callerKey)().id;
    const { household, role, people, requests } = await atOneMoment(db, async (tx) => {
      const { household, role } = await membership(tx, callerId, householdId);
      const people = await listMembers(tx, householdId);
      const requests = role === "owner" ? await listJoinRequests(tx, householdId) : [];
      return { household, role, people, requests };
    });
    return {
      household: await householdMessage(household, role),
      members: people,
      ...(role === "owner" && {
        joinRequests: requests,
        inviteCode: household.inviteCode ?? "",
        suggestedRole: ROLES[household.suggestedRole],
      }),
    };
  },

  async updateHousehold({ householdId, name, suggestedRole, serverLabel }, { values }) {
    if (suggestedRole === Role.OWNER) {
      throw new ConnectError("the suggested role can't be owner", Code.InvalidArgument);
    }
    const changes = {
      ...(name !== undefined && { name: readText(name, "the name") }),
      ...(suggestedRole !== undefined && { suggestedRole: readRole(suggestedRole) }),
      ...(serverLabel !== undefined && {
        serverLabel: readText(serverLabel, "the computer's name"),
      }),
    };
    if (!Object.keys(changes).length) {
      throw new ConnectError("nothing to change", Code.InvalidArgument);
    }
    const db = values.get(databaseKey)();
    const household = await changeAsOwner(
      db,
      values.get(callerKey)().id,
      householdId,
      async (tx) => {
        const [changed] = await tx
          .update(households)
          .set(changes)
          .where(eq(households.id, householdId))
          .returning();
        if (!changed) throw new Error("the changed household wasn't returned");
        return changed;
      },
    );
    return { household: await householdMessage(household, "owner") };
  },

  async deleteHousehold({ householdId, confirmName }, { values }) {
    const db = values.get(databaseKey)();
    await changeAsOwner(db, values.get(callerKey)().id, householdId, async (tx, household) => {
      if (confirmName.trim() !== household.name) {
        throw new ConnectError("that isn't the household's name", Code.InvalidArgument);
      }
      await tx.delete(households).where(eq(households.id, householdId));
      // Last, so that if it fails, the owner still sees the household and can try again.
      await exports.HomeServer.getByName(household.serverId).release(householdId);
    });
    return {};
  },
};
