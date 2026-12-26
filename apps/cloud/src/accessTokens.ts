import { importJWK, type JWK, SignJWT } from "jose";
import type { LinkedDevice } from "./api/linkedDevice";
import type { MemberRole } from "./api/roles";

export const LASTS_SECONDS = 10 * 60;

// ACCESS_TOKEN_KEYS is a JSON array of private Ed25519 JWKs. The first signs. To replace it without refusing anyone, put
// the new key first, and remove the old one once its last tokens have run out. Servers are sent a changed list before
// anyone gets a token signed with it.
const readKeys = (env: Env) => JSON.parse(env.ACCESS_TOKEN_KEYS) as [JWK, ...JWK[]];

export const publicKeys = (env: Env): Uint8Array[] =>
  readKeys(env).map(({ x }) => {
    if (!x) throw new Error("ACCESS_TOKEN_KEYS has a key without its public part");
    return Uint8Array.fromBase64(x, { alphabet: "base64url" });
  });

interface Access {
  userId: string;
  householdId: string;
  serverId: string;
  role: MemberRole;
  // Before the role was read, so that a change made meanwhile is after it. The token lasts from then on, because home
  // servers remember changes only a little longer than tokens last.
  roleAt: number;
  device: LinkedDevice | undefined;
}

const sign = async (env: Env, token: SignJWT) =>
  token.setProtectedHeader({ alg: "EdDSA" }).sign(await importJWK(readKeys(env)[0], "EdDSA"));

interface Move {
  id: string;
  householdId: string;
  // The servers' ids.
  from: string;
  to: string;
}

// Lets a new server copy a household's records from the old one.
export async function signMoveToken(env: Env, move: Move) {
  const { id, householdId, from, to } = move;
  const now = Math.floor(Date.now() / 1000);
  const claims = new SignJWT({ hid: householdId, mid: id, use: "move" })
    .setSubject(to)
    .setAudience(from)
    .setIssuedAt(now)
    .setExpirationTime(now + LASTS_SECONDS);
  return sign(env, claims);
}

export async function signAccessToken(env: Env, access: Access) {
  const { userId, householdId, serverId, role, roleAt, device } = access;
  const issuedAt = Math.floor(roleAt / 1000);
  const expiresAt = issuedAt + LASTS_SECONDS;
  const claims = new SignJWT({
    hid: householdId,
    role,
    role_at: roleAt,
    ...(device && {
      device: device.publicKey.toBase64(),
      identity: device.identityId.toBase64(),
    }),
  })
    .setSubject(userId)
    .setAudience(serverId)
    .setIssuedAt(issuedAt)
    .setExpirationTime(expiresAt);
  return { token: await sign(env, claims), expiresAt: new Date(expiresAt * 1000) };
}
