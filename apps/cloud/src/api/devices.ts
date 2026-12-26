import { exports } from "cloudflare:workers";
import { timestampFromDate } from "@bufbuild/protobuf/wkt";
import { Code, ConnectError, type HandlerContext, type ServiceImpl } from "@connectrpc/connect";
import { DeviceKind, type DeviceService } from "@moneymap/contract/cloud";
import type { Statement } from "@moneymap/contract/identity";
import {
  and,
  asc,
  desc,
  eq,
  gt,
  inArray,
  isNotNull,
  isNull,
  lte,
  ne,
  notInArray,
  or,
  type SQL,
} from "drizzle-orm";
import {
  deviceApprovals,
  deviceSessions,
  devices,
  households,
  identities,
  joinRequests,
  members,
  sessions,
  statements,
} from "../db/schema";
import { callerKey, databaseKey, envKey } from "./context";
import { isDevice, newestIdentity, statementsOf } from "./linkedDevice";
import {
  atOneMoment,
  isUuid,
  type Queries,
  serverOf,
  type Transaction,
  takeOwnTurn,
} from "./membership";
import { checkDeviceKey, checkSession, isSame, readStatement, sha256 } from "./signatures";
import { readText } from "./text";

const APPROVAL_LASTS_MS = 10 * 60_000;
// Home servers accept no more in one identity.
const MAX_STATEMENTS = 1000;
// CPace's messages and HMAC-SHA256.
const LENGTHS = { cpace: 48, answer: 32, confirmation: 32 };

type Kind = typeof devices.$inferSelect.kind;
type ApprovalRow = typeof deviceApprovals.$inferSelect;

const KINDS: Record<Kind, DeviceKind> = { computer: DeviceKind.COMPUTER, phone: DeviceKind.PHONE };

const invalid = (what: string) => new ConnectError(what, Code.InvalidArgument);
const isOver = () => new ConnectError("the approval is over", Code.NotFound);
const hasChanged = () => new ConnectError("the devices changed meanwhile", Code.Aborted);
const notListed = () => new ConnectError("the device isn't on the list", Code.NotFound);

const readName = (name: string) => readText(name, "the device's name");

function readKind(kind: DeviceKind): Kind {
  if (kind === DeviceKind.COMPUTER) return "computer";
  if (kind === DeviceKind.PHONE) return "phone";
  throw invalid("unknown kind of device");
}

function readBytes(bytes: Uint8Array, length: number, what: string): Uint8Array {
  if (bytes.length !== length) throw invalid(`${what} has to be ${length} bytes long`);
  return bytes;
}

// The caller, who has to be on a linked device.
function linked({ values }: HandlerContext) {
  const caller = values.get(callerKey)();
  if (!caller.device) throw new ConnectError("approve this device first", Code.PermissionDenied);
  return { ...caller, device: caller.device };
}

async function limitTries({ values }: HandlerContext) {
  const { success } = await values
    .get(envKey)()
    // By session, so that someone else who signed in as the person can't use up theirs.
    .DEVICE_TRIES.limit({ key: values.get(callerKey)().sessionId });
  if (!success) throw new ConnectError("too many tries", Code.ResourceExhausted);
}

const isNewer = (userId: string, number: number) =>
  and(eq(identities.userId, userId), gt(identities.number, number));

// The person's identity that has this device on its list.
async function identityWith(
  db: Queries,
  userId: string,
  publicKey: Uint8Array,
  only?: { id: Uint8Array },
) {
  const [found] = await db
    .select({ identity: identities })
    .from(devices)
    .innerJoin(identities, eq(identities.id, devices.identityId))
    .where(
      and(
        eq(identities.userId, userId),
        only && eq(identities.id, only.id),
        eq(devices.publicKey, publicKey),
        isNull(devices.removedAt),
      ),
    )
    .orderBy(desc(identities.number))
    .limit(1);
  return found?.identity;
}

const isCurrent = (userId: string) =>
  and(
    eq(deviceApprovals.userId, userId),
    gt(deviceApprovals.askedAt, new Date(Date.now() - APPROVAL_LASTS_MS)),
  );

const listDevices = (db: Queries, identityId: Uint8Array) =>
  db
    .select()
    .from(devices)
    .where(and(eq(devices.identityId, identityId), isNull(devices.removedAt)))
    .orderBy(asc(devices.addedAt));

