import { StorageFailed } from "@moneymap/client/cloud/devices";
import { beforeEach, expect, test, vi } from "vitest";
import { deviceStore } from "./deviceStore";

const phone = vi.hoisted(() => ({
  keychain: new Map<string, string>(),
  isStuck: false,
  isFull: false,
}));

vi.mock("../device/secrets", () => {
  const unlessStuck = () => {
    if (phone.isStuck) throw new Error("The keychain can't be used");
  };
  return {
    secrets: {
      get(key: string) {
        unlessStuck();
        return phone.keychain.get(key) ?? null;
      },
      set(key: string, value: string) {
        unlessStuck();
        phone.keychain.set(key, value);
      },
      keep(key: string, value: string) {
        unlessStuck();
        if (phone.isFull) throw new Error("The phone is full");
        phone.keychain.set(key, value);
      },
    },
  };
});

const { get, make, trust } = deviceStore;
const identity = { id: new Uint8Array(32).fill(7), newest: new Uint8Array(32).fill(8) };

beforeEach(() => {
  phone.keychain.clear();
  phone.isStuck = false;
  phone.isFull = false;
});

test("keeps a key for each person, and the identity that it's for", async () => {
  expect(await get("jordan")).toBeNull();
  const { key } = await make("jordan", null);
  await trust("jordan", key, identity);
  const kept = await get("jordan");
  expect(kept?.key.publicKey).toEqual(key.publicKey);
  expect(kept?.trusted).toEqual(identity);
  expect((await make("sam", null)).key.publicKey).not.toEqual(key.publicKey);
});

test("only replaces the key that it's asked to", async () => {
  const first = await make("jordan", null);
  await trust("jordan", first.key, identity);
  expect((await make("jordan", null)).key.publicKey).toEqual(first.key.publicKey);
  const second = await make("jordan", first.key);
  expect(second.key.publicKey).not.toEqual(first.key.publicKey);
  expect(second.trusted).toBeNull();
  expect((await make("jordan", first.key)).key.publicKey).toEqual(second.key.publicKey);
  await trust("jordan", first.key, identity);
  expect((await get("jordan"))?.trusted).toBeNull();
});

test("a full phone goes on with newer lists of the same identity, but not with another", async () => {
  const { key } = await make("jordan", null);
  await trust("jordan", key, identity);
  phone.isFull = true;
  const newer = { ...identity, newest: new Uint8Array(32).fill(9) };
  await trust("jordan", key, newer);
  expect((await get("jordan"))?.trusted).toEqual(newer);
  const other = { ...identity, id: new Uint8Array(32).fill(9) };
  await expect(trust("jordan", key, other)).rejects.toThrow(StorageFailed);
});

test("doesn't take a keychain that can't be used for one without a key", async () => {
  const { key } = await make("jordan", null);
  phone.isStuck = true;
  await expect(get("jordan")).rejects.toThrow(StorageFailed);
  await expect(make("jordan", null)).rejects.toThrow(StorageFailed);
  await expect(trust("jordan", key, identity)).rejects.toThrow(StorageFailed);
});
