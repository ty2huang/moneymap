import { ristretto255, ristretto255_hasher } from "@noble/curves/ed25519.js";
import { bytesToNumberLE } from "@noble/curves/utils.js";
import { hkdf } from "@noble/hashes/hkdf.js";
import { hmac } from "@noble/hashes/hmac.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { concatBytes, randomBytes, utf8ToBytes } from "@noble/hashes/utils.js";

// Two sides that know the same short code get the same key. Whoever is in between can try one code for each message it
// passes on. It's the protocol of https://pkg.go.dev/filippo.io/cpace, which the home server uses.

const { Point } = ristretto255;
type Point = InstanceType<typeof Point>;

const SALT_LENGTH = 16;
const POINT_LENGTH = 32;
const UNIFORM_LENGTH = 64;

export interface Context {
  starter: string;
  answerer: string;
  about: Uint8Array;
}

type Random = (length: number) => Uint8Array;

function generator(code: string, salt: Uint8Array, { starter, answerer, about }: Context): Point {
  const parts = [utf8ToBytes("cpace-r255"), utf8ToBytes(starter), utf8ToBytes(answerer), about];
  const info = parts.flatMap((part) => [Uint8Array.of(part.length >> 8, part.length & 0xff), part]);
  const uniform = hkdf(sha256, utf8ToBytes(code), salt, concatBytes(...info), UNIFORM_LENGTH);
  const { deriveToCurve } = ristretto255_hasher;
  if (!deriveToCurve) throw new Error("This version of noble can't derive points");
  return Point.fromBytes(deriveToCurve(uniform).toBytes());
}

const randomScalar = (random: Random) => Point.Fn.create(bytesToNumberLE(random(UNIFORM_LENGTH)));

function sharedKey(theirs: Uint8Array, secret: bigint, transcript: Uint8Array): Uint8Array {
  const shared = Point.fromBytes(theirs).multiply(secret);
  if (shared.equals(Point.ZERO)) throw new Error("Not a CPace message");
  return hmac(sha256, transcript, shared.toBytes());
}

export interface Started {
  message: Uint8Array;
  // Throws if the answer isn't a CPace message. With another code, the keys are different.
  finish(answer: Uint8Array): Uint8Array;
}

// Only tests pass random.
export function start(code: string, context: Context, random: Random = randomBytes): Started {
  const salt = random(SALT_LENGTH);
  const secret = randomScalar(random);
  const message = concatBytes(salt, generator(code, salt, context).multiply(secret).toBytes());
  return {
    message,
    finish: (answer) => sharedKey(answer, secret, concatBytes(message, answer)),
  };
}

// Throws if the message isn't one from start.
export function answer(
  code: string,
  context: Context,
  message: Uint8Array,
  random: Random = randomBytes,
): { message: Uint8Array; key: Uint8Array } {
  if (message.length !== SALT_LENGTH + POINT_LENGTH) throw new Error("Not a CPace message");
  const secret = randomScalar(random);
  const own = generator(code, message.subarray(0, SALT_LENGTH), context).multiply(secret).toBytes();
  const key = sharedKey(message.subarray(SALT_LENGTH), secret, concatBytes(message, own));
  return { message: own, key };
}

// Shows the other side that this one has the same key, and with `what`, that both have the same one of those.
export const confirmationOf = (
  key: Uint8Array,
  side: string,
  what: Uint8Array = new Uint8Array(),
) => hmac(sha256, key, concatBytes(utf8ToBytes(side), what));