const listApprovals = (db: Queries, userId: string, sessionId: string) =>
  db
    .select()
    .from(deviceApprovals)
    .where(and(isCurrent(userId), ne(deviceApprovals.sessionId, sessionId)))
    .orderBy(asc(deviceApprovals.askedAt));

async function link(
  tx: Transaction,
  sessionId: string,
  device: { identityId: Uint8Array; publicKey: Uint8Array },
) {
  await tx
    .insert(deviceSessions)
    .values({ sessionId, ...device })
    .onConflictDoUpdate({ target: deviceSessions.sessionId, set: device });
}

// Has home servers disconnect the person's apps, and refuse the access tokens they have.
async function endConnections(tx: Transaction, userId: string) {
  const theirs = await tx
    .select({ id: households.id, serverId: households.serverId })
    .from(members)
    .innerJoin(households, eq(households.id, members.householdId))
    .where(and(eq(members.userId, userId), isNull(members.leftAt)))
    // CreateAccessToken waits for this, and then finds that the session is over.
    .for("update", { of: members });
  await Promise.all(
    theirs.map(({ id, serverId }) =>
      exports.HomeServer.getByName(serverId).memberChanged(id, userId),
    ),
  );
}

async function changeApproval(
  tx: Transaction,
  userId: string,
  approvalId: string,
  change: Partial<ApprovalRow>,
  only: SQL | undefined,
) {
  const changed = isUuid(approvalId)
    ? await tx
        .update(deviceApprovals)
        .set(change)
        .where(and(isCurrent(userId), eq(deviceApprovals.id, approvalId), only))
        .returning({ id: deviceApprovals.id })
    : [];
  if (!changed.length) throw isOver();
}

// Which of the person's households let in this identity, or one that's newer.
async function letInBy(tx: Transaction, { id, userId, number }: typeof identities.$inferSelect) {
  const newer = await tx
    .select({ id: identities.id })
    .from(identities)
    .where(isNewer(userId, number));
  const joined = await tx
    .select({ household: households })
    .from(members)
    .innerJoin(households, eq(households.id, members.householdId))
    .where(and(eq(members.userId, userId), isNull(members.leftAt)));
  const known = await Promise.all(
    joined.map(async ({ household }) => ({
      name: household.name,
      letsIn: (await serverOf(household)).people?.get(userId),
    })),
  );
  const namesFor = (ids: Uint8Array[]) =>
    known.flatMap(({ name, letsIn }) => (ids.some((one) => one.toHex() === letsIn) ? name : []));
  return { own: namesFor([id]), newer: namesFor(newer.map((one) => one.id)) };
}

async function wasUsed(tx: Transaction, userId: string, publicKey: Uint8Array) {
  const found = await tx
    .select({ id: identities.id })
    .from(devices)
    .innerJoin(identities, eq(identities.id, devices.identityId))
    .where(and(eq(identities.userId, userId), eq(devices.publicKey, publicKey)))
    .limit(1);
  return !!found.length;
}

async function add(
  tx: Transaction,
  { userId, identityId }: { userId: string; identityId: Uint8Array },
  publicKey: Uint8Array,
  approvalId: string,
) {
  const [approval] = isUuid(approvalId)
    ? await tx
        .delete(deviceApprovals)
        .where(
          and(
            isCurrent(userId),
            eq(deviceApprovals.id, approvalId),
            eq(deviceApprovals.publicKey, publicKey),
            eq(deviceApprovals.identityId, identityId),
            isNotNull(deviceApprovals.confirmation),
          ),
        )
        .returning()
    : [];
  if (!approval) throw isOver();
  const { name, kind } = approval;
  const added = await tx
    .insert(devices)
    .values({ identityId, publicKey, name, originalName: name, kind })
    .onConflictDoNothing()
    .returning({ name: devices.name });
  if (!added.length) throw new ConnectError("the device was added before", Code.AlreadyExists);
}

