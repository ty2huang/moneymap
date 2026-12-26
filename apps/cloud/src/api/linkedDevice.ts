import { Code, ConnectError } from "@connectrpc/connect";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import type { Database } from "../db";
import { deviceSessions, devices, identities, sessions, statements } from "../db/schema";
import type { Caller } from "./context";
import type { Queries } from "./membership";

const HOUR_MS = 60 * 60_000;

export interface LinkedDevice {
  identityId: Uint8Array;
  publicKey: Uint8Array;
}

export const isDevice = ({ identityId, publicKey }: LinkedDevice) =>
  and(eq(devices.identityId, identityId), eq(devices.publicKey, publicKey));

// The one that a session showed it's on.
export async function deviceOf(db: Database, sessionId: string): Promise<LinkedDevice | undefined> {
  const [device] = await db
    .select({
      identityId: devices.identityId,
      publicKey: devices.publicKey,
      lastUsedAt: devices.lastUsedAt,
    })
    .from(deviceSessions)
    .innerJoin(
      devices,
      and(
        eq(devices.identityId, deviceSessions.identityId),
        eq(devices.publicKey, deviceSessions.publicKey),
      ),
    )
    .where(eq(deviceSessions.sessionId, sessionId));
  if (!device) return undefined;
  const { lastUsedAt, ...linked } = device;
  if (Date.now() - lastUsedAt.getTime() > HOUR_MS) {
    await db.update(devices).set({ lastUsedAt: new Date() }).where(isDevice(linked));
  }
  return linked;
}

export interface Session extends Pick<Caller, "id" | "sessionId"> {
  // Only for a change that depends on it.
  device?: LinkedDevice | undefined;
}

// For after a wait, in which another device can have removed the caller's or signed it out.
export async function checkStillSignedIn(tx: Queries, { sessionId, device }: Session) {
  const [now] = await tx
    .select({ identityId: deviceSessions.identityId, publicKey: deviceSessions.publicKey })
    .from(sessions)
    .leftJoin(deviceSessions, eq(deviceSessions.sessionId, sessions.id))
    .where(eq(sessions.id, sessionId));
  if (!now) throw new ConnectError("signed out in the meantime", Code.Unauthenticated);
  if (!device) return;
  const isSameDevice =
    now.identityId?.toHex() === device.identityId.toHex() &&
    now.publicKey?.toHex() === device.publicKey.toHex();
  // By another page of the same browser.
  if (!isSameDevice) throw new ConnectError("linked to another device", Code.Aborted);
}

export async function newestIdentity(db: Queries, userId: string) {
  const [newest] = await db
    .select()
    .from(identities)
    .where(eq(identities.userId, userId))
    .orderBy(desc(identities.number))
    .limit(1);
  return newest;
}

export const hasIdentity = async (db: Queries, userId: string) =>
  !!(await newestIdentity(db, userId));

// By the person's id. Without those who have none.
export async function newestIdentities(db: Queries, userIds: string[]) {
  const all = await db
    .select({ id: identities.id, userId: identities.userId })
    .from(identities)
    .where(inArray(identities.userId, userIds))
    .orderBy(asc(identities.number));
  return new Map(all.map(({ id, userId }) => [userId, id]));
}

export async function statementsOf(db: Queries, identityId: Uint8Array) {
  return db
    .select({ statement: statements.statement, signature: statements.signature })
    .from(statements)
    .where(eq(statements.identityId, identityId))
    .orderBy(asc(statements.number));
}
