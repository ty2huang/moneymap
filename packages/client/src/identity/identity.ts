import { create, fromBinary, toBinary } from "@bufbuild/protobuf";
import {
  type Identity,
  IdentitySchema,
  type SignedStatement,
  SignedStatementSchema,
  type Statement,
  StatementSchema,
} from "@moneymap/contract/identity";
import { p256 } from "@noble/curves/nist.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, concatBytes, utf8ToBytes } from "@noble/hashes/utils.js";

// The app's half of what identity.proto in the contract describes.

export interface DeviceKey {
  publicKey: Uint8Array;
  // ECDSA with P-256 and SHA-256, r and then s.
  sign: (data: Uint8Array) => Promise<Uint8Array>;
}

const signedFor = (purpose: string, data: Uint8Array) =>
  concatBytes(utf8ToBytes(`moneymap-${purpose}\n`), data);
const signFor = (key: DeviceKey, purpose: string, data: Uint8Array) =>
  key.sign(signedFor(purpose, data));

const isSame = (a: Uint8Array, b: Uint8Array) => bytesToHex(a) === bytesToHex(b);
const MAX_STATEMENTS = 1000;

// One whose statements were all checked, the way home servers do. The cloud could add devices of its own to a list that
// wasn't, and this device would pass them on with its next signature.
export class CheckedIdentity {
  readonly message: Identity;
  // Every device that was ever added, by its public key in hexadecimal. False for removed ones, which can't come back.
  readonly devices: ReadonlyMap<string, boolean>;
  readonly #hashes: Uint8Array[] = [];

  // Throws if anything is wrong with it.
  constructor(message: Identity) {
    const { statements } = message;
    if (!statements.length || statements.length > MAX_STATEMENTS) {
      throw new Error(`An identity with ${statements.length} statements`);
    }
    const devices = new Map<string, boolean>();
    for (const signed of statements) {
      check(signed, this.#hashes.at(-1), devices);
      this.#hashes.push(sha256(signed.statement));
    }
    this.message = message;
    this.devices = devices;
  }

  get id() {
    return this.#hashes[0] as Uint8Array;
  }

  // Each statement names the one before it, so this stands for the whole list.
  get newest() {
    return this.#hashes.at(-1) as Uint8Array;
  }

  // Whether this is the same list as the one with that `newest`, or a later one.
  follows(newest: Uint8Array) {
    return this.#hashes.some((hash) => isSame(hash, newest));
  }

  has(device: Uint8Array) {
    return this.devices.get(bytesToHex(device)) === true;
  }

  with(statement: SignedStatement) {
    const statements = [...this.message.statements, statement];
    return new CheckedIdentity(create(IdentitySchema, { statements }));
  }
}

function check(
  signed: SignedStatement,
  newest: Uint8Array | undefined,
  devices: Map<string, boolean>,
) {
  const { previous, signedBy, change } = fromBinary(StatementSchema, signed.statement);
  if (!isSame(previous, newest ?? new Uint8Array())) {
    throw new Error("A statement that doesn't follow the one before it");
  }
  if (!change.case) throw new Error("A statement that changes nothing");
  const device = bytesToHex(change.value);
  const isFirst = !newest && change.case === "addDevice" && isSame(change.value, signedBy);
  if (!isFirst && !devices.get(bytesToHex(signedBy))) {
    throw new Error("A statement by a device that isn't on the list");
  }
  if (change.case === "addDevice") {
    if (devices.has(device)) throw new Error("A statement that adds a device again");
    if (!p256.utils.isValidPublicKey(change.value, false)) {
      throw new Error("A statement that adds a device without a key");
    }
  } else {
    const count = [...devices.values()].filter((isOnList) => isOnList).length;
    if (!devices.get(device) || count === 1) {
      throw new Error("A statement that removes the last device, or one that isn't on the list");
    }
  }
  if (!isSigned(signed, signedBy)) throw new Error("A statement with a wrong signature");
  devices.set(device, change.case === "addDevice");
}

// Checking a signature takes phones a while, and the same ones come back with each look at the list.
const checkedSignatures = new Set<string>();

function isSigned({ statement, signature }: SignedStatement, signedBy: Uint8Array) {
  if (signature.length !== 64) return false;
  const id = bytesToHex(sha256(concatBytes(signature, statement)));
  if (checkedSignatures.has(id)) return true;
  const data = signedFor("identity", statement);
  const isRight = p256.verify(signature, data, signedBy, { lowS: false });
  if (isRight) checkedSignatures.add(id);
  return isRight;
}

async function signStatement(
  key: DeviceKey,
  previous: Uint8Array,
  change: Statement["change"],
): Promise<SignedStatement> {
  const statement = toBinary(
    StatementSchema,
    create(StatementSchema, { previous, signedBy: key.publicKey, change }),
  );
  const signature = await signFor(key, "identity", statement);
  return create(SignedStatementSchema, { statement, signature });
}

export const startIdentity = (key: DeviceKey) =>
  signStatement(key, new Uint8Array(), { case: "addDevice", value: key.publicKey });
export const addDevice = (key: DeviceKey, { newest }: CheckedIdentity, device: Uint8Array) =>
  signStatement(key, newest, { case: "addDevice", value: device });
export const removeDevice = (key: DeviceKey, { newest }: CheckedIdentity, device: Uint8Array) =>
  signStatement(key, newest, { case: "removeDevice", value: device });

// The binding is Channel.binding.
export const signConnection = (key: DeviceKey, binding: Uint8Array) =>
  signFor(key, "connect", binding);
export const signSession = (key: DeviceKey, sessionId: string) =>
  signFor(key, "session", utf8ToBytes(sessionId));