async function remove(
  tx: Transaction,
  { userId, identityId }: { userId: string; identityId: Uint8Array },
  publicKey: Uint8Array,
) {
  const onList = await listDevices(tx, identityId);
  if (!onList.some((device) => isSame(device.publicKey, publicKey))) throw notListed();
  if (onList.length === 1) {
    throw new ConnectError("the last device can't be removed", Code.FailedPrecondition);
  }
  await tx
    .update(devices)
    .set({ removedAt: new Date() })
    .where(isDevice({ identityId, publicKey }));
  const itsSessions = tx
    .select({ id: deviceSessions.sessionId })
    .from(deviceSessions)
    .where(and(eq(deviceSessions.identityId, identityId), eq(deviceSessions.publicKey, publicKey)));
  await tx.delete(sessions).where(inArray(sessions.id, itsSessions));
  await endConnections(tx, userId);
}

function changeIn({ change }: Statement) {
  if (change.case) return change;
  throw invalid("the statement changes nothing");
}

export const deviceService: Partial<ServiceImpl<typeof DeviceService>> = {
  async getDevices({ deviceKey }, { values }) {
    const { id: userId, sessionId, device } = values.get(callerKey)();
    const isLinked = !!device && isSame(device.publicKey, deviceKey);
    return atOneMoment(values.get(databaseKey)(), async (tx) => {
      const newest = await newestIdentity(tx, userId);
      const own = isLinked ? { id: device.identityId } : undefined;
      const identity = (await identityWith(tx, userId, deviceKey, own)) ?? newest;
      if (!newest || !identity) return { sessionId, userId };
      const onList = await listDevices(tx, identity.id);
      const approvals = isLinked ? await listApprovals(tx, userId, sessionId) : [];
      const newer =
        isLinked && newest.number > identity.number ? await letInBy(tx, identity) : undefined;
      return {
        identity: { statements: await statementsOf(tx, identity.id) },
        devices: onList.map(({ publicKey, name, originalName, kind, addedAt, lastUsedAt }) => ({
          publicKey,
          name,
          originalName,
          kind: KINDS[kind],
          addedAt: timestampFromDate(addedAt),
          lastUsedAt: timestampFromDate(lastUsedAt),
        })),
        isLinked,
        sessionId,
        userId,
        approvals: approvals.map(({ id, publicKey, name, kind, askedAt, cpace }) => ({
          id,
          deviceKey: publicKey,
          name,
          kind: KINDS[kind],
          askedAt: timestampFromDate(askedAt),
          cpace,
        })),
        ...(newer && {
          newerIdentityAt: timestampFromDate(newest.newestSince),
          newerIdentityHouseholds: newer.newer,
          ownIdentityHouseholds: newer.own,
          isReplaced: !newer.own.length && (newest.wasKept || !!newer.newer.length),
        }),
      };
    });
  },

  async linkSession({ deviceKey, signature }, { values }) {
    const caller = values.get(callerKey)();
    const { id: userId, sessionId } = caller;
    await checkSession(deviceKey, sessionId, signature);
    await values
      .get(databaseKey)()
      .transaction(async (tx) => {
        await takeOwnTurn(tx, caller);
        const identity = await identityWith(tx, userId, deviceKey);
        if (!identity) throw notListed();
        const device = { identityId: identity.id, publicKey: deviceKey };
        // Otherwise this could link the session just after the device was removed and its sessions were ended.
        const [row] = await tx.select().from(devices).where(isDevice(device)).for("update");
        if (row?.removedAt !== null) throw notListed();
        await link(tx, sessionId, device);
        await tx.update(devices).set({ lastUsedAt: new Date() }).where(isDevice(device));
      });
    return {};
  },

  async startIdentity({ statement: signed, signature, name, kind, replaces }, context) {
    await limitTries(context);
    const caller = context.values.get(callerKey)();
    const { id: userId, sessionId } = caller;
    const statement = await readStatement(signed);
    const { signedBy: publicKey, previous } = statement;
    const added = changeIn(statement);
    if (!signed || previous.length || added.case !== "addDevice") {
      throw invalid("not the first statement of an identity");
    }
    if (!isSame(added.value, publicKey)) throw invalid("it adds another device");
    await checkSession(publicKey, sessionId, signature);
    const named = readName(name);
    const device = { name: named, originalName: named, kind: readKind(kind) };

    const identityId = await sha256(signed.statement);
    await context.values
      .get(databaseKey)()
      .transaction(async (tx) => {
        await takeOwnTurn(tx, caller);
        const newest = await newestIdentity(tx, userId);
        if (!isSame(newest?.id ?? new Uint8Array(), replaces)) throw hasChanged();
        const [started] = await tx
          .insert(identities)
          .values({ id: identityId, userId, number: newest ? newest.number + 1 : 0 })
          .onConflictDoNothing({ target: identities.id })
          .returning();
        if (!started) throw new ConnectError("started before", Code.AlreadyExists);
        // Home servers may not have heard yet that the device was removed from the earlier one.
        if (await wasUsed(tx, userId, publicKey)) {
          throw new ConnectError("the key is on another identity", Code.FailedPrecondition);
        }
        const { statement, signature } = signed;
        await tx.insert(statements).values({ identityId, number: 0, statement, signature });
        await tx.insert(devices).values({ identityId, publicKey, ...device });
        await link(tx, sessionId, { identityId, publicKey });
        await tx.delete(deviceApprovals).where(eq(deviceApprovals.sessionId, sessionId));
        // Owners would let in the identity that they were sent with.
        await tx.delete(joinRequests).where(eq(joinRequests.userId, userId));
      });
    return {};
  },

  async askForApproval({ deviceKey, name, kind, cpace, signature }, context) {
    await limitTries(context);
    const caller = context.values.get(callerKey)();
    const { id: userId, sessionId } = caller;
    await checkSession(deviceKey, sessionId, signature);
    const asked = {
      id: crypto.randomUUID(),
      userId,
      publicKey: deviceKey,
      name: readName(name),
      kind: readKind(kind),
      cpace: readBytes(cpace, LENGTHS.cpace, "the CPace message"),
    };
    await context.values
      .get(databaseKey)()
      .transaction(async (tx) => {
        await takeOwnTurn(tx, caller);
        if (await identityWith(tx, userId, deviceKey)) {
          throw new ConnectError("on the person's list already", Code.AlreadyExists);
        }
        const ranOut = lte(deviceApprovals.askedAt, new Date(Date.now() - APPROVAL_LASTS_MS));
        // The device can have signed in again since its last request.
        const isReplaced = or(
          eq(deviceApprovals.sessionId, sessionId),
          eq(deviceApprovals.publicKey, deviceKey),
          ranOut,
        );
        await tx.delete(deviceApprovals).where(and(eq(deviceApprovals.userId, userId), isReplaced));
        await tx.insert(deviceApprovals).values({ ...asked, sessionId });
      });
    return { approvalId: asked.id };
  },

  async getApproval({ approvalId }, { values }) {
    const { id: userId, sessionId, device } = values.get(callerKey)();
    const [approval] = isUuid(approvalId)
      ? await values
          .get(databaseKey)()
          .select()
          .from(deviceApprovals)
          .where(and(isCurrent(userId), eq(deviceApprovals.id, approvalId)))
      : [];
    if (!approval || (!device && approval.sessionId !== sessionId)) throw isOver();
    const { answer, identityId, answerConfirmation, confirmation } = approval;
    return {
      ...(answer && { answer }),
      ...(identityId && { identityId }),
      ...(answerConfirmation && { answerConfirmation }),
      ...(confirmation && { confirmation }),
    };
  },

  async confirmApproval({ approvalId, identityId, answer, confirmation }, { values }) {
    const { id: userId, sessionId } = values.get(callerKey)();
    readBytes(confirmation, LENGTHS.confirmation, "the confirmation");
    const isAnswered = and(
      eq(deviceApprovals.sessionId, sessionId),
      eq(deviceApprovals.answer, answer),
      eq(deviceApprovals.identityId, identityId),
    );
    await values
      .get(databaseKey)()
      .transaction((tx) => changeApproval(tx, userId, approvalId, { confirmation }, isAnswered));
    return {};
  },

  async withdrawApproval({ approvalId }, { values }) {
    const { sessionId } = values.get(callerKey)();
    if (!isUuid(approvalId)) return {};
    await values
      .get(databaseKey)()
      .delete(deviceApprovals)
      .where(and(eq(deviceApprovals.id, approvalId), eq(deviceApprovals.sessionId, sessionId)));
    return {};
  },

  async answerApproval({ approvalId, cpace, identityId, confirmation }, context) {
    const caller = linked(context);
    const { id: userId, device } = caller;
    if (!isSame(identityId, device.identityId)) throw invalid("it's for another identity");
    const answer = {
      answer: readBytes(cpace, LENGTHS.answer, "the CPace message"),
      identityId,
      answerConfirmation: readBytes(confirmation, LENGTHS.confirmation, "the confirmation"),
    };
    const isUnconfirmed = isNull(deviceApprovals.confirmation);
    await context.values
      .get(databaseKey)()
      .transaction(async (tx) => {
        await takeOwnTurn(tx, caller);
        await changeApproval(tx, userId, approvalId, answer, isUnconfirmed);
      });
    return {};
  },

  async declineApproval({ approvalId }, context) {
    const caller = linked(context);
    if (!isUuid(approvalId)) throw isOver();
    const db = context.values.get(databaseKey)();
    await db.transaction(async (tx) => {
      await takeOwnTurn(tx, caller);
      const asking = tx
        .select({ id: deviceApprovals.sessionId })
        .from(deviceApprovals)
        .where(and(eq(deviceApprovals.userId, caller.id), eq(deviceApprovals.id, approvalId)));
      const ended = await tx
        .delete(sessions)
        .where(inArray(sessions.id, asking))
        .returning({ id: sessions.id });
      if (!ended.length) throw isOver();
    });
    return {};
  },

  async changeDevices({ statement: signed, approvalId }, context) {
    const caller = linked(context);
    const { id: userId, device } = caller;
    const { identityId } = device;
    const statement = await readStatement(signed);
    const change = changeIn(statement);
    if (!signed || !isSame(statement.signedBy, device.publicKey)) {
      throw invalid("signed by another device");
    }
    await checkDeviceKey(change.value);
    await context.values
      .get(databaseKey)()
      .transaction(async (tx) => {
        await takeOwnTurn(tx, caller);
        const [last] = await tx
          .select()
          .from(statements)
          .where(eq(statements.identityId, identityId))
          .orderBy(desc(statements.number))
          .limit(1);
        if (!last || !isSame(await sha256(last.statement), statement.previous)) throw hasChanged();
        const number = last.number + 1;
        if (number >= MAX_STATEMENTS) {
          throw new ConnectError("too many changes", Code.ResourceExhausted);
        }
        if (change.case === "addDevice") {
          await add(tx, { userId, identityId }, change.value, approvalId);
        } else {
          await remove(tx, { userId, identityId }, change.value);
        }
        await tx
          .insert(statements)
          .values({ identityId, number, statement: signed.statement, signature: signed.signature });
      });
    return {};
  },

  async renameDevice({ deviceKey, name }, context) {
    const caller = linked(context);
    const { identityId } = caller.device;
    const change = { name: readName(name) };
    await context.values
      .get(databaseKey)()
      .transaction(async (tx) => {
        await takeOwnTurn(tx, caller);
        const renamed = await tx
          .update(devices)
          .set(change)
          .where(and(isDevice({ identityId, publicKey: deviceKey }), isNull(devices.removedAt)))
          .returning({ name: devices.name });
        if (!renamed.length) throw notListed();
      });
    return {};
  },

  async keepIdentity(_, context) {
    await limitTries(context);
    const caller = linked(context);
    const { id: userId, device } = caller;
    await context.values
      .get(databaseKey)()
      .transaction(async (tx) => {
        await takeOwnTurn(tx, caller);
        const newest = await newestIdentity(tx, userId);
        if (!newest || isSame(newest.id, device.identityId)) return;
        await tx
          .update(identities)
          .set({ number: newest.number + 1, newestSince: new Date(), wasKept: true })
          .where(eq(identities.id, device.identityId));
        await endConnections(tx, userId);
        const itsSessions = tx
          .select({ id: deviceSessions.sessionId })
          .from(deviceSessions)
          .where(eq(deviceSessions.identityId, device.identityId));
        await tx
          .delete(sessions)
          .where(and(eq(sessions.userId, userId), notInArray(sessions.id, itsSessions)));
        // Owners would let in the identity that they were sent with.
        await tx
          .delete(joinRequests)
          .where(
            and(eq(joinRequests.userId, userId), ne(joinRequests.identityId, device.identityId)),
          );
      });
    return {};
  },
};
