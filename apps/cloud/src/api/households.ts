import { exports } from "cloudflare:workers";
import { timestampFromMs } from "@bufbuild/protobuf/wkt";
import { Code, ConnectError, type HandlerContext, type ServiceImpl } from "@connectrpc/connect";
import {
  type HouseholdService,
  MoveProgress,
  MoveState,
  Role,
  ServerState,
  UpdateState,
} from "@moneymap/contract/cloud";
import { eq, sql } from "drizzle-orm";
import type { Database } from "../db";
import { households, members } from "../db/schema";
import { isUpdating, type ServerInfo } from "../homeServer";
import { readPairingCode } from "../pairingCode";
import { type Caller, callerKey, databaseKey, envKey } from "./context";
import { checkStillSignedIn } from "./linkedDevice";
import { listJoinRequests, listMembers, memberService } from "./members";
import {
  atOneMoment,
  changeAsOwner,
  deleteAsOwner,
  isStranded,
  letInOnly,
  lostDevices,
  membership,
  needsInvite,
  otherOwners,
  type Queries,
  serverOf,
} from "./membership";
import { type MemberRole, ROLES, readRole } from "./roles";
import { readText } from "./text";

type HouseholdRow = typeof households.$inferSelect;

export async function householdMessage(
  db: Queries,
  caller: Caller,
  household: HouseholdRow,
  role: MemberRole,
  server: ServerInfo,
) {
  const { id, name, currency, serverId, serverLabel } = household;
  const { lastSeenAt, version, latestVersion, protocol, canUpdate, channelKey } = server;
  const { movingOut, movingIn } = server;
  return {
    id,
    name,
    currency,
    myRole: ROLES[role],
    server: {
      id: serverId,
      label: serverLabel,
      state: serverState(server),
      lastSeenAt: timestampFromMs(lastSeenAt),
      version,
      latestVersion,
      updateStep: UPDATE_STEPS[server.updateState] ?? 0,
      protocol,
      canUpdate,
      channelKey,
    },
    ...(movingOut && {
      move: {
        id: movingOut.id,
        serverLabel: movingOut.label,
        state: movingOut.isHandedOver ? MoveState.FINISHING : await moveState(movingOut.to),
      },
    }),
    // The database names the new server just before it takes over.
    ...(movingIn && {
      move: { id: movingIn.id, serverLabel: movingIn.label, state: MoveState.FINISHING },
    }),
    ...(needsInvite(server.people, caller.id, caller.device?.identityId) && {
      needsInvite: true,
      lostDevices: lostDevices(server, caller.id),
      otherOwners: await otherOwners(db, id, caller.id),
      canDelete: role === "owner" && (await isStranded(db, caller, id, server)),
    }),
  };
}

const UPDATE_STEPS: Partial<Record<UpdateState, number>> = {
  [UpdateState.INSTALLING]: 1,
  [UpdateState.RESTARTING]: 2,
};

function serverState({ isOnline, updateState }: ServerInfo): ServerState {
  if (isUpdating(updateState)) return ServerState.UPDATING;
  if (!isOnline) return ServerState.OFFLINE;
  return updateState === UpdateState.FAILED ? ServerState.UPDATE_FAILED : ServerState.ONLINE;
}

const MOVE_STATES: Partial<Record<MoveProgress, MoveState>> = {
  [MoveProgress.SOURCE_UNREACHABLE]: MoveState.OLD_SERVER_UNREACHABLE,
  [MoveProgress.RECORDS_TOO_NEW]: MoveState.NEW_SERVER_TOO_OLD,
  [MoveProgress.FAILED]: MoveState.FAILED,
  [MoveProgress.NOT_APPROVED]: MoveState.NOT_APPROVED,
};
async function moveState(newServerId: string): Promise<MoveState> {
  const { isOnline, movingIn } = await exports.HomeServer.getByName(newServerId).info();
  if (!isOnline) return MoveState.NEW_SERVER_OFFLINE;
  return MOVE_STATES[movingIn?.progress ?? MoveProgress.COPYING] ?? MoveState.COPYING;
}

