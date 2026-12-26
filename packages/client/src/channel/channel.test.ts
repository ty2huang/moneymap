import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, hexToBytes, utf8ToBytes } from "@noble/hashes/utils.js";
import { expect, test } from "vitest";
import example from "../../../contract/testdata/channel.json";
import { Channel, CipherState, startHandshake } from "./channel";
import { securityCode } from "./securityCode";

const serverKey = hexToBytes(example.serverPublicKey);
const begin = () => startHandshake(serverKey, hexToBytes(example.appEphemeralKey));
const open = () => begin().finish(hexToBytes(example.serverHandshake));

test("encrypts the way the home server does", () => {
  expect(bytesToHex(begin().first)).toBe(example.appHandshake);
  const channel = open();
  expect(bytesToHex(channel.binding)).toBe(example.binding);
  expect(bytesToHex(channel.seal(utf8ToBytes(example.sent)))).toBe(example.sentSealed);
  expect(channel.open(hexToBytes(example.answerSealed))).toEqual(utf8ToBytes(example.answer));
});

test("sends and receives messages that are longer than one frame", () => {
  const channel = open();
  channel.seal(utf8ToBytes(example.sent));
  const sealed = channel.seal(new Uint8Array(example.bigSentZeros));
  expect(bytesToHex(sha256(sealed))).toBe(example.bigSentSealedSha256);

  const key = new Uint8Array(32);
  const inOneDirection = () => new Channel(new CipherState(key), new CipherState(key), key);
  const piece = 65_535 - 17;
  for (const length of [0, 1, piece - 1, piece, piece + 1, 2 * piece, 3 * piece + 7]) {
    const [from, to] = [inOneDirection(), inOneDirection()];
    const message = new Uint8Array(length).fill(1);
    const received = to.open(from.seal(message));
    // Comparing big arrays with toEqual takes seconds.
    expect(bytesToHex(sha256(received))).toBe(bytesToHex(sha256(message)));
  }
  const [from, to] = [inOneDirection(), inOneDirection()];
  expect(() => to.open(from.seal(new Uint8Array(2 * piece)).subarray(0, 65_535))).toThrow();
});

test("starts each connection with a new key", () => {
  expect(startHandshake(serverKey).first).not.toEqual(startHandshake(serverKey).first);
});

test("refuses an answer from a server without the key, or a changed one", () => {
  expect(() => begin().finish(hexToBytes(example.appHandshake))).toThrow();
  const changed = hexToBytes(example.serverHandshake);
  changed[40] = (changed[40] ?? 0) ^ 1;
  expect(() => begin().finish(changed)).toThrow();
});

test("refuses messages that were changed, repeated or cut off", () => {
  const sealed = hexToBytes(example.answerSealed);
  const channel = open();
  channel.open(sealed);
  expect(() => channel.open(sealed)).toThrow();
  expect(() => open().open(sealed.subarray(0, -1))).toThrow();
  expect(() => open().open(new Uint8Array())).toThrow();
});

test("shows the same security code as the home server", () => {
  expect(securityCode(serverKey)).toBe(example.securityCode);
});
