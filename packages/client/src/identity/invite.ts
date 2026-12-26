import { ed25519 } from "@noble/curves/ed25519.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { concatBytes, randomBytes, utf8ToBytes } from "@noble/hashes/utils.js";
import type { CheckedIdentity } from "./identity";

const SECRET_LENGTH = 16;
const SECRET = /^[\w-]{22}$/;
const LINK = /\/join\/?#([\w-]{22})(?![\w-])/;

const seedOf = (secret: string) =>
  sha256(concatBytes(utf8ToBytes("moneymap-invite\n"), fromBase64Url(secret)));

export function newInviteSecret(): string {
  return toBase64Url(randomBytes(SECRET_LENGTH));
}

// Only the public key is for the cloud and the home server.
export const inviteKeyOf = (secret: string) => ed25519.getPublicKey(seedOf(secret));

export const signJoining = (secret: string, { newest }: CheckedIdentity) =>
  ed25519.sign(concatBytes(utf8ToBytes("moneymap-join\n"), newest), seedOf(secret));

export const inviteLink = (origin: string, secret: string) => `${origin}/join#${secret}`;

// From a link, or the part after "#" on its own. Null if there's no secret in it.
export function inviteSecretIn(text: string): string | null {
  const typed = text.trim();
  if (SECRET.test(typed)) return typed;
  return LINK.exec(typed)?.[1] ?? null;
}

// React Native has no Uint8Array.fromBase64.
function toBase64Url(bytes: Uint8Array): string {
  const base64 = btoa(String.fromCharCode(...bytes));
  return base64.replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

function fromBase64Url(text: string): Uint8Array {
  const base64 = text.replaceAll("-", "+").replaceAll("_", "/");
  return Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));
}