// False if it's too late, because the new server is taking over.
async function stopMove(serverId: string): Promise<boolean> {
  const server = exports.HomeServer.getByName(serverId);
  const { movingOut } = await server.info();
  if (!movingOut) return true;
  if (!(await server.stopMovingOut(movingOut.id))) return false;
  await exports.HomeServer.getByName(movingOut.to).stopMovingIn(movingOut.id);
  return true;
}

const tooLate = () => new ConnectError("the new server is taking over", Code.FailedPrecondition);
// Home servers that know this protocol only send records to a computer that shows a code for them, which older ones don't.
const APPROVED_MOVES_PROTOCOL = 5;
const canCopyFrom = (next: ServerInfo, old: ServerInfo) =>
  next.canMove &&
  (old.protocol < APPROVED_MOVES_PROTOCOL || next.protocol >= APPROVED_MOVES_PROTOCOL);
const wrongCode = () => new ConnectError("no computer shows this pairing code", Code.NotFound);

// Until tx ends, no other household can be created on this server or move to it. The database allows one per server, so
// without this a move could be unable to finish or to be cancelled. A server can also have a household that it doesn't
// know about, if the last step of creating it failed.
async function claimServer(tx: Pick<Database, "execute" | "$count">, serverId: string) {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${serverId}, 0))`);
  if (await tx.$count(households, eq(households.serverId, serverId))) throw wrongCode();
}

async function pairingCode({ values }: HandlerContext, typed: string) {
  const { success } = await values
    .get(envKey)()
    .PAIRING_TRIES.limit({ key: values.get(callerKey)().id });
  if (!success) throw new ConnectError("too many tries", Code.ResourceExhausted);
  const code = readPairingCode(typed);
  if (!code) throw wrongCode();
  return exports.PairingCode.getByName(code);
}

function readCurrency(currency: string) {
  if (currency === "CAD" || currency === "USD") return currency;
  throw new ConnectError("the currency has to be CAD or USD", Code.InvalidArgument);
}

function readTimeZone(timeZone: string): string {
  // It would also accept offsets such as "+05:00", which older home servers can't use.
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

    const code = await pairingCode(context, request.pairingCode);
    const serverId = await code.serverId();
    if (!serverId) throw wrongCode();
    const server = exports.HomeServer.getByName(serverId);
    const id = crypto.randomUUID();
    const { values } = context;
    const db = values.get(databaseKey)();
    const caller = values.get(callerKey)();
    const household = await db.transaction(async (tx) => {
      await claimServer(tx, serverId);
      await checkStillSignedIn(tx, caller);
      if ((await code.take()) !== serverId) throw wrongCode();
      if (!(await server.reserve({ id, currency, timeZone }))) throw wrongCode();
      const [row] = await tx
        .insert(households)
        .values({ id, name, currency, serverId, serverLabel })
        .returning();
      if (!row) throw new Error("the new household wasn't returned");
      await tx.insert(members).values({
        householdId: id,
        userId: caller.id,
        role: "owner",
      });
      return row;
    });
    await server.confirm(id);
    const now = await serverOf(household);
    return { household: await householdMessage(db, caller, household, "owner", now) };
  },

  async getHousehold({ householdId }, { values }) {
    const db = values.get(databaseKey)();
    const caller = values.get(callerKey)();
    const { household, role, server, people, requests } = await atOneMoment(db, async (tx) => {
      const { household, role } = await membership(tx, caller.id, householdId);
      const server = await serverOf(household);
      letInOnly(caller, server);
      const people = await listMembers(tx, caller, household.id, server);
      const requests = role === "owner" ? await listJoinRequests(tx, householdId, server) : [];
      return { household, role, server, people, requests };
    });
    return {
      household: await householdMessage(db, caller, household, role, server),
      members: people,
      ...(role === "owner" && {
        joinRequests: requests,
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
    const caller = values.get(callerKey)();
    const household = await changeAsOwner(db, caller, householdId, async (tx) => {
      const [changed] = await tx
        .update(households)
        .set(changes)
        .where(eq(households.id, householdId))
        .returning();
      if (!changed) throw new Error("the changed household wasn't returned");
      return changed;
    });
    const server = await serverOf(household);
    return { household: await householdMessage(db, caller, household, "owner", server) };
  },

  async deleteHousehold({ householdId, confirmName }, { values }) {
    const db = values.get(databaseKey)();
    await deleteAsOwner(db, values.get(callerKey)(), householdId, async (tx, household) => {
      if (confirmName.trim() !== household.name) {
        throw new ConnectError("that isn't the household's name", Code.InvalidArgument);
      }
      if (!(await stopMove(household.serverId))) throw tooLate();
      await tx.delete(households).where(eq(households.id, householdId));
      // Last, so that if it fails, the owner still sees the household and can try again.
      await exports.HomeServer.getByName(household.serverId).release(householdId);
    });
    return {};
  },

  async moveServer({ householdId, pairingCode: typed, serverLabel, withoutRecords }, context) {
    const label = readText(serverLabel, "the computer's name");
    const { values } = context;
    const db = values.get(databaseKey)();
    const caller = values.get(callerKey)();
    const moved = await changeAsOwner(db, caller, householdId, async (tx, household, old) => {
      const oldServer = exports.HomeServer.getByName(household.serverId);
      if (!withoutRecords && !(old.isOnline && old.canMove)) {
        throw new ConnectError("the old server can't be copied from", Code.FailedPrecondition);
      }
      const code = await pairingCode(context, typed);
      const newServerId = await code.serverId();
      if (!newServerId) throw wrongCode();
      const newServer = exports.HomeServer.getByName(newServerId);
      const next = await newServer.info();
      if (isUpdating(next.updateState) || (!withoutRecords && isUpdating(old.updateState))) {
        throw new ConnectError("a server is updating", Code.Unavailable);
      }
      // What it can do isn't kept while it's offline.
      if (!next.isOnline) throw wrongCode();
      if (!withoutRecords && !canCopyFrom(next, old)) {
        throw new ConnectError("the new server is too old to copy records", Code.Unimplemented);
      }
      await claimServer(tx, newServerId);
      await checkStillSignedIn(tx, caller);
      if ((await code.take()) !== newServerId) throw wrongCode();
      const id = crypto.randomUUID();
      const moving = await oldServer.startMovingOut(householdId, { id, to: newServerId, label });
      if (!moving) throw new ConnectError("already moving", Code.FailedPrecondition);
      const move = {
        id,
        household: moving,
        from: household.serverId,
        label,
        isReady: withoutRecords,
      };
      let hasStarted = false;
      try {
        hasStarted = await newServer.startMovingIn(move);
      } finally {
        if (!hasStarted) await oldServer.stopMovingOut(id);
      }
      if (!hasStarted) throw wrongCode();
      return household;
    });
    const server = await serverOf(moved);
    return { household: await householdMessage(db, caller, moved, "owner", server) };
  },

  async cancelServerMove({ householdId }, { values }) {
    const db = values.get(databaseKey)();
    await changeAsOwner(
      db,
      values.get(callerKey)(),
      householdId,
      async (_, { serverId }, { movingIn }) => {
        if (movingIn || !(await stopMove(serverId))) throw tooLate();
      },
    );
    return {};
  },

  async updateServer({ householdId }, { values }) {
    const db = values.get(databaseKey)();
    await changeAsOwner(db, values.get(callerKey)(), householdId, async (_, { serverId }) => {
      if (await exports.HomeServer.getByName(serverId).requestUpdate()) return;
      throw new ConnectError("the server can't update now", Code.FailedPrecondition);
    });
    return {};
  },
};
