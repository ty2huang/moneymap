import { bytesToHex, concatBytes, hexToBytes, utf8ToBytes } from "@noble/hashes/utils.js";
import { expect, test } from "vitest";
import example from "../../../contract/testdata/recovery.json";
import { answer, confirmationOf, start } from "./cpace";

const context = {
  starter: "app",
  answerer: "server",
  about: concatBytes(utf8ToBytes("moneymap-recover\n"), hexToBytes(example.binding)),
};

function from(bytes: Uint8Array) {
  let used = 0;
  return (length: number) => {
    used += length;
    return bytes.slice(used - length, used);
  };
}

test("exchanges a key the way the home server does", () => {
  const app = start(example.code, context, from(hexToBytes(example.appRandom)));
  expect(bytesToHex(app.message)).toBe(example.appMessage);
  const server = answer(example.code, context, app.message, from(hexToBytes(example.serverRandom)));
  expect(bytesToHex(server.message)).toBe(example.serverMessage);
  const key = app.finish(server.message);
  expect(key).toEqual(server.key);
  expect(bytesToHex(confirmationOf(key, "app"))).toBe(example.appConfirmation);
  expect(bytesToHex(confirmationOf(key, "server"))).toBe(example.serverConfirmation);
});

test("gives other keys for another code, and for another subject", () => {
  const app = start("123456", context);
  const wrongCode = answer("123457", context, app.message);
  expect(app.finish(wrongCode.message)).not.toEqual(wrongCode.key);
  const elsewhere = answer("123456", { ...context, about: new Uint8Array(1) }, app.message);
  expect(app.finish(elsewhere.message)).not.toEqual(elsewhere.key);
});

test("refuses what isn't a message", () => {
  const app = start("123456", context);
  expect(() => answer("123456", context, new Uint8Array(48))).toThrow();
  expect(() => answer("123456", context, app.message.subarray(1))).toThrow();
  expect(() => app.finish(new Uint8Array(32))).toThrow();
  expect(() => app.finish(new Uint8Array(31))).toThrow();
});
