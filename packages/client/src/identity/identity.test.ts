import { create, fromBinary, toBinary } from "@bufbuild/protobuf";
import {
  IdentitySchema,
  type SignedStatement,
  type Statement,
  StatementSchema,
} from "@moneymap/contract/identity";
import { p256 } from "@noble/curves/nist.js";
import { bytesToHex, concatBytes, hexToBytes, utf8ToBytes } from "@noble/hashes/utils.js";
import { expect, test } from "vitest";
import example from "../../../contract/testdata/identity.json";
import {
  addDevice,
  CheckedIdentity,
  type DeviceKey,
  removeDevice,
  signConnection,
  signSession,
  startIdentity,
} from "./identity";
import { inviteKeyOf, inviteLink, inviteSecretIn, newInviteSecret, signJoining } from "./invite";
import { testKey } from "./testKeys";

const bytes = {
  removed: hexToBytes(example.removed),
  device: hexToBytes(example.device),
  binding: hexToBytes(example.binding),
};
const identity = new CheckedIdentity(fromBinary(IdentitySchema, hexToBytes(example.identity)));
const list = (...statements: SignedStatement[]) =>
  new CheckedIdentity(create(IdentitySchema, { statements }));

const isSigned = (purpose: string, data: Uint8Array, signature: Uint8Array, device: Uint8Array) =>
  p256.verify(signature, concatBytes(utf8ToBytes(purpose), data), device, { lowS: false });

test("reads an identity the way the home server does", () => {
  expect(bytesToHex(identity.newest)).toBe(example.newest);
  expect(identity.devices.get(example.removed)).toBe(false);
  expect(identity.has(bytes.device)).toBe(true);
  const signature = hexToBytes(example.connectSignature);
  expect(isSigned("moneymap-connect\n", bytes.binding, signature, bytes.device)).toBe(true);
});

test("adds and removes devices", async () => {
  const [phone, computer] = [testKey(1), testKey(2)];
  const first = list(await startIdentity(phone));
  const second = first.with(await addDevice(phone, first, computer.publicKey));
  const third = second.with(await removeDevice(computer, second, phone.publicKey));
  expect([...third.devices]).toEqual([
    [bytesToHex(phone.publicKey), false],
    [bytesToHex(computer.publicKey), true],
  ]);
  expect(third.id).toEqual(first.newest);
  expect(third.follows(second.newest)).toBe(true);
  expect(second.follows(third.newest)).toBe(false);
});

test("believes no list that home servers wouldn't", async () => {
  const [phone, computer, spy] = [testKey(1), testKey(2), testKey(3)];
  const start = await startIdentity(phone);
  const first = list(start);
  const add = await addDevice(phone, first, computer.publicKey);
  const both = first.with(add);
  const remove = await removeDevice(computer, both, phone.publicKey);
  const signed = async (
    signer: DeviceKey,
    fields: Pick<Partial<Statement>, "previous" | "change">,
  ) => {
    const { publicKey: signedBy } = phone;
    const statement = toBinary(StatementSchema, create(StatementSchema, { signedBy, ...fields }));
    const text = concatBytes(utf8ToBytes("moneymap-identity\n"), statement);
    return { ...start, statement, signature: await signer.sign(text) };
  };
  const adding = (value: Uint8Array) => ({ case: "addDevice" as const, value });
  const previous = first.newest;
  const wrong = {
    nothing: [],
    "a part in the middle left out": [start, remove],
    "the start left out": [add],
    "a first device that another one added": [
      await signed(phone, { change: adding(computer.publicKey) }),
    ],
    "a device that isn't on the list": [start, await addDevice(spy, first, spy.publicKey)],
    "a removed device": [start, add, remove, await addDevice(phone, both, spy.publicKey)],
    "someone else's signature": [
      start,
      await signed(spy, { previous, change: adding(spy.publicKey) }),
    ],
    "a signature for something else": [start, { ...add, signature: start.signature }],
    "a device added again": [
      ...[start, add, remove],
      await addDevice(computer, list(start, add, remove), phone.publicKey),
    ],
    "the last device removed": [start, await removeDevice(phone, first, phone.publicKey)],
    "an unknown device removed": [start, await removeDevice(phone, first, spy.publicKey)],
    "a key that isn't one": [
      start,
      await signed(phone, { previous, change: adding(new Uint8Array(65).fill(4)) }),
    ],
    "no change": [start, await signed(phone, { previous })],
  };
  for (const [name, statements] of Object.entries(wrong)) {
    expect(() => list(...statements), name).toThrow();
  }
});

test("signs connections and sessions apart", async () => {
  const key = testKey(1);
  const connection = await signConnection(key, bytes.binding);
  expect(isSigned("moneymap-connect\n", bytes.binding, connection, key.publicKey)).toBe(true);
  const session = await signSession(key, "a-session");
  expect(isSigned("moneymap-session\n", utf8ToBytes("a-session"), session, key.publicKey)).toBe(
    true,
  );
});

test("makes invites the way the home server checks them", () => {
  const secret = "AAECAwQFBgcICQoLDA0ODw";
  expect(bytesToHex(inviteKeyOf(secret))).toBe(example.inviteKey);
  expect(bytesToHex(signJoining(secret, identity))).toBe(example.joinSignature);
});

test("finds the secret in an invite link", () => {
  const secret = newInviteSecret();
  const link = inviteLink("https://moneymap.test", secret);
  expect(inviteSecretIn(link)).toBe(secret);
  expect(inviteSecretIn(` ${secret}\n`)).toBe(secret);
  expect(inviteSecretIn(`Join us: ${link}. Sam`)).toBe(secret);
  for (const wrong of ["", "ABCD-2345", link.slice(0, -1), `${link}A`]) {
    expect(inviteSecretIn(wrong)).toBeNull();
  }
});
